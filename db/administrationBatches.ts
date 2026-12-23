import {env} from 'cloudflare:workers';
import {parseBatchClaim,type SupplyBatchResult} from '../features/administration/batchContracts';
import type {SupplyItem,SupplyRecord} from '../features/administration/contracts';
import {supplyAccess,readSupplySettings,recipientAvailable,supplyError,RECORD_COLUMNS,type AdministrationActor,type SupplySettings} from './administration';
import {unarchivedItemSql} from './administrationStock';
import {assertMonthlyLimit,monthlyLimitChecks} from './administrationLimits';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {scopeWarehouse,warehouseSql,supplySettingsGuard,translatedSupplyRow} from './administrationWarehouses';
import {supplyNotificationDestination,type SupplyWarehouseId} from './administrationPreferences';
import {supplyClaimHandlerKind,type SupplyHandlerKind} from '../features/administration/routingContracts';
type Principal={group:string;id:string;username:string;name:string;employeeId?:string;warehouseId?:SupplyWarehouseId;directory?:import('./administrationSupplyIdentity').SupplyDirectoryStamp};
type Transact=(statements:D1PreparedStatement[],checks:D1PreparedStatement[])=>Promise<void>;
async function childId(id:string,position:number,itemId:string){
 if(position===0)return id;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([id,position,itemId]))));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=[...bytes.slice(0,16)].map(v=>v.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export async function claimSupplyBatch(actor:AdministrationActor,input:unknown,config:FeishuConfig|null,db=env.DB){
 const {scope}=await supplyAccess(actor,db),user=await db.prepare("SELECT COALESCE(NULLIF(display_name,''),username) name FROM forge_users WHERE id=?").bind(scope.actorUserId).first<{name:string}>();
 return claimSupplyBatchWithPrincipal({group:scope.accountGroupId,id:scope.actorUserId,username:scope.actorUsername,name:user?.name||scope.actorUsername,warehouseId:scope.warehouseId},input,config,db,async(statements,checks)=>{await runTenantTransaction(db,scope,statements,{checks});});
}
/** Trusted internal callers must recheck their principal in transact, including replays. */
export async function claimSupplyBatchWithPrincipal(principal:Principal,input:unknown,config:FeishuConfig|null,db:D1Database,transact:Transact):Promise<SupplyBatchResult>{
 const value=parseBatchClaim(input),canonical=JSON.stringify(value),group=principal.group,warehouseId=scopeWarehouse(principal);
 const result=async():Promise<SupplyBatchResult>=>{
  const rows=(await db.prepare(`SELECT ${RECORD_COLUMNS} FROM administration_request_batch_lines l JOIN administration_requests r ON r.account_group_id=l.account_group_id AND r.id=l.request_id WHERE l.account_group_id=? AND l.batch_id=? ORDER BY l.position`).bind(group,value.id).all<SupplyRecord>()).results;
  const remaining=(await db.prepare('SELECT r.item_id itemId,i.stock_quantity quantity FROM administration_request_batch_lines l JOIN administration_requests r ON r.account_group_id=l.account_group_id AND r.id=l.request_id JOIN administration_items i ON i.account_group_id=r.account_group_id AND i.id=r.item_id WHERE l.account_group_id=? AND l.batch_id=? ORDER BY l.position').bind(group,value.id).all<{itemId:string;quantity:number|null}>()).results;
  return {record:{...rows[0],applicationId:value.id,items:rows},remainingQuantities:remaining};
 };
 const replay=async()=>{
  const saved=await db.prepare('SELECT warehouse_id,requester_id,request_json FROM administration_request_batches WHERE account_group_id=? AND id=?').bind(group,value.id).first<{warehouse_id:string;requester_id:string;request_json:string}>();
  if(!saved)return null;if(saved.warehouse_id!==warehouseId||saved.requester_id!==principal.id||saved.request_json!==canonical)throw expectedHttpError('state_conflict');
  if(await db.prepare(`SELECT 1 FROM administration_request_batch_lines l JOIN administration_requests r ON r.account_group_id=l.account_group_id AND r.id=l.request_id
   WHERE l.account_group_id=? AND l.batch_id=? AND r.requester_directory_id<>'' AND (r.requester_directory_id<>? OR r.requester_union_id<>?) LIMIT 1`)
   .bind(group,value.id,principal.directory?.personId??'',principal.directory?.unionId??'').first())throw expectedHttpError('state_conflict');
  const legacy=principal.directory&&await db.prepare(`SELECT 1 FROM administration_request_batch_lines l JOIN administration_requests r
   ON r.account_group_id=l.account_group_id AND r.id=l.request_id WHERE l.account_group_id=? AND l.batch_id=? AND r.requester_directory_id='' LIMIT 1`).bind(group,value.id).first();
  const anchor=`EXISTS(SELECT 1 FROM administration_supply_identities WHERE account_group_id=? AND requester_id=? AND person_id=? AND union_id=? AND legacy_verified=1)`;
  const args=[group,principal.id,principal.directory?.personId??'',principal.directory?.unionId??''];
  if(legacy&&!await db.prepare(`SELECT 1 WHERE ${anchor}`).bind(...args).first())throw expectedHttpError('state_conflict');
  await transact([],legacy?[tenantTransactionCheck(db,anchor,...args)]:[]);return result();
 };
 const prior=await replay();if(prior)return prior;
 const settings=await readSupplySettings(db,group,warehouseId);
 if(!settings||!settings.base_app_token||!settings.base_table_id)throw supplyError('SUPPLIES_NOT_CONFIGURED','行政通知或飞书台账尚未就绪，请联系管理员。');
 const items:SupplyItem[]=[];
 for(const line of value.items){
  const item=await db.prepare(`SELECT id,item_type AS itemType,source_record_id,translations_json,name,specification,unit,version,enabled,stock_quantity stockQuantity FROM administration_items WHERE account_group_id=? AND id=? AND ${warehouseSql(principal)} AND ${unarchivedItemSql}`).bind(group,line.itemId).first<SupplyItem&{source_record_id:string}>();
  if(settings.ledgerKind==='linked'&&item&&!item.source_record_id)throw supplyError('WAREHOUSE_ITEM_SYNC_PENDING','泰国物品尚未完成台账同步，请稍后重试。');
  if(!item?.enabled||item.version!==line.itemVersion||item.stockQuantity===null||item.stockQuantity<line.quantity){
   const completed=await replay();if(completed)return completed;
   throw supplyError(item?.enabled&&item.version===line.itemVersion?'INSUFFICIENT_STOCK':'ITEM_CHANGED','物品状态或剩余量已变化，请刷新清单后重试。');
  }items.push(translatedSupplyRow(item));
 }
 const ids=await Promise.all(value.items.map((line,i)=>childId(value.id,i,line.itemId))),now=new Date().toISOString();
 const routes=new Map<SupplyHandlerKind,{settings:SupplySettings;anchor:string;destination:string}>();
 for(const [i,item] of items.entries()){const kind=supplyClaimHandlerKind(item.itemType,warehouseId);if(routes.has(kind))continue;const s=await readSupplySettings(db,group,warehouseId,kind);
  if(!s||!await recipientAvailable(db,s,config))throw supplyError('SUPPLIES_NOT_CONFIGURED','该类物资的处理人尚未就绪，请联系管理员。');
  routes.set(kind,{settings:s,anchor:ids[i],destination:JSON.stringify(await supplyNotificationDestination(db,s))});
 }
 const limitPrincipal={group,id:principal.id,name:principal.name,employeeId:principal.employeeId,warehouseId,directory:principal.directory},totalQuantity=value.items.reduce((sum,line)=>sum+line.quantity,0);
 await assertMonthlyLimit(db,limitPrincipal,totalQuantity);
 const checks=[tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_request_batches WHERE account_group_id=? AND id=?)',group,value.id)];
 for(const {settings} of routes.values()){const guard=supplySettingsGuard(settings);checks.push(tenantTransactionCheck(db,guard.sql,...guard.bindings));
 if(settings.recipient_user_id)checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor' JOIN feishu_bindings b ON b.account_group_id=m.account_group_id AND b.user_id=u.id AND b.enabled=1 AND b.open_id=? AND b.app_id=? AND b.tenant_key=? WHERE u.id=? AND u.status='active' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at=''))`,group,settings.recipient_open_id,settings.app_id,settings.tenant_key,settings.recipient_user_id));
 else checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND name=? AND status='active' AND employment_status='active' AND deleted_at='')",group,settings.recipient_employee_id,settings.recipient_name));
 }
 checks.push(...await monthlyLimitChecks(db,limitPrincipal,totalQuantity));
 const statements:D1PreparedStatement[]=[];
 for(const [i,item] of items.entries()){
  const kind=supplyClaimHandlerKind(item.itemType,warehouseId),route=routes.get(kind)!;
  checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND enabled=1 AND version=? AND ${warehouseSql(principal)} AND ${unarchivedItemSql})`,group,item.id,item.version),tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=?)',group,ids[i]));
  statements.push(db.prepare(`INSERT INTO administration_requests(account_group_id,id,warehouse_id,requester_id,requester_username,requester_name,item_id,item_version,item_name,specification,unit,translations_json,quantity,note,handler_kind,processing_anchor_id,created_at,requester_directory_id,requester_union_id,requester_department_id,requester_department_name) VALUES(?,?,'${warehouseId}',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(group,ids[i],principal.id,principal.username,principal.name,item.id,item.version,item.name,item.specification,item.unit,JSON.stringify(item.translations??{}),value.items[i].quantity,value.note,kind,route.anchor,now,principal.directory?.personId??'',principal.directory?.unionId??'',principal.directory?.departmentId??'',principal.directory?.departmentName??''));
 }
 statements.push(db.prepare(`INSERT INTO administration_request_batches(account_group_id,id,warehouse_id,requester_id,request_json,created_at) VALUES(?,?,'${warehouseId}',?,?,?)`).bind(group,value.id,principal.id,canonical,now));
 for(const [i,id] of ids.entries()){
  statements.push(db.prepare('INSERT INTO administration_request_batch_lines(account_group_id,batch_id,request_id,position) VALUES(?,?,?,?)').bind(group,value.id,id,i));
  const route=routes.get(supplyClaimHandlerKind(items[i].itemType,warehouseId))!;
  for(const channel of id===route.anchor?['notification','ledger']:['ledger'])statements.push(db.prepare('INSERT INTO administration_deliveries(account_group_id,id,request_id,channel,available_at,destination_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(group,crypto.randomUUID(),id,channel,now,route.destination,now,now));
 }
 try{await transact(statements,checks);}catch(error){const completed=await replay();if(completed)return completed;if(error instanceof Error&&/SUPPLY_STOCK_UNAVAILABLE/.test(error.message))throw supplyError('INSUFFICIENT_STOCK','剩余量不足，请刷新清单后重新领用。');await assertMonthlyLimit(db,limitPrincipal,totalQuantity);throw error;}
 return result();
}
