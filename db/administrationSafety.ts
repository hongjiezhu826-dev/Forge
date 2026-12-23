import {env} from 'cloudflare:workers';
import {parseSafetyStock} from '../features/administration/stockContracts';
import {supplyAccess,managementPredicate,readSupplySettings,type AdministrationActor} from './administration';
import {readManagedSupplyItem,unarchivedItemSql} from './administrationStock';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import {scopeWarehouse,warehouseSql,supplySettingsGuard} from './administrationWarehouses';
import type {TenantScope} from './accountGroupTypes';

/** Only append these columns to a manager-authorized item query. */
export const SAFETY_ITEM_COLUMNS=`COALESCE((SELECT p.safety_stock FROM administration_safety_policies p WHERE p.account_group_id=administration_items.account_group_id AND p.item_id=administration_items.id),0) AS safetyStock,
 COALESCE((SELECT p.version FROM administration_safety_policies p WHERE p.account_group_id=administration_items.account_group_id AND p.item_id=administration_items.id),0) AS safetyVersion,
 COALESCE((SELECT p.low_state FROM administration_safety_policies p WHERE p.account_group_id=administration_items.account_group_id AND p.item_id=administration_items.id),0) AS lowStock`;

/** Bind the settings revision read while authorizing a management mutation. */
export async function supplySettingsCheck(db:D1Database,scope:TenantScope){
 const settings=await readSupplySettings(db,scope.accountGroupId,scopeWarehouse(scope));
 const guard=settings?supplySettingsGuard(settings):null;
 return guard?tenantTransactionCheck(db,guard.sql,...guard.bindings)
 :tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_settings WHERE account_group_id=?)',scope.accountGroupId);
}

export async function setSupplySafetyStock(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseSafetyStock(input),{scope}=await supplyAccess(actor,db,true),guard=managementPredicate(scope);
 const request=JSON.stringify({action:'set_safety_stock',...value});
 const replay=async()=>{
  const previous=await db.prepare('SELECT item_id,actor_id,request_json FROM administration_safety_changes WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,value.id).first<{item_id:string;actor_id:string;request_json:string}>();
  if(!previous)return null;
  if(previous.actor_id!==scope.actorUserId||previous.request_json!==request)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  const item=await readManagedSupplyItem(db,scope.accountGroupId,previous.item_id,scopeWarehouse(scope));if(!item)throw expectedHttpError('state_conflict');return item;
 };
 const saved=await replay();if(saved)return saved;
 const settingsCheck=await supplySettingsCheck(db,scope),now=new Date().toISOString();
 const write=db.prepare(`INSERT INTO administration_safety_policies(account_group_id,item_id,safety_stock,version,created_at,updated_at) VALUES(?,?,?,1,?,?)
 ON CONFLICT(account_group_id,item_id) DO UPDATE SET safety_stock=excluded.safety_stock,version=version+1,updated_at=excluded.updated_at WHERE version=?`)
 .bind(scope.accountGroupId,value.itemId,value.safetyStock,now,now,value.safetyVersion);
 const receipt=db.prepare('INSERT INTO administration_safety_changes(account_group_id,id,item_id,actor_id,request_json,result_version,created_at) VALUES(?,?,?,?,?,?,?)')
 .bind(scope.accountGroupId,value.id,value.itemId,scope.actorUserId,request,value.safetyVersion+1,now);
 try{await runTenantTransaction(db,scope,[write,receipt],{requiredChanges:[0,1],checks:[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),settingsCheck,
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND version=? AND stock_version=? AND ${warehouseSql(scope)} AND ${unarchivedItemSql})`,scope.accountGroupId,value.itemId,value.itemVersion,value.stockVersion),
  tenantTransactionCheck(db,'COALESCE((SELECT version FROM administration_safety_policies WHERE account_group_id=? AND item_id=?),0)=?',scope.accountGroupId,value.itemId,value.safetyVersion),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_safety_changes WHERE account_group_id=? AND id=?) AND NOT EXISTS(SELECT 1 FROM administration_stock_movements WHERE account_group_id=? AND id=?)',scope.accountGroupId,value.id,scope.accountGroupId,value.id),
 ]});}catch(error){const completed=await replay();if(completed)return completed;throw error;}
 return (await readManagedSupplyItem(db,scope.accountGroupId,value.itemId,scopeWarehouse(scope)))!;
}
