import { readSupplySettings, recipientAvailable, supplyError, type SupplySettings } from './administration';
import { tenantTransactionCheck } from './tenantTransactions';
import {supplySummary,supplyRequestItem} from './administrationSummaries';
import { FeishuError, feishuHrSuppliesReturnConfig, sendFeishuText, type FeishuConfig } from '../lib/server/feishuClient';
import {readSupplyPreference,supplyPreferenceStatement,supplyRecipientLocale} from './administrationPreferences';
import {normalizeSupplyLocale,type SupplyLocale} from '../features/administration/locale';
import {supplyWords,supplyItemDetail,supplyFulfillmentNotice,supplyResponseNotice} from '../features/administration/notificationI18n';
import {processingAnchorSql} from './administrationRouting';
import {supplySettingsGuard} from './administrationWarehouses';
import {supplyBotAppId,supplyBotEmployeeMatch,supplyBotPrincipalPrefix} from './administrationBotEmployees';
import {requireSupplyDirectoryIdentity} from './administrationSupplyIdentity';
import {DomainError} from '../lib/server/httpErrors';
import {getRuntimeEnv} from '../app/runtimeEnv';
import {isFeishuNotificationMuted} from './feishuNotificationMute';

type Destination={kind:'hr'|'forge'|'unavailable';appId:string;tenantKey:string;openId:string;requesterId:string;employeeId?:string;personId?:string;unionId?:string;locale?:SupplyLocale};
type Request={requester_id:string;requester_name:string;requester_username:string;requester_directory_id?:string;requester_union_id?:string;created_at?:string;item_name:string;quantity:number;unit:string;specification?:string;translations_json?:string;warehouse_id?:'cn'|'th';handler_kind?:'office'|'it'};
const requestIdentityColumns='requester_id,requester_name,requester_username,requester_directory_id,requester_union_id,created_at';
export type SupplyAcknowledgment={id:string;confirmed_at:string;status:string;operator_open_id:string;operator_name:string};
const denied=()=>supplyError('SUPPLY_ACK_FORBIDDEN','当前领用单或行政接收人不可用。',403);
const groupGuard=`EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)`;
const bindingGuard=`EXISTS(SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id AND u.status='active'
 JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=b.account_group_id AND m.status='active' AND m.role<>'visitor'
 WHERE b.account_group_id=? AND b.user_id=? AND b.open_id=? AND b.app_id=? AND b.tenant_key=? AND b.enabled=1
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at=''))`;
async function directoryRecipientStatus(db:D1Database,config:FeishuConfig,openId:string,unionId:string,personId:string){
 try{
  await requireSupplyDirectoryIdentity(db,config,openId,unionId,personId);
  return 'available';
 }catch(error){
  if(error instanceof DomainError){
   if(error.code==='HR_SUPPLIES_DIRECTORY_STALE')return 'stale';
   if(error.status===403||error.status===409)return 'unavailable';
  }
  throw error;
 }
}
type RecipientStatus=Awaited<ReturnType<typeof directoryRecipientStatus>>;
type ReturnPhase='queue'|'send';
function canReceive(status:RecipientStatus,phase:ReturnPhase){
 // A directory refresh can delay delivery without losing the original receipt or its UUID.
 if(phase==='send'&&status==='stale')throw new FeishuError('HR_SUPPLIES_DIRECTORY_STALE',true);
 return status!=='unavailable';
}
function checkDeliveryStatus(status:RecipientStatus){
 if(!canReceive(status,'send'))throw new FeishuError('RETURN_RECIPIENT_UNAVAILABLE');
}
export async function legacyBotRequesterAvailable(db:D1Database,config:FeishuConfig,requesterId:string,createdAt:string|undefined,phase:ReturnPhase){
 const prefix=supplyBotPrincipalPrefix();
 const openId=requesterId.startsWith(prefix)?requesterId.slice(prefix.length):'';
 if(!/^ou_[A-Za-z0-9_-]+$/u.test(openId))return false;
 const anchor=await db.prepare('SELECT person_id,union_id,created_at,legacy_verified FROM administration_supply_identities WHERE account_group_id=? AND requester_id=?')
  .bind(config.groupId,requesterId).first<{person_id:string;union_id:string;created_at:string;legacy_verified:number}>();
 const required=getRuntimeEnv('HR_BOT_SUPPLIES_DIRECTORY_REQUIRED')==='1';
 if(!anchor)return !required;
 // An identity enrolled after an unstamped order cannot establish who placed that order.
 if(required&&!anchor.legacy_verified&&!(Date.parse(anchor.created_at)<=Date.parse(createdAt??'')))return false;
 return canReceive(await directoryRecipientStatus(db,config,openId,anchor.union_id,anchor.person_id),phase);
}
export async function returnDestination(db:D1Database,config:FeishuConfig,r:Request,purpose:'claim'|'purchase',phase:ReturnPhase='queue'):Promise<Destination>{
 const locale=(await readSupplyPreference(db,config.groupId,r.requester_id)).locale,unavailable:Destination={kind:'unavailable',appId:'',tenantKey:config.tenantKey,openId:'',requesterId:r.requester_id,locale};
 const appId=supplyBotAppId(),prefix=supplyBotPrincipalPrefix(appId);
 if(r.requester_id.startsWith(prefix)){
  const openId=r.requester_id.slice(prefix.length);
  if(!/^ou_[A-Za-z0-9_-]+$/u.test(openId))return unavailable;
  if(purpose==='claim'&&(r.requester_directory_id||r.requester_union_id)){
   const personId=r.requester_directory_id,unionId=r.requester_union_id;
   if(!personId||!unionId||!canReceive(await directoryRecipientStatus(db,config,openId,unionId,personId),phase))return unavailable;
   return {kind:'hr',appId,tenantKey:config.tenantKey,openId,requesterId:r.requester_id,personId,unionId,locale};
  }
  const match=supplyBotEmployeeMatch(r.requester_id,config);
  const eligible=purpose==='claim'?match.sql:"e.status='active' AND e.employment_status='active' AND e.deleted_at=''";
  const employees=(await db.prepare(`SELECT e.id FROM employee_records e WHERE e.account_group_id=? AND e.name=? AND (e.employee_no=? OR (e.employee_no='' AND e.id=?)) AND ${eligible} LIMIT 2`).bind(config.groupId,r.requester_name,r.requester_username,r.requester_username,...(purpose==='claim'?match.bindings:[])).all<{id:string}>()).results;
  if(employees.length!==1||!await legacyBotRequesterAvailable(db,config,r.requester_id,r.created_at,phase))return unavailable;
  return {kind:'hr',appId,tenantKey:config.tenantKey,openId,requesterId:r.requester_id,employeeId:employees[0].id,locale};
 }
 if(r.requester_id.startsWith('hr-bot:')||r.requester_directory_id||r.requester_union_id)return unavailable;
 const candidate=await db.prepare('SELECT open_id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND app_id=? AND tenant_key=? AND enabled=1').bind(config.groupId,r.requester_id,config.appId,config.tenantKey).first<{open_id:string}>();
 if(candidate&&/^ou_[A-Za-z0-9_-]+$/u.test(candidate.open_id)&&await db.prepare(`SELECT 1 WHERE ${bindingGuard}`).bind(config.groupId,r.requester_id,candidate.open_id,config.appId,config.tenantKey).first())return {kind:'forge',appId:config.appId,tenantKey:config.tenantKey,openId:candidate.open_id,requesterId:r.requester_id,locale};
 return unavailable;
}
/** Authentication is supplied by the existing Feishu ingress; all authorization is repeated in this batch. */
export async function supplyCardContext(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>,selectedLocale?:SupplyLocale){
 if(!/^ou_[A-Za-z0-9_-]+$/u.test(openId)||typeof value.requestId!=='string'||!value.requestId||value.requestId.length>80||typeof value.deliveryId!=='string'||!value.deliveryId||value.deliveryId.length>80)throw denied();
 const r=await db.prepare(`SELECT ${requestIdentityColumns},item_name,specification,quantity,unit,translations_json,warehouse_id,handler_kind FROM administration_requests WHERE account_group_id=? AND id=?`).bind(config.groupId,value.requestId).first<Request>();
 if(!r)throw denied();
 const s=await readSupplySettings(db,config.groupId,r.warehouse_id??'cn',r.handler_kind??'office');
 if(!s||s.recipient_open_id!==openId||!await recipientAvailable(db,s,config))throw denied();
 const delivery=await db.prepare("SELECT destination_json FROM administration_deliveries WHERE account_group_id=? AND id=? AND request_id=? AND channel='notification'").bind(config.groupId,value.deliveryId,value.requestId).first<{destination_json:string}>();
 if(!delivery)throw denied();let snapshot:SupplySettings&{locale?:SupplyLocale};
 try{snapshot=JSON.parse(delivery.destination_json);}catch{throw denied();}
 if(!snapshot||snapshot.account_group_id!==config.groupId||snapshot.app_id!==config.appId||snapshot.tenant_key!==config.tenantKey||snapshot.recipient_open_id!==openId||snapshot.recipient_user_id!==s.recipient_user_id||snapshot.recipient_employee_id!==s.recipient_employee_id||snapshot.recipient_name!==s.recipient_name)throw denied();
 const settingsGuard=supplySettingsGuard(s),checks=[tenantTransactionCheck(db,groupGuard,config.groupId,config.groupId),tenantTransactionCheck(db,settingsGuard.sql,...settingsGuard.bindings),
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM ${s.handlerVersion?'administration_handler_settings':'administration_settings'} WHERE account_group_id=? AND version=? AND recipient_open_id=? AND recipient_user_id=? AND recipient_employee_id=? AND recipient_name=? AND app_id=? AND tenant_key=?${s.handlerVersion?' AND warehouse_id=? AND handler_kind=?':''})`,config.groupId,s.handlerVersion||s.version,openId,s.recipient_user_id,s.recipient_employee_id,s.recipient_name,config.appId,config.tenantKey,...(s.handlerVersion?[s.warehouseId,s.handlerKind]:[])),
  tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM administration_deliveries WHERE account_group_id=? AND id=? AND request_id=? AND channel='notification' AND destination_json=?)",config.groupId,value.deliveryId,value.requestId,delivery.destination_json),
  tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=? AND requester_id=? AND requester_name=? AND requester_username=? AND requester_directory_id=? AND requester_union_id=? AND created_at=?)',config.groupId,value.requestId,r.requester_id,r.requester_name,r.requester_username,r.requester_directory_id??'',r.requester_union_id??'',r.created_at??''),
 ];
 if(s.recipient_user_id)checks.push(tenantTransactionCheck(db,bindingGuard,config.groupId,s.recipient_user_id,openId,config.appId,config.tenantKey));
 else{
  const employee=await db.prepare('SELECT version FROM employee_records WHERE account_group_id=? AND id=?').bind(config.groupId,s.recipient_employee_id).first<{version:number}>();
  if(!employee)throw denied();
  checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND name=? AND version=? AND status='active' AND employment_status='active' AND deleted_at='')",config.groupId,s.recipient_employee_id,s.recipient_name,employee.version));
 }
 const destination=await returnDestination(db,config,r,'claim');
 const locale=selectedLocale??(snapshot.locale?normalizeSupplyLocale(snapshot.locale):await supplyRecipientLocale(db,s));
 if(selectedLocale!==undefined)await db.batch([...checks,supplyPreferenceStatement(db,config.groupId,s.recipient_user_id||`feishu:${config.appId}:${openId}`,selectedLocale,s.recipient_employee_id)]);
 return {s,r,checks,destination,locale};
}
export async function acceptSupplyAcknowledgment(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>,selectedLocale?:SupplyLocale){
 const {s,r,checks,destination,locale}=await supplyCardContext(db,config,openId,value,selectedLocale),now=new Date().toISOString();
 checks.push(tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_rejection_lines WHERE account_group_id=? AND request_id=?)',config.groupId,value.requestId as string));
 try{await db.batch([...checks,db.prepare(`INSERT INTO administration_acknowledgments(account_group_id,id,request_id,notification_delivery_id,operator_open_id,operator_name,confirmed_at,status,available_at,error_code,destination_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,request_id) DO NOTHING`).bind(config.groupId,crypto.randomUUID(),value.requestId,value.deliveryId,openId,s.recipient_name,now,destination.kind==='unavailable'?'failed':'pending',now,destination.kind==='unavailable'?'RETURN_RECIPIENT_UNAVAILABLE':'',JSON.stringify(destination),now,now)]);}
 catch(error){if(error instanceof Error&&/malformed JSON|ENTERPRISE_DELETION/u.test(error.message))throw denied();throw error;}
 const acknowledgment=(await db.prepare('SELECT id,confirmed_at,status,operator_open_id,operator_name FROM administration_acknowledgments WHERE account_group_id=? AND request_id=?').bind(config.groupId,value.requestId).first<SupplyAcknowledgment>())!;
 const summary=await supplySummary(db,config.groupId,value.requestId as string,locale),w=supplyWords(locale);
 return {...acknowledgment,locale,detailLimit:summary?4000 as const:500 as const,detail:`${s.recipient_name}${locale==='zh'?'':' '}${w.receivedBy}\n${summary??supplyItemDetail(supplyRequestItem(r),r.quantity,locale)}\n${w.requestId}：${value.requestId}`};
}

/** Durable result notification is part of the stock/status transaction, independent of receipt acknowledgment. */
export async function fulfillmentNoticeStatements(db:D1Database,config:FeishuConfig|null,group:string,requestId:string,issued:number,operator:string){
 const r=await db.prepare(`SELECT ${requestIdentityColumns},item_name,quantity,unit,specification,translations_json FROM administration_requests WHERE account_group_id=? AND id=?`).bind(group,requestId).first<Request&{specification:string}>();
 if(!r)throw supplyError('SUPPLY_MISSING','领用记录不存在。');
 const destination:Destination=config&&config.groupId===group?await returnDestination(db,config,r,'claim'):{kind:'unavailable',appId:'',tenantKey:'',openId:'',requesterId:r.requester_id};
 const now=new Date().toISOString(),text=supplyFulfillmentNotice(destination.locale,supplyRequestItem(r),r.quantity,issued,operator,requestId);
 return [db.prepare(`INSERT INTO administration_fulfillment_notices(account_group_id,id,request_id,notice_text,destination_json,status,available_at,error_code,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(group,crypto.randomUUID(),requestId,text,JSON.stringify(destination),destination.kind==='unavailable'?'failed':'pending',now,destination.kind==='unavailable'?'RETURN_RECIPIENT_UNAVAILABLE':'',now,now),
  db.prepare(`UPDATE administration_acknowledgments SET status='failed',error_code='REQUEST_FULFILLED',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND status IN('pending','sending') AND request_id=(SELECT ${processingAnchorSql()} FROM administration_requests r WHERE r.account_group_id=? AND r.id=?)`).bind(now,group,group,requestId)];
}

