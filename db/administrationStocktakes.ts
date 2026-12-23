import {env} from 'cloudflare:workers';
import {MAX_STOCKTAKE_ITEMS,parseCreateStocktake,parseStocktakeCounts,parseSubmitStocktake,type StocktakeLine,type StocktakeView} from '../features/administration/stocktakeContracts';
import {supplyAccess,managementPredicate,readSupplySettings,supplyError,type AdministrationActor} from './administration';
import {unarchivedItemSql} from './administrationStock';
import {inboundDestination} from './administrationStockDeliveries';
import {feishuConfig} from '../lib/server/feishuClient';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import {warehouseSql,scopeWarehouse,supplySettingsGuard} from './administrationWarehouses';
import type {SupplyWarehouseId} from './administrationPreferences';
const uncanceled="NOT EXISTS(SELECT 1 FROM administration_stocktake_cancellations c WHERE c.account_group_id=administration_stocktakes.account_group_id AND c.stocktake_id=administration_stocktakes.id)";
type Header={id:string;status:StocktakeView['status'];note:string;actorName:string;createdAt:string;updatedAt:string;submittedAt:string;submittedBy:string};
type Item={id:string;name:string;specification:string;unit:string;stockQuantity:number|null;stockVersion:number};
type SubmitLine={itemId:string;itemName:string;specification:string;unit:string;countedQuantity:number|null;stockQuantity:number|null;stockVersion:number;externalStockQuantity:number|null;archived:number};
/** Stable per-sheet identity so a retried submit can never write a second movement. */
async function stocktakeMovementId(stocktakeId:string,itemId:string){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['stocktake',stocktakeId,itemId]))));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=[...bytes.slice(0,16)].map(value=>value.toString(16).padStart(2,'0')).join('');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
async function actorName(db:D1Database,userId:string){
 const row=await db.prepare("SELECT COALESCE(NULLIF(display_name,''),username) name FROM forge_users WHERE id=?").bind(userId).first<{name:string}>();
 return row?.name??'';
}
export async function readStocktake(db:D1Database,group:string,id:string,warehouseId:SupplyWarehouseId='cn'):Promise<StocktakeView|null>{
 const header=await db.prepare(`SELECT id,CASE WHEN ${uncanceled} THEN status ELSE 'canceled' END status,note,actor_name actorName,created_at createdAt,updated_at updatedAt,submitted_at submittedAt,submitted_by submittedBy FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND id=?`).bind(group,id).first<Header>();
 if(!header)return null;
 const submitted=header.status==='submitted';
 // Once submitted the movements are the authoritative differences; the live stock already equals the count.
 const applied=submitted?(await db.prepare("SELECT item_id itemId,delta FROM administration_stock_movements WHERE account_group_id=? AND json_extract(request_json,'$.stocktakeId')=?")
  .bind(group,id).all<{itemId:string;delta:number}>()).results:[];
 const deltas=new Map(applied.map(row=>[row.itemId,row.delta]));
 const rows=(await db.prepare(`SELECT l.item_id itemId,l.item_name itemName,l.specification,l.unit,l.book_quantity bookQuantity,l.book_version bookVersion,l.counted_quantity countedQuantity,l.note,
  i.stock_quantity currentQuantity,COALESCE(i.stock_version,0) currentVersion
  FROM administration_stocktake_lines l LEFT JOIN administration_items i ON i.account_group_id=l.account_group_id AND i.id=l.item_id
  WHERE l.account_group_id=? AND l.stocktake_id=? ORDER BY l.position`).bind(group,id).all<Omit<StocktakeLine,'difference'>>()).results;
 const lines:StocktakeLine[]=rows.map(line=>({...line,difference:header.status==='canceled'||line.countedQuantity===null?null:submitted?(deltas.get(line.itemId)??0):line.countedQuantity-(line.currentQuantity??0)}));
 const differences=lines.filter(line=>line.difference!==null&&line.difference!==0);
 return {...header,lines,recorded:lines.filter(line=>line.countedQuantity!==null).length,differences:differences.length,differenceQuantity:differences.reduce((sum,line)=>sum+(line.difference??0),0)};
}
/** The dialog always shows the newest sheet so a leftover open count cannot be missed. */
export async function stocktakeView(actor:AdministrationActor,db=env.DB){
 const {scope}=await supplyAccess(actor,db,true);
 const row=await db.prepare(`SELECT id FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} ORDER BY CASE WHEN status='counting' AND ${warehouseSql(scope)} AND ${uncanceled} THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 1`).bind(scope.accountGroupId).first<{id:string}>();
 const stocktake=row?await readStocktake(db,scope.accountGroupId,row.id,scopeWarehouse(scope)):null;
 await supplyAccess(actor,db,true);
 return {stocktake};
}
/** Snapshots every unarchived item; exactly one counting sheet may exist at a time. */
export async function createStocktake(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseCreateStocktake(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const request=JSON.stringify({action:'create_stocktake',...value});
 const replay=async()=>{
  const saved=await db.prepare(`SELECT request_json FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.id).first<{request_json:string}>();
  if(!saved)return null;if(saved.request_json!==request)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return {stocktake:await readStocktake(db,group,value.id,scopeWarehouse(scope)),replayed:true};
 };
 const prior=await replay();if(prior)return prior;
 if(await db.prepare(`SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND status='counting' AND ${warehouseSql(scope)} AND ${uncanceled} LIMIT 1`).bind(group).first())throw supplyError('SUPPLY_STOCKTAKE_OPEN','已有一张进行中的盘点单，请先提交后再新建。',409);
 const items=(await db.prepare(`SELECT id,name,specification,unit,stock_quantity stockQuantity,stock_version stockVersion FROM administration_items
  WHERE account_group_id=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql} ORDER BY category,name,id LIMIT ${MAX_STOCKTAKE_ITEMS+1}`).bind(group).all<Item>()).results;
 if(!items.length)throw new TypeError('当前没有可盘点的物品，请先维护物品清单。');
 if(items.length>MAX_STOCKTAKE_ITEMS)throw new TypeError(`一次盘点最多 ${MAX_STOCKTAKE_ITEMS} 种物品，请先整理物品清单。`);
 const now=new Date().toISOString(),display=await actorName(db,scope.actorUserId)||scope.actorUsername;
 const statements:D1PreparedStatement[]=[db.prepare(`INSERT INTO administration_stocktakes(account_group_id,id,warehouse_id,status,note,actor_id,actor_name,request_json,version,created_at,updated_at) VALUES(?,?,'${scopeWarehouse(scope)}','counting',?,?,?,?,1,?,?)`)
  .bind(group,value.id,value.note,scope.actorUserId,display,request,now,now)];
 for(const [position,item] of items.entries())statements.push(db.prepare(`INSERT INTO administration_stocktake_lines(account_group_id,stocktake_id,item_id,position,item_name,specification,unit,book_quantity,book_version,counted_quantity,note) VALUES(?,?,?,?,?,?,?,?,?,NULL,'')`)
  .bind(group,value.id,item.id,position,item.name,item.specification,item.unit,item.stockQuantity,item.stockVersion));
 const checks=[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND id=?)',group,value.id),
  tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND status='counting' AND ${warehouseSql(scope)} AND ${uncanceled})`,group),
  tenantTransactionCheck(db,`(SELECT count(*) FROM administration_items WHERE account_group_id=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql})=?`,group,items.length),
 ];
 try{await runTenantTransaction(db,scope,statements,{requiredChanges:statements.map((_,index)=>index),checks});}
 catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return {stocktake:await readStocktake(db,group,value.id,scopeWarehouse(scope)),replayed:false};
}
/** Recording counts is a value replacement, so repeating the same request changes nothing. */
export async function recordStocktakeCounts(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseStocktakeCounts(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const sheet=await db.prepare(`SELECT CASE WHEN ${uncanceled} THEN status ELSE 'canceled' END status,version FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.stocktakeId).first<{status:string;version:number}>();
 if(!sheet)throw expectedHttpError('resource_not_found');
 if(sheet.status!=='counting')throw supplyError('SUPPLY_STOCKTAKE_SUBMITTED','盘点单已提交，实盘数不能再修改。',409);
 const statements=value.counts.map(count=>db.prepare('UPDATE administration_stocktake_lines SET counted_quantity=?,note=? WHERE account_group_id=? AND stocktake_id=? AND item_id=?')
  .bind(count.countedQuantity,count.note,group,value.stocktakeId,count.itemId));
 statements.push(db.prepare("UPDATE administration_stocktakes SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND status='counting'").bind(new Date().toISOString(),group,value.stocktakeId));
 try{
  await runTenantTransaction(db,scope,statements,{requiredChanges:statements.map((_,index)=>index),checks:[
   tenantTransactionCheck(db,guard.sql,...guard.bindings),
   tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND id=? AND status='counting' AND version=? AND ${warehouseSql(scope)} AND ${uncanceled})`,group,value.stocktakeId,sheet.version),
  ]});
 }catch(error){
  const after=await db.prepare(`SELECT CASE WHEN ${uncanceled} THEN status ELSE 'canceled' END status,version FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.stocktakeId).first<{status:string;version:number}>();
  if(after?.status==='submitted')throw supplyError('SUPPLY_STOCKTAKE_SUBMITTED','盘点单已提交，实盘数不能再修改。',409);
  throw error;
 }
 return {stocktake:await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope))};
}
/**
 * Writes one movement per counted difference and moves the item to the counted quantity.
 * Decreases and first-time counts are `adjustment` (the 0122 contract requires delta<=0);
 * increases are `inbound` exactly like an administrator stock edit, so the ledger also syncs.
 */
export async function submitStocktake(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseSubmitStocktake(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const request=JSON.stringify({action:'submit_stocktake',...value});
 const replay=async()=>{
  const current=await db.prepare(`SELECT status,submit_request_json FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.stocktakeId).first<{status:string;submit_request_json:string}>();
  if(!current||current.status!=='submitted')return null;
  if(current.submit_request_json!==request)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return {stocktake:await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope)),replayed:true};
 };
 const sheet=await db.prepare(`SELECT CASE WHEN ${uncanceled} THEN status ELSE 'canceled' END status,version FROM administration_stocktakes WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.stocktakeId).first<{status:string;version:number}>();
 if(!sheet)throw expectedHttpError('resource_not_found');
 const prior=await replay();if(prior)return prior;
 const lines=(await db.prepare(`SELECT l.item_id itemId,l.item_name itemName,l.specification,l.unit,l.counted_quantity countedQuantity,
  i.external_stock_quantity externalStockQuantity,i.stock_quantity stockQuantity,COALESCE(i.stock_version,0) stockVersion,
  EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive') archived
  FROM administration_stocktake_lines l LEFT JOIN administration_items i ON i.account_group_id=l.account_group_id AND i.id=l.item_id
  WHERE l.account_group_id=? AND l.stocktake_id=? ORDER BY l.position`).bind(group,value.stocktakeId).all<SubmitLine>()).results;
 if(!lines.length)throw expectedHttpError('state_conflict');
 if(sheet.status!=='counting')throw expectedHttpError('state_conflict');
 const counted=lines.filter(line=>line.countedQuantity!==null);
 if(!counted.length)throw new TypeError('请先录入至少一项实盘数再提交盘点。');
 if(scopeWarehouse(scope)==='th'&&counted.some(line=>line.externalStockQuantity!==null&&line.externalStockQuantity<0))throw new TypeError('泰国原表库存为负数，请先在原表核对并修正，再刷新库存。');
 if(counted.some(line=>line.archived||line.stockVersion<1))throw supplyError('SUPPLY_STOCKTAKE_ITEM_CHANGED','盘点期间有物品被删除，请放弃本次盘点后重新创建。',409);
 const now=new Date().toISOString(),display=await actorName(db,scope.actorUserId)||scope.actorUsername;
 const settings=await readSupplySettings(db,group,scopeWarehouse(scope)),inbound=inboundDestination(feishuConfig(),settings),settingsGuard=settings?supplySettingsGuard(settings):null;
 const statements:D1PreparedStatement[]=[db.prepare("UPDATE administration_stocktakes SET status='submitted',submit_id=?,submit_request_json=?,submitted_at=?,submitted_by=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND status='counting'")
  .bind(value.id,request,now,scope.actorUsername,now,group,value.stocktakeId)];
 const requiredChanges=[0],checks:D1PreparedStatement[]=[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  ...(settingsGuard?[tenantTransactionCheck(db,settingsGuard.sql,...settingsGuard.bindings)]:[]),
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND id=? AND status='counting' AND version=? AND ${warehouseSql(scope)} AND ${uncanceled})`,group,value.stocktakeId,sheet.version),
 ];
 for(const line of counted){
  const before=line.stockQuantity,after=line.countedQuantity as number;
  checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql})`,group,line.itemId,line.stockVersion));
  if(before!==null&&before===after)continue;
  const delta=after-(before??0),movementId=await stocktakeMovementId(value.stocktakeId,line.itemId),inboundLine=delta>0;
  checks.push(tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_stock_movements WHERE account_group_id=? AND id=?)',group,movementId));
  statements.push(db.prepare('UPDATE administration_items SET stock_quantity=?,stock_version=stock_version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=? AND stock_version=?')
   .bind(after,now,scope.actorUsername,group,line.itemId,line.stockVersion));
  requiredChanges.push(statements.length-1);
  statements.push(db.prepare(`INSERT INTO administration_stock_movements(account_group_id,id,item_id,warehouse_id,kind,delta,stock_before,stock_after,item_name,specification,unit,occurred_at,operator_id,operator_name,operator_username,note,request_json,status,available_at,error_code,destination_json,created_at,updated_at)
   VALUES(?,?,?,'${scopeWarehouse(scope)}',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
   .bind(group,movementId,line.itemId,inboundLine?'inbound':'adjustment',delta,before,after,line.itemName,line.specification,line.unit,now,scope.actorUserId,display,scope.actorUsername,
    `库存盘点调整；盘点单：${value.stocktakeId}`,JSON.stringify({action:'stocktake_adjust',stocktakeId:value.stocktakeId,itemId:line.itemId,counted:after,book:before}),
    inboundLine?(inbound?'pending':'failed'):'none',now,inboundLine&&!inbound?'INBOUND_NOT_CONFIGURED':'',JSON.stringify(inboundLine?inbound??{}:scopeWarehouse(scope)==='th'&&delta<0?settings??{}:{}),now,now));
 }
 try{await runTenantTransaction(db,scope,statements,{requiredChanges,checks});}
 catch(error){
  const completed=await replay();if(completed)return completed;
  if(error instanceof Error&&/malformed JSON|SUPPLY_STOCKTAKE_IMMUTABLE|SUPPLY_STOCKTAKE_SUBMITTED|ENTERPRISE_DELETION/u.test(error.message))throw expectedHttpError('state_conflict');
  throw error;
 }
 return {stocktake:await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope)),replayed:false};
}

