import {env} from 'cloudflare:workers';
import {parseCleanupExecution,parseCleanupPreparation,type SupplyCleanupKind,type SupplyCleanupReceipt} from '../features/administration/cleanupContracts';
import {supplyAccess,managementPredicate,type AdministrationActor} from './administration';
import {supplyAuditRowsForWarehouse,supplyTrashPredicate} from './administrationAuditSource';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';

import {scopeWarehouse,warehouseSql} from './administrationWarehouses';
import type {SupplyWarehouseId} from './administrationPreferences';
type Cleanup={id:string;kind:SupplyCleanupKind;actor_id:string;boundaries_json:string;preview_count:number;affected_count:number;created_at:string;completed_at:string};
const receipt=(row:Cleanup):SupplyCleanupReceipt=>({id:row.id,kind:row.kind,count:row.preview_count,affected:row.affected_count,completed:!!row.completed_at});
const read=(db:D1Database,group:string,id:string,warehouseId:SupplyWarehouseId)=>db.prepare(`SELECT * FROM administration_cleanup_operations WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND id=?`).bind(group,id).first<Cleanup>();

/** Captures insertion boundaries and the unfiltered count atomically; the client cannot choose a scope. */
export async function prepareSupplyCleanup(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyCleanupReceipt>{
 const value=parseCleanupPreparation(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const replay=async()=>{
  const saved=await read(db,group,value.id,scopeWarehouse(scope));if(!saved)return null;
  if(saved.kind!==value.kind||saved.actor_id!==scope.actorUserId)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return receipt(saved);
 };
 const prior=await replay();if(prior)return prior;
 const statement=db.prepare(`INSERT INTO administration_cleanup_operations(account_group_id,id,warehouse_id,kind,actor_id,boundaries_json,preview_count,created_at)
 VALUES(?,?,'${scopeWarehouse(scope)}',?,?,json_object(
 'stock',(SELECT COALESCE(max(rowid),0) FROM administration_stock_movements WHERE account_group_id=?),
 'safety',(SELECT COALESCE(max(rowid),0) FROM administration_safety_changes WHERE account_group_id=?),
 'visibility',(SELECT COALESCE(max(rowid),0) FROM administration_request_visibility WHERE account_group_id=?),
 'rejection',(SELECT COALESCE(max(rowid),0) FROM administration_rejections WHERE account_group_id=?)),
 CASE WHEN ?='trash' THEN (SELECT count(*) FROM administration_request_visibility v WHERE v.account_group_id=? AND EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=v.account_group_id AND r.id=v.request_id AND ${warehouseSql(scope,'r')}) AND ${supplyTrashPredicate})
 ELSE (SELECT count(*) FROM (${supplyAuditRowsForWarehouse(scopeWarehouse(scope))})) END,?)`)
 .bind(group,value.id,value.kind,scope.actorUserId,group,group,group,group,value.kind,group,group,group,group,group,new Date().toISOString());
 try{await runTenantTransaction(db,scope,[statement],{requiredChanges:[0],checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});}
 catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return receipt((await read(db,group,value.id,scopeWarehouse(scope)))!);
}

/** Completes the captured operation once. New events and restored/retrashed requests stay visible. */
export async function executeSupplyCleanup(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyCleanupReceipt>{
 const {id}=parseCleanupExecution(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const operation=await read(db,group,id,scopeWarehouse(scope));
 if(!operation||operation.actor_id!==scope.actorUserId)throw expectedHttpError('state_conflict');
 const replay=async()=>{
  const saved=await read(db,group,id,scopeWarehouse(scope));if(!saved?.completed_at)return null;
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return receipt(saved);
 };
 const prior=await replay();if(prior)return prior;
 const boundaries=JSON.parse(operation.boundaries_json) as Record<string,number>,now=new Date().toISOString();
 const countSql=operation.kind==='trash'
  ?`SELECT count(*) FROM administration_request_visibility v WHERE v.account_group_id=? AND EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=v.account_group_id AND r.id=v.request_id AND ${warehouseSql(scope,'r')}) AND v.rowid<=? AND ${supplyTrashPredicate}`
  :`SELECT count(*) FROM (${supplyAuditRowsForWarehouse(scopeWarehouse(scope))}) WHERE sequence<=json_extract(?,'$.'||type)`;
 const countArgs=operation.kind==='trash'?[group,boundaries.visibility]:[group,group,group,group,operation.boundaries_json];
 const statements=[db.prepare(`UPDATE administration_cleanup_operations SET affected_count=(${countSql}),completed_at=? WHERE account_group_id=? AND id=? AND completed_at=''`)
  .bind(...countArgs,now,group,id)];
 if(operation.kind==='trash')statements.push(db.prepare(`INSERT INTO administration_request_visibility(account_group_id,id,request_id,version,deleted,action,actor_id,request_json,deleted_at,deleted_by,created_at)
  SELECT v.account_group_id,?||':'||v.request_id,v.request_id,v.version+1,1,'trash_record',?,
  json_object('action','purge_record','id',?||':'||v.request_id,'requestId',v.request_id,'version',v.version),?,?,?
  FROM administration_request_visibility v WHERE v.account_group_id=? AND EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=v.account_group_id AND r.id=v.request_id AND ${warehouseSql(scope,'r')}) AND v.rowid<=? AND ${supplyTrashPredicate}`)
  .bind(id,scope.actorUserId,id,now,scope.actorUsername,now,group,boundaries.visibility));
 try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks:[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM administration_cleanup_operations WHERE account_group_id=? AND id=? AND actor_id=? AND completed_at='')",group,id,scope.actorUserId),
 ]});}catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return receipt((await read(db,group,id,scopeWarehouse(scope)))!);
}
