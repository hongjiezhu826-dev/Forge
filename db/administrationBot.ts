import { env } from 'cloudflare:workers';
import { getRuntimeEnv } from '../app/runtimeEnv';
import { parseSupplyBotActor, type SupplyBotActor, type SupplyBotLookup, type SupplyCardRequest } from '../features/administration/botContracts';
import { claimSupplyWithPrincipal, fulfillSupplyCardBatch, fulfillSupplyForCard, readSupplySettings, recipientAvailable, supplyError, visibleRecordSql } from './administration';
import { acceptSupplyAcknowledgment, supplyCardContext } from './administrationAcknowledgments';
import { rejectSupply, supplyRejectionForm } from './administrationRejections';
import { processingAnchorSql } from './administrationRouting';
import { supplyWords } from '../features/administration/notificationI18n';
import {claimSupplyBatchWithPrincipal} from './administrationBatches';
import { tenantTransactionCheck } from './tenantTransactions';
import { expectedHttpError } from '../lib/server/httpErrors';
import { internalBotAccountGroupPattern } from '../lib/server/internalBotAuth';
import type { FeishuConfig } from '../lib/server/feishuClient';
import {requestSupplyPurchase} from './administrationPurchases';
import {readSupplyPreference,supplyPreferenceView,supplyPreferenceStatement} from './administrationPreferences';
import {withSupplyTranslations,type SupplyItemTranslations} from '../features/administration/locale';
import {supplyClaimHandlerKind,type SupplyItemType} from '../features/administration/routingContracts';
import {translatedSupplyRow} from './administrationWarehouses';
import {currentSupplyHandlers,personalSupplyHistory} from './administrationBotLookups';
import {supplyBotAppId,supplyBotEmployeeMatch,supplyBotPrincipalPrefix,uniqueFormalSupplyEmployeeNumber} from './administrationBotEmployees';
import {requireSupplyDirectoryIdentity,supplyIdentityEnrollment,supplyDirectoryDepartment,type SupplyDirectoryStamp,type SupplyIdentityGuard} from './administrationSupplyIdentity';

type SupplyBotConfig={appId:string;groupId:string};
export function supplyBotConfig(groupId:string):SupplyBotConfig|null{
 return internalBotAccountGroupPattern.test(groupId)?{appId:supplyBotAppId(),groupId}:null;
}
const denied=()=>supplyError('HR_SUPPLIES_FORBIDDEN','员工身份或企业状态不可用，请联系管理员。',403);

function terminalSupplyCard(status: 'acknowledged' | 'fulfilled' | 'rejected', statusLabel: string,
  operatorName: string, actedAt: string, reason?: string) {
  // The receipt also carries the native card fields read by the Wave 5 bot.
  const plain = (content: string) => ({ tag: 'plain_text', content });
  return {
    status, statusLabel, operatorName, actedAt, ...(reason === undefined ? {} : { reason }),
    schema: '2.0',
    config: { wide_screen_mode: true },
    header: { template: status === 'rejected' ? 'red' : 'green', title: plain(statusLabel) },
    body: { elements: [{ tag: 'div', text: plain([operatorName, actedAt, reason].filter(Boolean).join('\n')) }] },
  };
}