/** A cancellation is an immutable receipt; counts remain available for historical inspection. */
export async function cancelStocktake(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseSubmitStocktake(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const replay=async()=>{
  const saved=await db.prepare('SELECT id,stocktake_id,actor_id FROM administration_stocktake_cancellations WHERE account_group_id=? AND (id=? OR stocktake_id=?)').bind(group,value.id,value.stocktakeId).first<{id:string;stocktake_id:string;actor_id:string}>();
  if(!saved)return null;
  if(saved.id!==value.id||saved.stocktake_id!==value.stocktakeId||saved.actor_id!==scope.actorUserId)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return {stocktake:await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope)),replayed:true};
 };
 if(!await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope)))throw expectedHttpError('resource_not_found');
 const prior=await replay();if(prior)return prior;
 try{await runTenantTransaction(db,scope,[db.prepare('INSERT INTO administration_stocktake_cancellations(account_group_id,id,stocktake_id,actor_id,created_at) VALUES(?,?,?,?,?)').bind(group,value.id,value.stocktakeId,scope.actorUserId,new Date().toISOString())],{requiredChanges:[0],checks:[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_stocktakes WHERE account_group_id=? AND id=? AND status='counting' AND ${warehouseSql(scope)} AND ${uncanceled})`,group,value.stocktakeId),
 ]});}catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return {stocktake:await readStocktake(db,group,value.stocktakeId,scopeWarehouse(scope)),replayed:false};
}
