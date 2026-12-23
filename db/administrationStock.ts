import {env} from 'cloudflare:workers';
import {parseItem,type SupplyItem} from '../features/administration/contracts';
import {arrivalTime,mutationUuid,parseReceiptDetails,parseStockIn,parseStockReference,MAX_STOCK,type StockHistory,type StockHistoryEntry} from '../features/administration/stockContracts';
import {supplyAccess,managementPredicate,type AdministrationActor,readSupplySettings,supplyError} from './administration';
import {supplyProcessingPredicate} from './administrationRouting';
import {isItStockItemType,itStockItemTypes} from '../features/administration/routingContracts';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import type {TenantScope} from './accountGroupTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {inboundDestination} from './administrationStockDeliveries';
import {feishuConfig} from '../lib/server/feishuClient';
import {SAFETY_ITEM_COLUMNS,supplySettingsCheck} from './administrationSafety';
import {scopeWarehouse,warehouseSql,translatedSupplyRow} from './administrationWarehouses';
import type {SupplyWarehouseId} from './administrationPreferences';
export const STOCK_ITEM_COLUMNS='item_type AS itemType,warehouse_id AS warehouseId,translations_json,id,name,specification,category,unit,enabled,version,stock_quantity AS stockQuantity,stock_version AS stockVersion,external_stock_quantity AS externalStockQuantity';
type ItemRow=Omit<SupplyItem,'enabled'>&{enabled:number};
export const unarchivedItemSql="NOT EXISTS(SELECT 1 FROM administration_stock_movements a WHERE a.account_group_id=administration_items.account_group_id AND a.item_id=administration_items.id AND a.kind='archive')";
export async function readManagedSupplyItem(db:D1Database,group:string,id:string,warehouseId:SupplyWarehouseId='cn'){const r=await db.prepare(`SELECT ${STOCK_ITEM_COLUMNS},${SAFETY_ITEM_COLUMNS} FROM administration_items WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND id=?`).bind(group,id).first<ItemRow>();return r?{...translatedSupplyRow(r),enabled:!!r.enabled,lowStock:!!r.lowStock}:null;}
const readItem=readManagedSupplyItem;
async function replay(db:D1Database,scope:TenantScope,id:string,request:string,guard=managementPredicate(scope)){
 const r=await db.prepare('SELECT warehouse_id,item_id,operator_id,request_json FROM administration_stock_movements WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,id).first<{warehouse_id:string;item_id:string;operator_id:string;request_json:string}>();
 if(!r)return null;if(r.warehouse_id!==scopeWarehouse(scope)||r.operator_id!==scope.actorUserId||r.request_json!==request)throw expectedHttpError('state_conflict');
 await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
 const item=await readItem(db,scope.accountGroupId,r.item_id,scopeWarehouse(scope));if(!item)throw expectedHttpError('state_conflict');return item;
}
async function changedItem(db:D1Database,scope:TenantScope,id:string,request:string,guard=managementPredicate(scope)):Promise<SupplyItem>{
 const completed=await replay(db,scope,id,request,guard);if(completed)return completed;throw expectedHttpError('state_conflict');
}
type Event={id:string;kind:'inbound'|'adjustment'|'archive'|'metadata';before:number|null;after:number|null;delta:number;occurredAt:string;note:string;request:string;item:SupplyItem};
async function eventStatement(db:D1Database,scope:TenantScope,event:Event,now:string){
 const user=await db.prepare('SELECT COALESCE(NULLIF(display_name,\'\'),username) name FROM forge_users WHERE id=?').bind(scope.actorUserId).first<{name:string}>();
 const settings=await readSupplySettings(db,scope.accountGroupId,scopeWarehouse(scope));
 const destination=event.kind==='inbound'?inboundDestination(feishuConfig(),settings):scopeWarehouse(scope)==='th'&&event.kind==='adjustment'&&event.delta<0?settings:null;
 return db.prepare(`INSERT INTO administration_stock_movements(account_group_id,id,item_id,warehouse_id,kind,delta,stock_before,stock_after,item_name,specification,unit,occurred_at,operator_id,operator_name,operator_username,note,request_json,status,available_at,error_code,destination_json,created_at,updated_at) VALUES(?,?,?,'${scopeWarehouse(scope)}',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
 .bind(scope.accountGroupId,event.id,event.item.id,event.kind,event.delta,event.before,event.after,event.item.name,event.item.specification,event.item.unit,event.occurredAt,scope.actorUserId,user?.name||scope.actorUsername,scope.actorUsername,event.note,event.request,event.kind==='inbound'?(destination?'pending':'failed'):'none',now,event.kind==='inbound'&&!destination?'INBOUND_NOT_CONFIGURED':'',JSON.stringify(destination??{}),now,now);
}
async function commit(db:D1Database,scope:TenantScope,event:Event,write:D1PreparedStatement,checks:D1PreparedStatement[],now:string,extra:D1PreparedStatement[]=[],guard=managementPredicate(scope)){
 const receipt=await eventStatement(db,scope,event,now),settingsCheck=await supplySettingsCheck(db,scope);
 try{await runTenantTransaction(db,scope,[write,...extra,receipt],{requiredChanges:[0,...extra.map((_,index)=>index+1),extra.length+1],checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings),settingsCheck,tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_stock_movements WHERE account_group_id=? AND id=?) AND NOT EXISTS(SELECT 1 FROM administration_safety_changes WHERE account_group_id=? AND id=?)',scope.accountGroupId,event.id,scope.accountGroupId,event.id),...checks]});}
 catch(error){const existing=await replay(db,scope,event.id,event.request,guard);if(existing)return {item:existing,replayed:true};throw error;}
 return {item:(await readItem(db,scope.accountGroupId,event.item.id,scopeWarehouse(scope)))!,replayed:false};
}
function itemChecks(db:D1Database,scope:TenantScope,item:SupplyItem){return [tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND version=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql})`,scope.accountGroupId,item.id,item.version,item.stockVersion)];}
/** Internal import callers may provide transaction checks and a distinct receipt action. Never accept these options from a request body. */
export type SupplyCreationOptions={receiptAction:'import_item';newItemChecks:(db:D1Database,scope:TenantScope,item:SupplyItem)=>D1PreparedStatement[]};
export async function saveSupplyItem(actor:AdministrationActor,input:unknown,db=env.DB,options?:SupplyCreationOptions):Promise<SupplyItem>{
 return (await saveSupplyItemWithResult(actor,input,db,options)).item;
}
export async function saveSupplyItemWithResult(actor:AdministrationActor,input:unknown,db=env.DB,options?:SupplyCreationOptions):Promise<{item:SupplyItem;replayed:boolean}>{
 const {scope}=await supplyAccess(actor,db,true);
 return saveItemInScope(db,scope,input,managementPredicate(scope),options);
}
type ItCreation={receiptAction:'receive_it_stock';note:string;newItemChecks:SupplyCreationOptions['newItemChecks']};
async function saveItemInScope(db:D1Database,scope:TenantScope,input:unknown,guard:ReturnType<typeof managementPredicate>,options?:SupplyCreationOptions|ItCreation):Promise<{item:SupplyItem;replayed:boolean}>{
 const value=parseItem(input),raw=input as Record<string,unknown>,id=mutationUuid(raw.mutationId),occurredAt=arrivalTime(raw.occurredAt);
 if(options&&value.id)throw new TypeError('导入仅支持创建新物品。');
 const note=options?.receiptAction==='receive_it_stock'?options.note:undefined;
 const request=JSON.stringify({action:options?.receiptAction??'save_item',...value,occurredAt,note});const prior=await replay(db,scope,id,request,guard);if(prior)return {item:prior,replayed:true};
 const before=value.id?await readItem(db,scope.accountGroupId,value.id,scopeWarehouse(scope)):null;
 if(value.id&&(!before||before.version!==value.version||before.stockVersion!==value.stockVersion))return {item:await changedItem(db,scope,id,request,guard),replayed:true};
 if(before&&scopeWarehouse(scope)==='th'&&before.externalStockQuantity!==undefined&&before.externalStockQuantity!==null&&before.externalStockQuantity<0&&before.stockQuantity!==value.stockQuantity)throw new TypeError('泰国原表库存为负数，请先在原表核对并修正，再刷新库存。');
 if(before&&before.stockQuantity!==null&&value.stockQuantity===null)throw new TypeError('已维护的库存不能清空，请刷新清单后重试。');
 const item:SupplyItem={...value,itemType:value.itemType??before?.itemType??'office',warehouseId:scopeWarehouse(scope),translations:value.translations??before?.translations,id:value.id??id,version:before?before.version+1:1,stockVersion:before?before.stockVersion+1:1};
 const delta=(value.stockQuantity??0)-(before?.stockQuantity??0),kind=delta>0?'inbound':delta<0||(before?.stockQuantity===null&&value.stockQuantity!==null)?'adjustment':'metadata';
 const now=new Date().toISOString();
 const write=before?db.prepare(`UPDATE administration_items SET name=?,specification=?,category=?,unit=?,item_type=?,translations_json=?,enabled=?,stock_quantity=?,stock_version=stock_version+1,version=version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=? AND version=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql}`)
 .bind(value.name,value.specification,value.category,value.unit,item.itemType,JSON.stringify(item.translations??{}),Number(value.enabled),value.stockQuantity,now,scope.actorUsername,scope.accountGroupId,item.id,before.version,before.stockVersion)
 :db.prepare(`INSERT INTO administration_items(account_group_id,id,warehouse_id,name,specification,category,unit,item_type,translations_json,enabled,stock_quantity,created_at,updated_at,updated_by) VALUES(?,?,'${scopeWarehouse(scope)}',?,?,?,?,?,?,?,?,?,?,?)`)
 .bind(scope.accountGroupId,item.id,item.name,item.specification,item.category,item.unit,item.itemType,JSON.stringify(item.translations??{}),Number(item.enabled),item.stockQuantity,now,now,scope.actorUsername);
 const checks=before?itemChecks(db,scope,before):[tenantTransactionCheck(db,`(SELECT count(*) FROM administration_items WHERE account_group_id=? AND ${warehouseSql(scope)})<500`,scope.accountGroupId)];
 const policy=!before&&value.safetyStock!==undefined?[db.prepare('INSERT INTO administration_safety_policies(account_group_id,item_id,safety_stock,version,created_at,updated_at) VALUES(?,?,?,1,?,?)').bind(scope.accountGroupId,item.id,value.safetyStock,now,now)]:[];
 if(options)checks.push(...options.newItemChecks(db,scope,item));
 return commit(db,scope,{id,kind,before:before?before.stockQuantity:kind==='metadata'?0:null,after:item.stockQuantity,delta,occurredAt,note:note??'',request,item},write,checks,now,policy,guard);
}
export async function stockInSupply(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyItem>{
 const {scope}=await supplyAccess(actor,db,true);
 return addStockInScope(db,scope,parseStockIn(input),managementPredicate(scope));
}
async function addStockInScope(db:D1Database,scope:TenantScope,value:ReturnType<typeof parseStockIn>,guard:ReturnType<typeof managementPredicate>):Promise<SupplyItem>{
 const request=JSON.stringify({action:'stock_in',...value});
 const prior=await replay(db,scope,value.id,request,guard);if(prior)return prior;
 const item=await readItem(db,scope.accountGroupId,value.itemId,scopeWarehouse(scope));
 if(!item||item.version!==value.itemVersion||item.stockVersion!==value.stockVersion)return changedItem(db,scope,value.id,request,guard);
 if(scopeWarehouse(scope)==='th'&&item.externalStockQuantity!==undefined&&item.externalStockQuantity!==null&&item.externalStockQuantity<0)throw new TypeError('泰国原表库存为负数，请先在原表核对并修正，再刷新库存。');
 const after=(item.stockQuantity??0)+value.quantity;if(after>MAX_STOCK)throw new TypeError('入库后库存不能超过 99999999。');
 const now=new Date().toISOString(),write=db.prepare(`UPDATE administration_items SET stock_quantity=?,stock_version=stock_version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=? AND version=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql}`).bind(after,now,scope.actorUsername,scope.accountGroupId,item.id,item.version,item.stockVersion);
 return (await commit(db,scope,{id:value.id,kind:'inbound',before:item.stockQuantity,after,delta:value.quantity,occurredAt:value.occurredAt,note:value.note,request,item},write,itemChecks(db,scope,item),now,[],guard)).item;
}
export async function receiveItStock(actor:AdministrationActor,input:unknown,db=env.DB){
 const {scope}=await supplyAccess(actor,db);
 if(scope.warehouseId!=='cn')throw expectedHttpError('access_denied');
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('请求格式无效。');
 const row=input as Record<string,unknown>,handler=supplyProcessingPredicate(scope,'it');
 if(!await db.prepare(`SELECT 1 WHERE ${handler.sql}`).bind(...handler.bindings).first())throw expectedHttpError('access_denied');
 let item:SupplyItem;
 if(row.mode==='existing'){
  const receipt=parseStockIn(row);
  const guard={
   sql:`(${handler.sql}) AND EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND warehouse_id='cn' AND id=? AND enabled=1 AND item_type IN (${itStockItemTypes.map(()=>'?').join(',')}) AND ${unarchivedItemSql})`,
   bindings:[...handler.bindings,scope.accountGroupId,receipt.itemId,...itStockItemTypes],
  };
  if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw expectedHttpError('access_denied');
  item=await addStockInScope(db,scope,receipt,guard);
 }else if(row.mode==='new'&&isItStockItemType(row.itemType)){
  const {quantity,occurredAt,note}=parseReceiptDetails(row);
  const category=row.itemType==='laptop'||row.itemType==='desktop'?'电脑设备':'电脑配件';
  const details={name:row.name,specification:row.specification,unit:row.unit,category,itemType:row.itemType,enabled:true,stockQuantity:quantity};
  const parsed=parseItem(details),id=mutationUuid(row.id);
  const duplicateSql=`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND warehouse_id='cn' AND name=? COLLATE NOCASE AND specification=? COLLATE NOCASE AND unit=? COLLATE NOCASE AND id<>? AND ${unarchivedItemSql})`;
  const identity=[scope.accountGroupId,parsed.name,parsed.specification,parsed.unit,id];
  if(await db.prepare(`SELECT 1 WHERE ${duplicateSql}`).bind(...identity).first())
   throw supplyError('SUPPLY_ITEM_DUPLICATE','同名、同规格和单位的物品已存在。请选已有物品，或联系行政核对物品类型和状态。');
  ({item}=await saveItemInScope(db,scope,{...parsed,mutationId:id,occurredAt},handler,{
   receiptAction:'receive_it_stock',note,newItemChecks:()=>[tenantTransactionCheck(db,`NOT ${duplicateSql}`,...identity)],
  }));
 }else throw new TypeError('请选择有效的 IT 物品和入库方式。');
 return {id:item.id,stockQuantity:item.stockQuantity};
}
export async function archiveSupplyItem(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyItem>{
 const value=parseStockReference(input),{scope}=await supplyAccess(actor,db,true),request=JSON.stringify({action:'archive_item',...value});
 const prior=await replay(db,scope,value.id,request);if(prior)return prior;
 const item=await readItem(db,scope.accountGroupId,value.itemId,scopeWarehouse(scope));
 if(!item||item.version!==value.itemVersion||item.stockVersion!==value.stockVersion)return changedItem(db,scope,value.id,request);
 const now=new Date().toISOString(),write=db.prepare(`UPDATE administration_items SET enabled=0,version=version+1,stock_version=stock_version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=? AND version=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql}`).bind(now,scope.actorUsername,scope.accountGroupId,item.id,item.version,item.stockVersion);
 return (await commit(db,scope,{id:value.id,kind:'archive',before:item.stockQuantity,after:item.stockQuantity,delta:0,occurredAt:now,note:'',request,item},write,itemChecks(db,scope,item),now)).item;
}
export async function supplyItemHistory(actor:AdministrationActor,itemId:string,page=1,db=env.DB):Promise<StockHistory>{
 const {scope}=await supplyAccess(actor,db,true);
 if(typeof itemId!=='string'||!itemId||itemId.length>80||!Number.isSafeInteger(page)||page<1||page>100000)throw new TypeError('明细查询参数无效。');
 const item=await readItem(db,scope.accountGroupId,itemId,scopeWarehouse(scope));if(!item)throw expectedHttpError('resource_not_found');
 const union=`SELECT id,kind,delta quantity,unit,occurred_at occurredAt,operator_name operatorName,operator_username operatorUsername,'' claimantName,note,status syncStatus FROM administration_stock_movements WHERE account_group_id=? AND item_id=? AND kind<>'metadata'
 UNION ALL SELECT id,'outbound' kind,quantity,unit,created_at occurredAt,requester_name operatorName,requester_username operatorUsername,requester_name claimantName,note,'none' syncStatus FROM administration_requests WHERE account_group_id=? AND item_id=?`;
 const args=[scope.accountGroupId,itemId,scope.accountGroupId,itemId];
 const [entries,count]=await Promise.all([db.prepare(`SELECT * FROM (${union}) ORDER BY occurredAt DESC,id DESC,kind DESC LIMIT 25 OFFSET ?`).bind(...args,(page-1)*25).all<StockHistoryEntry>(),db.prepare(`SELECT count(*) total FROM (${union})`).bind(...args).first<{total:number}>()]);
 await supplyAccess(actor,db,true);return {item,entries:entries.results,total:count?.total??0,page,pageSize:25};
}