export async function botSupplyCardAction(db: D1Database, config: FeishuConfig, request: SupplyCardRequest) {
  const { action, actor: { openId, locale }, input } = request;
  const value = { requestId: input.requestId, deliveryId: input.deliveryId };
  if (action === 'supply-reject-open') return { card: await supplyRejectionForm(db, config, openId, value, locale) };
  if (action === 'supply-acknowledge') {
    const result = await acceptSupplyAcknowledgment(db, config, openId, value, locale);
    const words = supplyWords(result.locale);
    return { toast: words.toastAck, cardState: terminalSupplyCard('acknowledged', words.toastAck, result.operator_name, result.confirmed_at) };
  }
  if (action === 'supply-reject-submit') {
    const result = await rejectSupply(db, config, openId, value, request.input.reason, locale);
    const words = supplyWords(result.locale);
    return { toast: words.toastRejected, rejectionId: result.id,
      cardState: terminalSupplyCard('rejected', words.rejectedStatus, result.operator_name, result.confirmed_at, result.reason) };
  }
  const lineId = action === 'supply-fulfill-submit' ? request.input.lineId : '';
  const result = action === 'supply-fulfill-submit'
    ? await fulfillSupplyForCard(db, config, openId, value, request.input.lineId, request.input.quantity)
    : await fulfillSupplyCardBatch(db, config, openId, value);
  const context = await supplyCardContext(db, config, openId, value, locale);
  const results = await db.batch([...context.checks, db.prepare(`SELECT r.fulfilled_at,r.fulfilled_by,
    (SELECT m.operator_name FROM administration_stock_movements m WHERE m.account_group_id=r.account_group_id
      AND json_extract(m.request_json,'$.requestId')=r.id AND json_extract(m.request_json,'$.action')='fulfill_partial_issue' LIMIT 1) operator_name
    FROM administration_requests r WHERE r.account_group_id=? AND ${visibleRecordSql} AND ${processingAnchorSql()}=?
      AND r.status='fulfilled' AND (?='' OR r.id=?) ORDER BY r.fulfilled_at DESC,r.id LIMIT 1`)
    .bind(config.groupId, input.requestId, lineId, lineId)]);
  const receipt = results.at(-1)?.results[0] as { fulfilled_at: string; fulfilled_by: string; operator_name: string | null } | undefined;
  if (!receipt) throw expectedHttpError('state_conflict');
  const words = supplyWords(context.locale);
  const toast = action === 'supply-fulfill-submit' ? request.input.quantity === 0 ? words.toastZero : words.toastIssued
    : 'replayed' in result && result.replayed ? words.toastAllReplay : words.toastAll;
  return { ...result, toast,
    cardState: terminalSupplyCard('fulfilled', request.action === 'supply-fulfill-submit' && request.input.quantity === 0 ? words.unissued : words.done,
      receipt.operator_name ?? receipt.fulfilled_by, receipt.fulfilled_at) };
}

