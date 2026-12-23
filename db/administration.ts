import { env } from 'cloudflare:workers';
import { requireTenantScope, revalidateTenantScope, type AccountGroupContext } from '../app/auth/accountGroupContext';
import type { TenantScope } from './accountGroupTypes';
import { runTenantTransaction, tenantTransactionCheck, tenantRequireChanges } from './tenantTransactions';
import { DomainError, expectedHttpError } from '../lib/server/httpErrors';
import { parseClaim, type SupplyItem, type SupplyRecord, type SupplySnapshot } from '../features/administration/contracts';
import {supplyCardContext,fulfillmentNoticeStatements} from './administrationAcknowledgments';
import {parseFulfillment} from '../features/administration/recordContracts';
import {feishuConfig,type FeishuConfig} from '../lib/server/feishuClient';
import {stockWindow} from '../features/administration/stockContracts';
import {unarchivedItemSql} from './administrationStock';
import {inboundDestination} from './administrationStockDeliveries';
import {SAFETY_ITEM_COLUMNS} from './administrationSafety';
import {assertMonthlyLimit,monthlyLimitChecks} from './administrationLimits';
import {warehouseSettings,warehouseSql,scopeWarehouse,readWarehouse,translatedSupplyRow,supplySettingsGuard,type WarehouseSettings} from './administrationWarehouses';
import {readSupplyPreference,parseSupplyWarehouse,supplyNotificationDestination,type SupplyWarehouseId} from './administrationPreferences';
import {effectiveQuantitySql,returnLedgerStatusSql} from './administrationQuantities';
import {processingAnchorSql,supplyProcessingPredicate,supplyRequestProcessingGuard} from './administrationRouting';
import {supplyClaimHandlerKind,type SupplyHandlerKind} from '../features/administration/routingContracts';
export {saveSupplyItem} from './administrationStock';
export type AdministrationActor={accountGroup?:AccountGroupContext;warehouseId?:SupplyWarehouseId|null};
export type SupplySettings={account_group_id:string;recipient_name:string;recipient_open_id:string;recipient_user_id:string;recipient_employee_id:string;app_id:string;tenant_key:string;base_app_token:string;base_table_id:string;base_url:string;version:number}&WarehouseSettings;
type ItemRow=Omit<SupplyItem,'enabled'>&{enabled:number};
const anchor=processingAnchorSql();
export const visibleRecordSql="COALESCE((SELECT v.deleted FROM administration_request_visibility v WHERE v.account_group_id=r.account_group_id AND v.request_id=r.id ORDER BY v.version DESC LIMIT 1),0)=0";
export const RECORD_COLUMNS=`r.id,r.handler_kind AS handlerKind,${anchor} AS processingAnchorId,r.warehouse_id AS warehouseId,r.item_id AS itemId,COALESCE((SELECT l.batch_id FROM administration_request_batch_lines l WHERE l.account_group_id=r.account_group_id AND l.request_id=r.id),'') AS applicationId,
 COALESCE((SELECT max(v.version) FROM administration_request_visibility v WHERE v.account_group_id=r.account_group_id AND v.request_id=r.id),0) AS visibilityVersion,
 r.requester_name AS requesterName,r.requester_username AS requesterUsername,r.created_at AS createdAt,
 r.translations_json,r.item_name AS itemName,r.specification,r.quantity,r.unit,r.note,CASE WHEN EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) THEN 'rejected' ELSE r.status END AS status,r.fulfilled_at AS fulfilledAt,
 CASE WHEN r.status='fulfilled' AND instr(r.fulfilled_by,'部分发放')>0 THEN r.fulfilled_by ELSE '' END AS fulfillmentNote,
 CASE WHEN r.status='fulfilled' THEN COALESCE((SELECT json_extract(m.request_json,'$.issued') FROM administration_stock_movements m WHERE m.account_group_id=r.account_group_id AND m.item_id=r.item_id AND json_extract(m.request_json,'$.requestId')=r.id AND json_extract(m.request_json,'$.action')='fulfill_partial_issue' LIMIT 1),r.quantity) ELSE NULL END AS issuedQuantity,
 ${returnLedgerStatusSql} AS returnLedgerStatus,
 (SELECT j.reason FROM administration_rejection_lines x JOIN administration_rejections j ON j.account_group_id=x.account_group_id AND j.id=x.rejection_id WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) AS rejectionReason,
 (SELECT j.confirmed_at FROM administration_rejection_lines x JOIN administration_rejections j ON j.account_group_id=x.account_group_id AND j.id=x.rejection_id WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) AS rejectedAt,
 COALESCE((SELECT status FROM administration_deliveries d WHERE d.account_group_id=r.account_group_id AND d.request_id=${anchor} AND d.channel='notification'),'pending') AS notificationStatus,
 COALESCE((SELECT status FROM administration_deliveries d WHERE d.account_group_id=r.account_group_id AND d.request_id=r.id AND d.channel='ledger'),'pending') AS ledgerStatus,
 COALESCE((SELECT confirmed_at FROM administration_acknowledgments a WHERE a.account_group_id=r.account_group_id AND a.request_id=${anchor}),'') AS receivedAt,
 COALESCE((SELECT status FROM administration_acknowledgments a WHERE a.account_group_id=r.account_group_id AND a.request_id=${anchor}),'') AS returnStatus`;