type Outbox={notice_text?:string;reason?:string;account_group_id:string;id:string;request_id:string;attempts:number;destination_json:string;first_attempt_at:string};
type DispatchOptions={requestId?:string;groupId?:string;send?:typeof sendFeishuText};
/** Shared by callback scheduling and the established administration-deliveries cron recovery. */
export function dispatchSupplyAcknowledgments(db:D1Database,config:FeishuConfig|null,options:DispatchOptions={}){return dispatchSupplyResponses(db,config,options,'ack');}
export function dispatchSupplyRejections(db:D1Database,config:FeishuConfig|null,options:DispatchOptions={}){return dispatchSupplyResponses(db,config,options,'rejection');}
export function dispatchSupplyFulfillments(db:D1Database,config:FeishuConfig|null,options:DispatchOptions={}){return dispatchSupplyResponses(db,config,options,'fulfillment');}
async function dispatchSupplyResponses(db:D1Database,config:FeishuConfig|null,options:DispatchOptions,kind:'ack'|'rejection'|'fulfillment'){
 const rejected=kind==='rejection',table=kind==='fulfillment'?'administration_fulfillment_notices':rejected?'administration_rejections':'administration_acknowledgments';
 if(!config)return {sent:0};
 const now=new Date().toISOString(),args:(string|number)[]=[config.groupId,now,now];
 await db.prepare(`UPDATE ${table} SET status='failed',error_code='ATTEMPTS_EXHAUSTED',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND attempts>=8 AND (status='pending' OR (status='sending' AND lease_until<?))`).bind(now,config.groupId,now).run();
 const filter=options.requestId&&options.groupId?' AND request_id=? AND account_group_id=?':'';
 if(filter)args.push(options.requestId!,options.groupId!);
 const rows=await db.prepare(`SELECT * FROM ${table} WHERE account_group_id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))${filter} ORDER BY created_at,id LIMIT 12`).bind(...args).all<Outbox>();
 let sent=0;
 for(const row of rows.results){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claim=await db.prepare(`UPDATE ${table} SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE account_group_id=? AND id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))`).bind(lease,until,started,row.account_group_id,row.id,started,started).run();
  if(!claim.meta.changes)continue;
  try{
   const destination=JSON.parse(row.destination_json) as Destination;
   const assertRecipientUnmuted=async()=>{
    if(await isFeishuNotificationMuted(db,row.account_group_id,{userId:destination.requesterId,openId:destination.openId}))
     throw new FeishuError('RECIPIENT_MUTED');
   };
   await assertRecipientUnmuted();
   const sender=destination.kind==='hr'?feishuHrSuppliesReturnConfig(config):destination.kind==='forge'?config:null;
   if(!sender)throw new FeishuError(destination.kind==='hr'?'HR_RETURN_NOT_CONFIGURED':'RETURN_RECIPIENT_UNAVAILABLE',destination.kind==='hr');
   const guard=async()=>{
    await assertRecipientUnmuted();
    const held=await db.prepare(`SELECT a.first_attempt_at FROM ${table} a WHERE a.account_group_id=? AND a.id=? AND a.lease_token=? AND a.status='sending' AND a.lease_until>? AND ${groupGuard}`).bind(row.account_group_id,row.id,lease,new Date().toISOString(),row.account_group_id,row.account_group_id).first<{first_attempt_at:string}>();
    if(!held)throw new FeishuError('RETURN_DESTINATION_UNAVAILABLE');
    if(kind==='ack'&&await db.prepare('SELECT 1 FROM administration_rejection_lines WHERE account_group_id=? AND request_id=?').bind(row.account_group_id,row.request_id).first())throw new FeishuError('REQUEST_REJECTED');
    if(kind==='ack'&&await db.prepare(`SELECT 1 FROM administration_requests r WHERE r.account_group_id=? AND r.status='fulfilled' AND ${processingAnchorSql()}=? LIMIT 1`).bind(row.account_group_id,row.request_id).first())throw new FeishuError('REQUEST_FULFILLED');
    if(held.first_attempt_at&&Date.now()-Date.parse(held.first_attempt_at)>50*60000)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
    if(destination.appId!==sender.appId||destination.tenantKey!==sender.tenantKey||row.account_group_id!==sender.groupId||!/^ou_[A-Za-z0-9_-]+$/u.test(destination.openId))throw new FeishuError('RETURN_APPLICATION_CHANGED');
    const r=await db.prepare(`SELECT ${requestIdentityColumns} FROM administration_requests WHERE account_group_id=? AND id=?`).bind(row.account_group_id,row.request_id).first<Request>();
    if(!r||r.requester_id!==destination.requesterId)throw new FeishuError('RETURN_RECIPIENT_CHANGED');
    if(r.requester_directory_id||r.requester_union_id||destination.personId||destination.unionId){
     if(destination.kind!=='hr'||destination.requesterId!==supplyBotPrincipalPrefix()+destination.openId||
        !destination.personId||!destination.unionId||destination.personId!==r.requester_directory_id||
        destination.unionId!==r.requester_union_id)throw new FeishuError('RETURN_RECIPIENT_CHANGED');
     checkDeliveryStatus(await directoryRecipientStatus(db,config,destination.openId,destination.unionId,destination.personId));
     return;
    }
    if(destination.kind==='hr'){
     if(destination.requesterId!==supplyBotPrincipalPrefix()+destination.openId||!destination.employeeId)throw new FeishuError('RETURN_RECIPIENT_CHANGED');
     const match=supplyBotEmployeeMatch(destination.requesterId,config);
     const active=await db.prepare(`SELECT 1 FROM employee_records e WHERE e.account_group_id=? AND e.id=? AND e.name=? AND (e.employee_no=? OR (e.employee_no='' AND e.id=?)) AND ${match.sql}`).bind(row.account_group_id,destination.employeeId,r.requester_name,r.requester_username,r.requester_username,...match.bindings).first();
     if(!active)throw new FeishuError('RETURN_RECIPIENT_UNAVAILABLE');
     if(!await legacyBotRequesterAvailable(db,config,destination.requesterId,r.created_at,'send'))throw new FeishuError('RETURN_RECIPIENT_UNAVAILABLE');
    }else if(destination.kind!=='forge'||!await db.prepare(`SELECT 1 WHERE ${bindingGuard}`).bind(row.account_group_id,destination.requesterId,destination.openId,sender.appId,sender.tenantKey).first())throw new FeishuError('RETURN_RECIPIENT_UNAVAILABLE');
   };
   await guard();
   const record=await db.prepare('SELECT item_name,specification,quantity,unit,translations_json FROM administration_requests WHERE account_group_id=? AND id=?').bind(row.account_group_id,row.request_id).first<Request>();
   if(!record)throw new FeishuError('REQUEST_MISSING');
   // Missing credentials do not start the API deduplication clock. Once an attempt starts, its UUID never changes.
   await db.prepare(`UPDATE ${table} SET first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?`).bind(started,row.account_group_id,row.id,lease).run();
   const locale=normalizeSupplyLocale(destination.locale),summaryBudget=2000-supplyResponseNotice(locale,rejected,'',row.request_id,row.reason).length;
   const summary=await supplySummary(db,row.account_group_id,row.request_id,locale,summaryBudget);
   const result=await (options.send??sendFeishuText)({openId:destination.openId,uuid:row.id,text:kind==='fulfillment'?row.notice_text!:supplyResponseNotice(locale,rejected,summary??supplyItemDetail(supplyRequestItem(record),record.quantity,locale),row.request_id,row.reason)},sender,guard);
   await db.prepare(`UPDATE ${table} SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'`).bind(result.messageId,new Date().toISOString(),row.account_group_id,row.id,lease).run();sent++;
  }catch(error){
   const retryable=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError))&&row.attempts<7;
   await db.prepare(`UPDATE ${table} SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'`).bind(retryable?'pending':'failed',new Date(Date.now()+Math.min(60000*2**row.attempts,1800000)).toISOString(),error instanceof FeishuError?error.code:'RETURN_DELIVERY_ERROR',new Date().toISOString(),row.account_group_id,row.id,lease).run();
  }
 }
 return {sent};
}