type Employee={id:string;name:string;employee_no:string;version:number;employment_status:'active'|'probation'};
type Guard=SupplyIdentityGuard&{revalidate?:()=>Promise<unknown>};
const combined=(a:Guard,b:SupplyIdentityGuard):Guard=>({...a,sql:`(${a.sql}) AND (${b.sql})`,bindings:[...a.bindings,...b.bindings]});
const groupGuard=`EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)`;
function identityGuard(service:SupplyBotConfig,employee:Employee,match:ReturnType<typeof supplyBotEmployeeMatch>){return {
 sql:`${groupGuard} AND EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=? AND e.id=? AND e.name=?
 AND e.employee_no=? AND e.version=? AND e.employment_status=? AND ${match.sql})`,
 bindings:[service.groupId,service.groupId,service.groupId,employee.id,employee.name,employee.employee_no,employee.version,employee.employment_status,...match.bindings],
};}
async function identity(service:SupplyBotConfig,input:SupplyBotActor,config:FeishuConfig|null,db:D1Database){
 if(service.appId!==supplyBotAppId()||config&&config.groupId!==service.groupId)throw denied();
 let actor:SupplyBotActor;try{actor=parseSupplyBotActor(input);}catch{throw denied();}
 const principalId=supplyBotPrincipalPrefix(service.appId)+actor.openId;
 if(actor.unionId){
  if(!config||config.groupId!==service.groupId)throw supplyError('HR_SUPPLIES_DIRECTORY_STALE','企业通讯录暂未就绪，请稍后重试。',503);
  const verifiedAt=actor.verifiedAt??0;
  if(verifiedAt<Date.now()-600000||verifiedAt>Date.now()+60000)throw supplyError('HR_SUPPLIES_PROFILE_UNAVAILABLE','本人核验已过期，请重试。',503);
  const {person,guard:directoryGuard}=await requireSupplyDirectoryIdentity(db,config,actor.openId,actor.unionId);
  const department=await supplyDirectoryDepartment(db,service.groupId,person);
  let guard:Guard=combined(directoryGuard,department.guard);
  guard=combined(guard,{sql:'? BETWEEN (unixepoch()*1000)-600000 AND (unixepoch()*1000)+61000',bindings:[verifiedAt]});
  guard.revalidate=async()=>{await requireSupplyDirectoryIdentity(db,config,actor.openId,actor.unionId!,person.id);throw supplyError('HR_SUPPLIES_DIRECTORY_STALE','员工资料刚更新，请稍后重新核验。',503);};
  // HR evidence enriches purchase eligibility; it is not a prerequisite for stock access.
  const match=supplyBotEmployeeMatch(principalId,config,actor.employeeNo,true);
  const purchaseMatch={sql:`(${match.sql}) AND (
   EXISTS(SELECT 1 FROM probation_org_people owner WHERE owner.account_group_id=e.account_group_id AND owner.id=? AND owner.name=?
    AND ((${uniqueFormalSupplyEmployeeNumber}) OR NOT EXISTS(
     SELECT 1 FROM probation_org_people namesake WHERE namesake.account_group_id=owner.account_group_id
     AND namesake.observed_at=owner.observed_at AND namesake.name=owner.name AND namesake.id<>owner.id)))
   OR EXISTS(SELECT 1 FROM probation_roster_links link JOIN probation_roster_candidates source
    ON source.account_group_id=link.account_group_id AND source.source_id=link.source_id
    WHERE link.account_group_id=e.account_group_id AND link.employee_id=e.id AND source.hr_app=? AND source.web_app=? AND source.tenant_key=?
     AND source.hr_open_id=? AND source.union_id=? AND source.name=? AND source.employee_no=? AND source.conflict=0
     AND source.observed_at BETWEEN unixepoch()*1000-36*3600000 AND unixepoch()*1000+60000))`,
   bindings:[...match.bindings,person.id,actor.name,actor.employeeNo,service.appId,config.appId,config.tenantKey,actor.openId,actor.unionId,actor.name,actor.employeeNo]};
  const employee=actor.employeeNo?await db.prepare(`SELECT e.id,e.name,e.employee_no,e.version,e.employment_status FROM employee_records e
   WHERE e.account_group_id=? AND e.name=? AND ${purchaseMatch.sql}`).bind(service.groupId,actor.name,...purchaseMatch.bindings).first<Employee>():null;
  const purchaseEligible=employee?.employment_status==='active';
  const purchaseGuard=employee?combined(guard,identityGuard(service,employee,purchaseMatch)):guard;
  const saved=await readSupplyPreference(db,service.groupId,principalId,actor.locale),preference=supplyPreferenceView(saved.locale,actor.warehouseId??saved.warehouseId);
  const preferenceWrites=actor.locale!==undefined||actor.warehouseId!==undefined?[supplyIdentityEnrollment(db,config,person),supplyPreferenceStatement(db,service.groupId,principalId,preference.locale,employee?.id??'',preference.locale==='vi'?actor.warehouseId:undefined)]:[];
  return {actor,employee,principalId,purchaseEligible,guard,purchaseGuard,preference,preferenceWrites,
   directory:department.stamp as SupplyDirectoryStamp|undefined,claimName:person.name,enrollments:[supplyIdentityEnrollment(db,config,person)]};
 }
 if(getRuntimeEnv('HR_BOT_SUPPLIES_DIRECTORY_REQUIRED')==='1')throw supplyError('HR_SUPPLIES_PROFILE_UNAVAILABLE','本人核验需刷新，请重新打开领用。',503);
 // Source numbers cross into FORGE only through an explicitly reviewed roster link.
 const match=supplyBotEmployeeMatch(principalId,config,actor.employeeNo);
 const employee=await db.prepare(`SELECT e.id,e.name,e.employee_no,e.version,e.employment_status FROM employee_records e
  WHERE e.account_group_id=? AND e.name=? AND ${match.sql}`).bind(service.groupId,actor.name,...match.bindings).first<Employee>();
 if(!employee)throw denied();
 const guard=identityGuard(service,employee,match);
 if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw denied();
 const saved=await readSupplyPreference(db,service.groupId,principalId,actor.locale),preference=supplyPreferenceView(saved.locale,actor.warehouseId??saved.warehouseId);
 const preferenceWrites=actor.locale!==undefined||actor.warehouseId!==undefined?[supplyPreferenceStatement(db,service.groupId,principalId,preference.locale,employee.id,preference.locale==='vi'?actor.warehouseId:undefined)]:[];
 return {actor,employee,principalId,purchaseEligible:employee.employment_status==='active',guard:guard as Guard,purchaseGuard:guard as Guard,preference,preferenceWrites,directory:undefined as SupplyDirectoryStamp|undefined,claimName:employee.name,enrollments:[] as D1PreparedStatement[]};
}
async function authorizedBatch(db:D1Database,guard:Guard,statements:D1PreparedStatement[],checks:D1PreparedStatement[]=[]){
 try{await db.batch([tenantTransactionCheck(db,guard.sql,...guard.bindings),...checks,...statements]);}
 catch(error){
  if(error instanceof Error&&/malformed JSON/i.test(error.message)){
   if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()){if(guard.revalidate)await guard.revalidate();throw denied();}
   throw expectedHttpError('state_conflict');
  }
  throw error;
 }
}
export async function botSupplyLookup(service:SupplyBotConfig,request:SupplyBotLookup,config:FeishuConfig|null,db=env.DB){
 const {guard,purchaseGuard,employee,principalId,purchaseEligible,preference,directory}=await identity(service,request.actor,config,db);
 if(!purchaseEligible&&request.kind==='purchase')throw directory?supplyError('HR_SUPPLIES_PURCHASE_FORBIDDEN','采购资格尚未核验，请联系管理员。',403):denied();
 const warehouse=preference.warehouseId,checks:D1PreparedStatement[]=[];
 if(warehouse){
  checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_warehouses WHERE account_group_id=? AND id=? AND enabled=1)
   OR (?='cn' AND NOT EXISTS(SELECT 1 FROM administration_warehouses WHERE account_group_id=? AND id='cn'))`,service.groupId,warehouse,warehouse,service.groupId));
 }
 if(request.action==='status'){
  const result=warehouse?await personalSupplyHistory(db,service.groupId,warehouse,principalId,employee?.id??'',preference.locale,request.query,purchaseEligible?request.kind:'claim',directory,request.pendingPage,
   request.recordId?{recordId:request.recordId,config,checks}:undefined):{records:[],hasMore:false};
  await authorizedBatch(db,employee?purchaseGuard:guard,[],checks);
  return {...preference,...result};
 }
 const result=warehouse?await currentSupplyHandlers(db,service.groupId,warehouse,request.query,request.kind??'claim',config):{handlers:[],checks:[]};
 await authorizedBatch(db,request.kind==='purchase'?purchaseGuard:guard,[],[...checks,...result.checks]);
 return {...preference,handlers:result.handlers};
}
export async function botSupplyCatalog(service:SupplyBotConfig,actor:SupplyBotActor,query:string,config:FeishuConfig|null,db=env.DB){
 if(typeof query!=='string'||query.length>80)throw expectedHttpError('invalid_request');
 const {guard,purchaseGuard,purchaseEligible,preference,preferenceWrites}=await identity(service,actor,config,db),warehouseId=preference.warehouseId,s=warehouseId?await readSupplySettings(db,service.groupId,warehouseId):null;
 const rows=warehouseId?(await db.prepare(`SELECT id,item_type AS itemType,name,specification,category,unit,version,warehouse_id AS warehouseId,translations_json,stock_quantity AS stockQuantity FROM administration_items WHERE account_group_id=? AND warehouse_id=? AND enabled=1 ORDER BY category,name,id`).bind(service.groupId,warehouseId).all<{id:string;itemType:SupplyItemType;name:string;specification:string;category:string;unit:string;version:number;warehouseId:'cn'|'th';translations_json:string;stockQuantity:number|null}>()).results:[];
 const it=warehouseId==='cn'?await readSupplySettings(db,service.groupId,warehouseId,'it'):null,officeReady=!!s&&await recipientAvailable(db,s,config),itReady=!!it&&await recipientAvailable(db,it,config);
 const ledgerReady=!!s?.base_app_token&&!!s?.base_table_id;
 const search=query.trim().toLocaleLowerCase(),items=rows.map(({translations_json,...row})=>withSupplyTranslations({...row,claimAvailable:ledgerReady&&(supplyClaimHandlerKind(row.itemType,row.warehouseId)==='it'?itReady:officeReady),translations:JSON.parse(translations_json||'{}') as SupplyItemTranslations})).filter(row=>!search||[row.name,row.specification,row.category,...Object.values(row.translations).flatMap(t=>[t?.name??'',t?.specification??'',t?.category??''])].some(text=>text.toLocaleLowerCase().includes(search)));
 const handlerReady=officeReady||itReady;
 const canClaim=handlerReady&&ledgerReady,canPurchase=handlerReady&&purchaseEligible;
 await authorizedBatch(db,canPurchase?purchaseGuard:guard,preferenceWrites);
 return {...preference,items,total:items.length,canClaim,canPurchase,recipientName:s?.recipient_name??''};
}
export async function botClaimSupply(service:SupplyBotConfig,inputActor:SupplyBotActor,input:unknown,config:FeishuConfig|null,db=env.DB){
 const {employee,principalId,guard,preference,preferenceWrites,directory,claimName,enrollments}=await identity(service,inputActor,config,db);
 if(preference.requiresWarehouseSelection)throw supplyError('SUPPLY_WAREHOUSE_REQUIRED','请选择物资库。',409);
 const record=await claimSupplyWithPrincipal({group:service.groupId,id:principalId,name:claimName,username:employee?(employee.employee_no||employee.id):'',employeeId:employee?.id,warehouseId:preference.warehouseId!,directory},input,config,db,
  (statements,checks)=>authorizedBatch(db,guard,[...enrollments,...preferenceWrites,...statements],checks));
 const remaining=await db.prepare('SELECT i.stock_quantity AS quantity FROM administration_items i JOIN administration_requests r ON r.account_group_id=i.account_group_id AND r.item_id=i.id WHERE r.account_group_id=? AND r.id=?').bind(service.groupId,record.id).first<{quantity:number|null}>();
 return {record:withSupplyTranslations({id:record.id,itemName:record.itemName,specification:record.specification,quantity:record.quantity,unit:record.unit,createdAt:record.createdAt,status:record.status,translations:translatedSupplyRow(record).translations}),remainingQuantity:remaining?.quantity??null};
}
export async function botClaimSupplyBatch(service:SupplyBotConfig,inputActor:SupplyBotActor,input:unknown,config:FeishuConfig|null,db=env.DB){
 const {employee,principalId,guard,preference,preferenceWrites,directory,claimName,enrollments}=await identity(service,inputActor,config,db);
 if(preference.requiresWarehouseSelection)throw supplyError('SUPPLY_WAREHOUSE_REQUIRED','请选择物资库。',409);
 const result=await claimSupplyBatchWithPrincipal({group:service.groupId,id:principalId,name:claimName,username:employee?(employee.employee_no||employee.id):'',employeeId:employee?.id,warehouseId:preference.warehouseId!,directory},input,config,db,(statements,checks)=>authorizedBatch(db,guard,[...enrollments,...preferenceWrites,...statements],checks));
 return {...result,record:{...result.record,items:result.record.items.map(translatedSupplyRow)}};
}
export async function botRequestPurchase(service:SupplyBotConfig,inputActor:SupplyBotActor,input:unknown,config:FeishuConfig|null,db=env.DB){
 const {employee,principalId,purchaseEligible,purchaseGuard,preference,preferenceWrites,directory,enrollments}=await identity(service,inputActor,config,db);
 if(!purchaseEligible||!employee)throw directory?supplyError('HR_SUPPLIES_PURCHASE_FORBIDDEN','采购资格尚未核验，请联系管理员。',403):denied();
 if(preference.requiresWarehouseSelection)throw supplyError('SUPPLY_WAREHOUSE_REQUIRED','请选择物资库。',409);
 return requestSupplyPurchase(db,config,service.groupId,{id:principalId,employeeId:employee.id,name:employee.name,username:employee.employee_no||employee.id,warehouseId:preference.warehouseId!,locale:preference.locale},input,(statements,checks)=>authorizedBatch(db,purchaseGuard,[...enrollments,...preferenceWrites,...statements],checks));
}