export function supplyError(code:string,message:string,status=409){return new DomainError({code,status,publicMessage:message,reasonCode:code.toLowerCase()});}
export async function readSupplySettings(db:D1Database,group:string,warehouseId:SupplyWarehouseId='cn',handlerKind:SupplyHandlerKind='office'){
 const settings=await db.prepare('SELECT * FROM administration_settings WHERE account_group_id=?').bind(group).first<SupplySettings>();
 if(!settings)return null;
 const base=await warehouseSettings(db,settings,warehouseId),handler=await db.prepare('SELECT * FROM administration_handler_settings WHERE account_group_id=? AND warehouse_id=? AND handler_kind=?').bind(group,warehouseId,handlerKind).first<Pick<SupplySettings,'recipient_name'|'recipient_open_id'|'recipient_user_id'|'recipient_employee_id'|'app_id'|'tenant_key'|'version'>>();
 if(!handler)return handlerKind==='office'?{...base,handlerKind,handlerVersion:0}:null;
 return {...base,recipient_name:handler.recipient_name,recipient_open_id:handler.recipient_open_id,recipient_user_id:handler.recipient_user_id,recipient_employee_id:handler.recipient_employee_id,app_id:handler.app_id,tenant_key:handler.tenant_key,handlerKind,handlerVersion:handler.version};
}
export function administrationOwner(scope:TenantScope){return scope.effectiveRole==='owner'||scope.effectiveRole==='site_admin';}
export function managementPredicate(scope:TenantScope){return {sql:`(?=1 OR EXISTS(SELECT 1 FROM administration_settings s JOIN feishu_bindings b ON b.account_group_id=s.account_group_id AND b.open_id=s.recipient_open_id AND b.app_id=s.app_id AND b.tenant_key=s.tenant_key AND b.enabled=1 WHERE s.account_group_id=? AND b.user_id=?))`,bindings:[Number(administrationOwner(scope)),scope.accountGroupId,scope.actorUserId]};}
export async function supplyAccess(actor:AdministrationActor,db:D1Database,manage=false){
 const verified=await revalidateTenantScope(db,requireTenantScope(actor)),warehouseId=actor.warehouseId===undefined?'cn':parseSupplyWarehouse(actor.warehouseId);
 const scope={...verified,warehouseId};
 if(scope.effectiveRole==='visitor'||scope.effectiveRole==='recruitment_specialist')throw expectedHttpError('access_denied');
 if(warehouseId==='th'&&!await readWarehouse(db,scope.accountGroupId,warehouseId))throw expectedHttpError('resource_not_found');
 const guard=managementPredicate(scope),allowed=!!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first();
 if(manage&&!allowed)throw expectedHttpError('access_denied');return {scope,canManage:allowed,warehouseId};
}
export async function supplyProcessingAccess(actor:AdministrationActor,db:D1Database){
 const access=await supplyAccess(actor,db),guards=(['office','it'] as const).map(kind=>supplyProcessingPredicate(access.scope,kind));
 const allowed=await db.prepare(`SELECT 1 WHERE ${guards.map(g=>'('+g.sql+')').join(' OR ')}`).bind(...guards.flatMap(g=>g.bindings)).first();
 if(!allowed)throw expectedHttpError('access_denied');return access;
}
export function supplyRecipientIdentityGuard(s:SupplySettings){
 if(s.recipient_user_id)return {sql:`EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
 JOIN feishu_bindings b ON b.account_group_id=m.account_group_id AND b.user_id=u.id AND b.enabled=1 AND b.open_id=? AND b.app_id=? AND b.tenant_key=?
 WHERE u.id=? AND u.status='active' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at=''))`,bindings:[s.account_group_id,s.recipient_open_id,s.app_id,s.tenant_key,s.recipient_user_id]};
 return {sql:"EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND name=? AND status='active' AND employment_status='active' AND deleted_at='')",bindings:[s.account_group_id,s.recipient_employee_id,s.recipient_name]};
}
export async function recipientAvailable(db:D1Database,s:SupplySettings,config:FeishuConfig|null){
 if(!config||s.account_group_id!==config.groupId||s.app_id!==config.appId||s.tenant_key!==config.tenantKey||!/^ou_[A-Za-z0-9_-]+$/.test(s.recipient_open_id))return false;
 const guard=supplyRecipientIdentityGuard(s);return !!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first();
}
export async function administrationSnapshot(actor:AdministrationActor,page=1,config:FeishuConfig|null=null,db=env.DB):Promise<SupplySnapshot>{
 if(actor.warehouseId===null){
  const {scope,canManage}=await supplyAccess({...actor,warehouseId:'cn'},db),preference=await readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);
  return {...preference,warehouseId:null,requiresWarehouseSelection:true,items:[],requests:[],total:0,page:1,pageSize:25,canManage,canConfigure:administrationOwner(scope),canClaim:false,recipientName:'',notificationReady:false,ledgerReady:false,baseUrl:'',settingsVersion:0,recipientUserId:'',recipients:[]};
 }
 const {scope,canManage}=await supplyAccess(actor,db);page=Number.isSafeInteger(page)&&page>0?Math.min(page,100000):1;
 const access=supplyProcessingPredicate(scope,'r.handler_kind');
 const office=supplyProcessingPredicate(scope,'office'),it=supplyProcessingPredicate(scope,'it');
 const permissions=await db.prepare(`SELECT (${office.sql}) AS office,(${it.sql}) AS it`).bind(...office.bindings,...it.bindings).first<{office:number;it:number}>();
 const canProcess=!!(permissions?.office||permissions?.it),canReceiveItStock=scope.warehouseId==='cn'&&!!permissions?.it;
 const s=await readSupplySettings(db,scope.accountGroupId,scope.warehouseId),window=stockWindow(),preference=await readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);
 const [items,records,count,recipients,statistics]=await Promise.all([
  db.prepare(`SELECT id,item_type AS itemType,warehouse_id AS warehouseId,translations_json,external_stock_quantity AS externalStockQuantity,name,specification,category,unit,enabled,version,stock_quantity AS stockQuantity,stock_version AS stockVersion${canManage?','+SAFETY_ITEM_COLUMNS:''} FROM administration_items WHERE account_group_id=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql}${canManage?'':' AND enabled=1'} ORDER BY category,name,id`).bind(scope.accountGroupId).all<ItemRow>(),
  canProcess?db.prepare(`SELECT ${RECORD_COLUMNS} FROM administration_requests r WHERE r.account_group_id=? AND ${warehouseSql(scope,'r')} AND ${visibleRecordSql} AND ${access.sql} ORDER BY r.created_at DESC,r.id DESC LIMIT 25 OFFSET ?`).bind(scope.accountGroupId,...access.bindings,(page-1)*25).all<SupplyRecord>():Promise.resolve({results:[]}),
  canProcess?db.prepare(`SELECT count(*) AS total FROM administration_requests r WHERE r.account_group_id=? AND ${warehouseSql(scope,'r')} AND ${visibleRecordSql} AND ${access.sql}`).bind(scope.accountGroupId,...access.bindings).first<{total:number}>():Promise.resolve({total:0}),
  administrationOwner(scope)&&config&&config.groupId===scope.accountGroupId?db.prepare(`SELECT u.id AS userId,COALESCE(NULLIF(b.display_name,''),NULLIF(u.display_name,''),u.username) AS name FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
  JOIN feishu_bindings b ON b.user_id=u.id AND b.account_group_id=m.account_group_id AND b.enabled=1 AND b.app_id=? AND b.tenant_key=? WHERE u.status='active' AND b.open_id GLOB 'ou_*' AND length(b.open_id) BETWEEN 4 AND 128 AND b.open_id NOT GLOB '*[^A-Za-z0-9_-]*' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at='') ORDER BY name`).bind(scope.accountGroupId,config.appId,config.tenantKey).all<{userId:string;name:string}>():Promise.resolve({results:[]}),
  canManage?db.prepare(`SELECT itemId,sum(claimed) recentClaimQuantity,sum(inbound) recentInboundQuantity FROM (
   SELECT item_id itemId,sum(${effectiveQuantitySql}) claimed,0 inbound FROM administration_requests r WHERE account_group_id=? AND ${warehouseSql(scope,'r')} AND created_at>=? AND created_at<=? AND NOT EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) GROUP BY item_id
   UNION ALL SELECT item_id itemId,0 claimed,sum(delta) inbound FROM administration_stock_movements WHERE account_group_id=? AND ${warehouseSql(scope)} AND kind='inbound' AND COALESCE(json_extract(request_json,'$.action'),'') NOT IN ('fulfill_partial_return','reject_return') AND occurred_at>=? AND occurred_at<=? GROUP BY item_id
  ) GROUP BY itemId`).bind(scope.accountGroupId,window.start,window.end,scope.accountGroupId,window.start,window.end).all<{itemId:string;recentClaimQuantity:number;recentInboundQuantity:number}>():Promise.resolve({results:[]}),
 ]);
 const itSettings=scope.warehouseId==='cn'?await readSupplySettings(db,scope.accountGroupId,scope.warehouseId,'it'):null;
 const itReady=!!itSettings&&await recipientAvailable(db,itSettings,config);
 const notificationReady=!!s&&await recipientAvailable(db,s,config),ledgerReady=!!s?.base_app_token&&!!s.base_table_id&&!!config&&s.account_group_id===config.groupId;
 const handlers=([{kind:'office',settings:s,ready:notificationReady},{kind:'it',settings:itSettings,ready:itReady}] as const).map(({kind,settings,ready})=>({kind,recipientName:settings?.recipient_name??'',recipientUserId:settings?.recipient_user_id??'',settingsVersion:settings?.handlerVersion??0,notificationReady:ready}));
 const totals=new Map(statistics.results.map(row=>[row.itemId,row]));
 return {...preference,warehouseId:scope.warehouseId,requiresWarehouseSelection:false,handlers,items:items.results.map(r=>({...translatedSupplyRow(r),claimAvailable:ledgerReady&&(supplyClaimHandlerKind(r.itemType,scope.warehouseId)==='it'?itReady:notificationReady),recipientName:supplyClaimHandlerKind(r.itemType,scope.warehouseId)==='it'?itSettings?.recipient_name??'':s?.recipient_name??'',enabled:!!r.enabled,...(canManage?{lowStock:!!r.lowStock,recentClaimQuantity:totals.get(r.id)?.recentClaimQuantity??0,recentInboundQuantity:totals.get(r.id)?.recentInboundQuantity??0}:{})})),requests:records.results.map(r=>translatedSupplyRow(r)),total:count?.total??0,page,pageSize:25,canManage,canProcess,canConfigure:administrationOwner(scope),canClaim:(notificationReady||itReady)&&ledgerReady,
 canReceiveItStock,recipientName:s?.recipient_name??'',notificationReady,ledgerReady,baseUrl:canManage?s?.base_url??'':'',settingsVersion:s?.version??0,recipientUserId:s?.recipient_user_id??'',recipients:recipients.results};
}
export async function claimSupply(actor:AdministrationActor,input:unknown,config:FeishuConfig|null,db=env.DB):Promise<SupplyRecord>{
 const value=parseClaim(input),{scope}=await supplyAccess(actor,db);
 const user=await db.prepare(`SELECT COALESCE(NULLIF(display_name,''),username) AS name FROM forge_users WHERE id=?`).bind(scope.actorUserId).first<{name:string}>();
 return claimSupplyWithPrincipal({group:scope.accountGroupId,id:scope.actorUserId,username:scope.actorUsername,name:user?.name||scope.actorUsername,warehouseId:scope.warehouseId},value,config,db,
  async(statements,checks)=>{await runTenantTransaction(db,scope,statements,{checks});});
}
/** Internal callers must validate their principal and repeat authorization in transact. */
export async function claimSupplyWithPrincipal(principal:{group:string;id:string;username:string;name:string;employeeId?:string;warehouseId?:SupplyWarehouseId;directory?:import('./administrationSupplyIdentity').SupplyDirectoryStamp},input:unknown,config:FeishuConfig|null,db:D1Database,
 transact:(statements:D1PreparedStatement[],checks:D1PreparedStatement[])=>Promise<void>):Promise<SupplyRecord>{
 const value=parseClaim(input),group=principal.group,warehouseId=scopeWarehouse(principal);
 const read=()=>db.prepare(`SELECT ${RECORD_COLUMNS} FROM administration_requests r WHERE r.account_group_id=? AND ${warehouseSql(principal,'r')} AND r.id=? AND r.requester_id=?`).bind(group,value.id,principal.id).first<SupplyRecord>();
 const readExisting=async()=>{
  const existing=await db.prepare('SELECT warehouse_id,requester_id,requester_directory_id,requester_union_id,item_id,item_version,quantity,note FROM administration_requests WHERE account_group_id=? AND id=?').bind(group,value.id).first<{warehouse_id:string;requester_id:string;requester_directory_id:string;requester_union_id:string;item_id:string;item_version:number;quantity:number;note:string}>();
  if(!existing)return null;
  if(await db.prepare('SELECT 1 FROM administration_request_batch_lines WHERE account_group_id=? AND request_id=?').bind(group,value.id).first())throw expectedHttpError('state_conflict');
  if(existing.warehouse_id!==warehouseId||existing.requester_id!==principal.id||existing.item_id!==value.itemId||existing.item_version!==value.itemVersion||existing.quantity!==value.quantity||existing.note!==value.note)throw expectedHttpError('state_conflict');
  if(existing.requester_directory_id&&(existing.requester_directory_id!==principal.directory?.personId||existing.requester_union_id!==principal.directory?.unionId))throw expectedHttpError('state_conflict');
  const legacyGuard=principal.directory&&!existing.requester_directory_id?tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_supply_identities WHERE account_group_id=? AND requester_id=? AND person_id=? AND union_id=? AND legacy_verified=1)`,group,principal.id,principal.directory.personId,principal.directory.unionId):null;
  if(legacyGuard&&!await db.prepare('SELECT 1 FROM administration_supply_identities WHERE account_group_id=? AND requester_id=? AND person_id=? AND union_id=? AND legacy_verified=1').bind(group,principal.id,principal.directory!.personId,principal.directory!.unionId).first())throw expectedHttpError('state_conflict');
  await transact([],legacyGuard?[legacyGuard]:[]);
  return read();
 };
 const saved=await readExisting();if(saved)return saved;
 const item=await db.prepare(`SELECT id,item_type AS itemType,source_record_id,translations_json,name,specification,unit,enabled,version,stock_quantity AS stockQuantity,stock_version AS stockVersion FROM administration_items WHERE account_group_id=? AND ${warehouseSql(principal)} AND id=?`).bind(group,value.itemId).first<ItemRow&{source_record_id:string}>();
 const handlerKind=supplyClaimHandlerKind(item?.itemType,warehouseId),s=await readSupplySettings(db,group,warehouseId,handlerKind);
 if(!s||!await recipientAvailable(db,s,config)||!s.base_app_token||!s.base_table_id)throw supplyError('SUPPLIES_NOT_CONFIGURED','该类物资的处理人或飞书台账尚未就绪，请联系管理员。');
 if(s.ledgerKind==='linked'&&item&&!item.source_record_id)throw supplyError('WAREHOUSE_ITEM_SYNC_PENDING','泰国物品尚未完成台账同步，请稍后重试。');
 if(!item?.enabled||item.version!==value.itemVersion)throw supplyError('ITEM_CHANGED','该物品已更新或停用，请刷新清单后重新选择。');
 if(item.stockQuantity===null||item.stockQuantity<value.quantity){
  const completed=await readExisting();if(completed)return completed;
  if(item.stockQuantity===null)throw supplyError('STOCK_NOT_SET','剩余量尚未维护，请联系行政。');
  throw supplyError('INSUFFICIENT_STOCK','剩余量不足，请刷新清单后重新领用。');
 }
 const now=new Date().toISOString(),destination=JSON.stringify(await supplyNotificationDestination(db,s)),settingsGuard=supplySettingsGuard(s),recipientGuard=supplyRecipientIdentityGuard(s),limitPrincipal={group,id:principal.id,name:principal.name,employeeId:principal.employeeId,warehouseId,directory:principal.directory};
 await assertMonthlyLimit(db,limitPrincipal,value.quantity);
 const insert=db.prepare(`INSERT INTO administration_requests(account_group_id,id,warehouse_id,requester_id,requester_username,requester_name,item_id,item_version,item_name,specification,unit,translations_json,quantity,note,handler_kind,processing_anchor_id,created_at,requester_directory_id,requester_union_id,requester_department_id,requester_department_name) VALUES(?,?,'${warehouseId}',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,id) DO NOTHING`).bind(group,value.id,principal.id,principal.username,principal.name,item.id,item.version,item.name,item.specification,item.unit,JSON.stringify(translatedSupplyRow(item).translations),value.quantity,value.note,handlerKind,value.id,now,principal.directory?.personId??'',principal.directory?.unionId??'',principal.directory?.departmentId??'',principal.directory?.departmentName??'');
 try{await transact([insert,...(['notification','ledger'] as const).map(channel=>db.prepare(`INSERT INTO administration_deliveries(account_group_id,id,request_id,channel,available_at,destination_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,request_id,channel) DO NOTHING`).bind(group,crypto.randomUUID(),value.id,channel,now,destination,now,now))],[
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND ${warehouseSql(principal)} AND id=? AND enabled=1 AND version=?)`,group,item.id,item.version),
  tenantTransactionCheck(db,settingsGuard.sql,...settingsGuard.bindings),tenantTransactionCheck(db,recipientGuard.sql,...recipientGuard.bindings),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_request_batch_lines WHERE account_group_id=? AND request_id=?)',group,value.id),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=?)',group,value.id),
  ...await monthlyLimitChecks(db,limitPrincipal,value.quantity),
 ]);}catch(error){
  const completed=await readExisting().catch(()=>null);if(completed)return completed;
  if(error instanceof Error&&error.message.includes('SUPPLY_STOCK_UNAVAILABLE'))throw supplyError('INSUFFICIENT_STOCK','剩余量不足，请刷新清单后重新领用。');
  await assertMonthlyLimit(db,limitPrincipal,value.quantity);
  throw error;
 }return (await read())!;
}
type FulfillmentRow={id:string;item_id:string;item_name:string;specification:string;unit:string;quantity:number;status:string;fulfilled_by:string;stock:number|null;stock_version:number;rejected:number};
/** Partial fulfillment is one issue receipt plus one returned-stock inbound movement, both derived from the request id. */
async function fulfillmentMovementId(requestId:string,stage:'issue'|'return'){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['fulfill',requestId,stage]))));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=[...bytes.slice(0,16)].map(value=>value.toString(16).padStart(2,'0')).join('');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
function partialReceipt(record:FulfillmentRow,issued:number){
 // The deterministic movement id plus issued/requested quantity is the idempotency identity.
 return JSON.stringify({action:'fulfill_partial_issue',requestId:record.id,issued,requested:record.quantity});
}
async function readFulfillmentRow(db:D1Database,group:string,id:string,warehouseId:SupplyWarehouseId){
 return db.prepare(`SELECT r.id,r.item_id,r.item_name,r.specification,r.unit,r.quantity,r.status,r.fulfilled_by,i.stock_quantity stock,i.stock_version,
  EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) rejected
  FROM administration_requests r JOIN administration_items i ON i.account_group_id=r.account_group_id AND i.id=r.item_id
  WHERE r.account_group_id=? AND ${warehouseSql({warehouseId},'r')} AND r.id=? AND ${visibleRecordSql}`).bind(group,id).first<FulfillmentRow>();
}
type FulfillmentCommit=(statements:D1PreparedStatement[],options?:{requiredChanges?:readonly number[];checks?:readonly D1PreparedStatement[]})=>Promise<unknown>;
export async function fulfillSupply(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseFulfillment(input),{scope}=await supplyProcessingAccess(actor,db),guard=supplyRequestProcessingGuard(scope,value.id);
 if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw expectedHttpError('access_denied');
 const transact:FulfillmentCommit=(statements,options={})=>runTenantTransaction(db,scope,statements,{...options,checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings),...(options.checks??[])]});
 return fulfillAuthorizedSupply(scope,value,db,transact,feishuConfig());
}
/** Card authorization is tied to the actual recipient and notification, including administrators without website accounts. */
export async function fulfillSupplyForCard(db:D1Database,config:FeishuConfig,openId:string,card:Record<string,unknown>,lineId:string,quantity:number){
 const value=parseFulfillment({id:lineId,quantity}),context=await supplyCardContext(db,config,openId,card),group=config.groupId;
 const belongs=`EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=? AND r.id=? AND ${processingAnchorSql()}=?)`;
 const checks=[...context.checks,tenantTransactionCheck(db,belongs,group,lineId,card.requestId)];
 const transact:FulfillmentCommit=async(statements,options={})=>{
  const required=new Set(options.requiredChanges??[]),batch=[...checks,...(options.checks??[])];
  for(const [index,statement] of statements.entries()){batch.push(statement);if(required.has(index))batch.push(tenantRequireChanges(db));}
  try{return await db.batch(batch);}catch(error){if(error instanceof Error&&/malformed JSON/u.test(error.message))throw expectedHttpError('state_conflict');throw error;}
 };
 await transact([]);
 return fulfillAuthorizedSupply({accountGroupId:group,actorUserId:context.s.recipient_user_id||`feishu:${openId}`,actorUsername:context.s.recipient_name,warehouseId:context.s.warehouseId??'cn'},value,db,transact,config);
}
/** Fulfill all pending lines with one authorization and one atomic batch. */
export async function fulfillSupplyCardBatch(db:D1Database,config:FeishuConfig,openId:string,card:Record<string,unknown>){
 for(let attempt=0;attempt<2;attempt++){
  const context=await supplyCardContext(db,config,openId,card),group=config.groupId;
  await db.batch(context.checks);
  const rows=(await db.prepare(`SELECT r.id,r.quantity FROM administration_requests r WHERE r.account_group_id=? AND r.status='pending' AND ${visibleRecordSql} AND NOT EXISTS(SELECT 1 FROM administration_rejection_lines j WHERE j.account_group_id=r.account_group_id AND j.request_id=r.id) AND ${processingAnchorSql()}=? ORDER BY r.id LIMIT 21`).bind(group,card.requestId).all<{id:string;quantity:number}>()).results;
  if(rows.length>20)throw expectedHttpError('state_conflict');
  const checks:D1PreparedStatement[]=[...context.checks],writes:D1PreparedStatement[]=[];
  const stage:FulfillmentCommit=async(statements,options={})=>{checks.push(...(options.checks??[]));const required=new Set(options.requiredChanges??[]);for(const [index,statement] of statements.entries()){writes.push(statement);if(required.has(index))writes.push(tenantRequireChanges(db));}};
  for(const row of rows)await fulfillAuthorizedSupply({accountGroupId:group,actorUserId:context.s.recipient_user_id||`feishu:${openId}`,actorUsername:context.s.recipient_name,warehouseId:context.s.warehouseId??'cn'},{id:row.id,quantity:row.quantity},db,stage,config);
  try{await db.batch([...checks,...writes]);return {ok:true,replayed:rows.length===0};}
  catch(error){if(!(error instanceof Error&&/malformed JSON|UNIQUE constraint/u.test(error.message)))throw error;if(attempt===1)throw expectedHttpError('state_conflict');}
 }
 throw expectedHttpError('state_conflict');
}
async function fulfillAuthorizedSupply(scope:Pick<TenantScope,'accountGroupId'|'actorUserId'|'actorUsername'>&{warehouseId?:SupplyWarehouseId},value:ReturnType<typeof parseFulfillment>,db:D1Database,transact:FulfillmentCommit,config:FeishuConfig|null){
 const group=scope.accountGroupId,warehouseId=scopeWarehouse(scope);
 const record=await readFulfillmentRow(db,group,value.id,warehouseId);if(!record)throw expectedHttpError('state_conflict');
 if(record.rejected)throw supplyError('SUPPLY_ALREADY_REJECTED','该申请已拒绝，不能登记发放。');
 const requested=record.quantity,issued=value.quantity??requested,issueId=await fulfillmentMovementId(record.id,'issue'),returnId=await fulfillmentMovementId(record.id,'return');
 const movement=(id:string)=>db.prepare('SELECT request_json FROM administration_stock_movements WHERE account_group_id=? AND id=?').bind(group,id).first<{request_json:string}>();
 if(record.status==='fulfilled'){
  const existing=await movement(issueId);
  if(existing){
   if(existing.request_json!==partialReceipt(record,issued))throw expectedHttpError('state_conflict');
   await transact([],{checks:[]});
   return {ok:true,replayed:true};
  }
  if(issued===requested){
   await transact([],{checks:[]});
   return {ok:true,replayed:true};
  }
  throw expectedHttpError('state_conflict');
 }
 if(issued>requested)throw new TypeError('本次发放数量不能超过申请数量。');
 const visibleCheck=tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=? AND r.id=? AND r.status='pending' AND ${visibleRecordSql})`,group,record.id);
 const rejectedCheck=tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_rejection_lines WHERE account_group_id=? AND request_id=?)',group,record.id);
 const notices=await fulfillmentNoticeStatements(db,config,group,record.id,issued,scope.actorUsername);
 if(issued===requested){
  try{await transact([db.prepare("UPDATE administration_requests SET status='fulfilled',fulfilled_at=?,fulfilled_by=? WHERE account_group_id=? AND id=? AND status='pending'").bind(new Date().toISOString(),scope.actorUsername,group,record.id),...notices],{requiredChanges:[0,1],checks:[
   visibleCheck,rejectedCheck,
   tenantTransactionCheck(db,'COALESCE((SELECT quantity FROM administration_requests WHERE account_group_id=? AND id=?),0)=?',group,record.id,requested),
  ]});}catch(error){
   const current=await readFulfillmentRow(db,group,record.id,warehouseId),completed=current?.status==='fulfilled'?await movement(issueId):null;
   if(current?.status==='fulfilled'&&!completed){await transact([]);return {ok:true,replayed:true};}
   throw error;
  }
  return {ok:true};
 }
 const remainder=requested-issued,now=new Date().toISOString(),after=(record.stock??0)+remainder,summary=`已发放 ${issued}/${requested}`;
 const receipt=partialReceipt(record,issued),returnReceipt=JSON.stringify({action:'fulfill_partial_return',requestId:record.id,issued,requested});
 const user=await db.prepare("SELECT COALESCE(NULLIF(display_name,''),username) name FROM forge_users WHERE id=?").bind(scope.actorUserId).first<{name:string}>(),operatorName=user?.name||scope.actorUsername;
 const settings=await readSupplySettings(db,group,warehouseId),destination=inboundDestination(config,settings),settingsGuard=settings?supplySettingsGuard(settings):null;
 const statements=[
  db.prepare("UPDATE administration_requests SET status='fulfilled',fulfilled_at=?,fulfilled_by=? WHERE account_group_id=? AND id=? AND status='pending'").bind(now,`${scope.actorUsername}（部分发放 ${issued}/${requested}）`,group,record.id),
  db.prepare(`UPDATE administration_items SET stock_quantity=COALESCE(stock_quantity,0)+?,stock_version=stock_version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=? AND stock_version=?`).bind(remainder,now,scope.actorUsername,group,record.item_id,record.stock_version),
  db.prepare(`INSERT INTO administration_stock_movements(account_group_id,id,item_id,warehouse_id,kind,delta,stock_before,stock_after,item_name,specification,unit,occurred_at,operator_id,operator_name,operator_username,note,request_json,status,available_at,error_code,destination_json,created_at,updated_at)
   VALUES(?,?,?,'${warehouseId}','metadata',0,?,?,?,?,?,?,?,?,?,?,?,'none',?,'',?,?,?)`).bind(group,issueId,record.item_id,record.stock,record.stock,record.item_name,record.specification,record.unit,now,scope.actorUserId,operatorName,scope.actorUsername,`部分发放：${summary}；剩余 ${remainder} 退回库存`,receipt,now,'{}',now,now),
  db.prepare(`INSERT INTO administration_stock_movements(account_group_id,id,item_id,warehouse_id,kind,delta,stock_before,stock_after,item_name,specification,unit,occurred_at,operator_id,operator_name,operator_username,note,request_json,status,available_at,error_code,destination_json,created_at,updated_at)
   VALUES(?,?,?,'${warehouseId}','inbound',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(group,returnId,record.item_id,remainder,record.stock,after,record.item_name,record.specification,record.unit,now,scope.actorUserId,operatorName,scope.actorUsername,`部分发放剩余退回；申请单号：${record.id}；${summary}`,returnReceipt,destination?'pending':'failed',now,destination?'':'INBOUND_NOT_CONFIGURED',JSON.stringify(destination??{}),now,now),
 ];
 const checks=[
  visibleCheck,rejectedCheck,...(settingsGuard?[tenantTransactionCheck(db,settingsGuard.sql,...settingsGuard.bindings)]:[]),
  tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND stock_version=?)',group,record.item_id,record.stock_version),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_stock_movements WHERE account_group_id=? AND id=?) AND NOT EXISTS(SELECT 1 FROM administration_stock_movements WHERE account_group_id=? AND id=?)',group,issueId,group,returnId),
  tenantTransactionCheck(db,'COALESCE((SELECT quantity FROM administration_requests WHERE account_group_id=? AND id=?),0)=?',group,record.id,requested),
 ];
 statements.push(...notices);
 try{await transact(statements,{requiredChanges:[0,1,2,3,4],checks});}catch(error){
  const existing=await movement(issueId);
  if(existing){if(existing.request_json!==receipt)throw error;await transact([],{checks:[]});return {ok:true,replayed:true};}
  throw error;
 }
 return {ok:true};
}
export async function setSupplyRecipient(actor:AdministrationActor,input:unknown,config:FeishuConfig|null,db=env.DB){
 const {scope}=await supplyAccess(actor,db);if(!administrationOwner(scope))throw expectedHttpError('access_denied');
 if(!config||config.groupId!==scope.accountGroupId||!input||typeof input!=='object'||Array.isArray(input))throw expectedHttpError('invalid_request');
 const value=input as Record<string,unknown>,handlerKind=value.handlerKind;
 if(handlerKind!==undefined&&handlerKind!=='office'&&handlerKind!=='it'||handlerKind==='it'&&scope.warehouseId!=='cn')throw expectedHttpError('invalid_request');
 if(Object.keys(value).some(key=>key!=='userId'&&key!=='version'&&key!=='handlerKind')||typeof value.userId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(value.userId)||!Number.isSafeInteger(value.version)||Number(value.version)<(handlerKind?0:1)||Number(value.version)>=Number.MAX_SAFE_INTEGER)throw expectedHttpError('invalid_request');
 const targetSql=`FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id AND u.status='active'
 JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=b.account_group_id AND m.status='active' AND m.role<>'visitor'
 WHERE b.account_group_id=? AND b.user_id=? AND b.enabled=1 AND b.app_id=? AND b.tenant_key=?
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at='')`;
 const targetBindings=[scope.accountGroupId,value.userId,config.appId,config.tenantKey];
 const binding=await db.prepare(`SELECT b.id,b.open_id,b.updated_at,m.role,m.version,u.token_version,COALESCE(NULLIF(b.display_name,''),NULLIF(u.display_name,''),u.username) AS name ${targetSql}`)
 .bind(...targetBindings).first<{id:string;open_id:string;updated_at:string;role:string;version:number;token_version:number;name:string}>();
 if(!binding||!/^ou_[A-Za-z0-9_-]{1,125}$/.test(binding.open_id))throw supplyError('RECIPIENT_UNAVAILABLE','该同事的飞书绑定不可用，请刷新后重试。');
 const write=handlerKind?db.prepare(`INSERT INTO administration_handler_settings(account_group_id,warehouse_id,handler_kind,recipient_user_id,recipient_employee_id,recipient_open_id,recipient_name,app_id,tenant_key,version,updated_at,updated_by) VALUES(?,?,?,?,'',?,?,?,?,1,?,?) ON CONFLICT(account_group_id,warehouse_id,handler_kind) DO UPDATE SET recipient_user_id=excluded.recipient_user_id,recipient_employee_id='',recipient_open_id=excluded.recipient_open_id,recipient_name=excluded.recipient_name,app_id=excluded.app_id,tenant_key=excluded.tenant_key,version=administration_handler_settings.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE administration_handler_settings.version=?`).bind(scope.accountGroupId,scope.warehouseId,handlerKind,value.userId,binding.open_id,binding.name,config.appId,config.tenantKey,new Date().toISOString(),scope.actorUsername,value.version):db.prepare(`UPDATE administration_settings SET recipient_user_id=?,recipient_employee_id='',recipient_open_id=?,recipient_name=?,app_id=?,tenant_key=?,version=version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND version=?`)
 .bind(value.userId,binding.open_id,binding.name,config.appId,config.tenantKey,new Date().toISOString(),scope.actorUsername,scope.accountGroupId,value.version);
 const routingChecks=handlerKind?[tenantTransactionCheck(db,'COALESCE((SELECT version FROM administration_handler_settings WHERE account_group_id=? AND warehouse_id=? AND handler_kind=?),0)=?',scope.accountGroupId,scope.warehouseId,handlerKind,value.version)]:[];
 await runTenantTransaction(db,scope,[write],{
  requiredChanges:[0],checks:[...routingChecks,tenantTransactionCheck(db,`EXISTS(SELECT 1 ${targetSql} AND b.id=? AND b.open_id=? AND b.updated_at=? AND m.role=? AND m.version=? AND u.token_version=? AND COALESCE(NULLIF(b.display_name,''),NULLIF(u.display_name,''),u.username)=?)`,...targetBindings,binding.id,binding.open_id,binding.updated_at,binding.role,binding.version,binding.token_version,binding.name)],
 });return {ok:true};
}
