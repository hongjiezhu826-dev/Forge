import {env} from 'cloudflare:workers';
import {parseStatisticsReset,type SupplyStatisticsReset} from '../features/administration/insightContracts';
import {supplyAccess,managementPredicate,type AdministrationActor} from './administration';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';

import {warehouseSql,scopeWarehouse} from './administrationWarehouses';
import type {SupplyWarehouseId} from './administrationPreferences';
type ResetRow=SupplyStatisticsReset&{actorId:string;requestSequence:number};
const columns='id,actor_id actorId,actor_name actorName,request_sequence requestSequence,created_at createdAt';
const receipt=(row:ResetRow):SupplyStatisticsReset=>({id:row.id,actorName:row.actorName,createdAt:row.createdAt});
export async function readStatisticsReset(db:D1Database,group:string,warehouseId:SupplyWarehouseId='cn'){
 const row=await db.prepare(`SELECT ${columns} FROM administration_statistics_resets WHERE account_group_id=? AND ${warehouseSql({warehouseId})} ORDER BY rowid DESC LIMIT 1`).bind(group).first<ResetRow>();
 return {sequence:row?.requestSequence??0,reset:row?receipt(row):null};
}

/** Capture the insertion boundary inside the guarded transaction. Retries never move it. */
export async function resetSupplyStatistics(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyStatisticsReset>{
 const {id}=parseStatisticsReset(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope);
 const checks=()=>[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)',group),
 ];
 const read=()=>db.prepare(`SELECT ${columns} FROM administration_statistics_resets WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,id).first<ResetRow>();
 const replay=async()=>{
  const row=await read();if(!row)return null;
  if(row.actorId!==scope.actorUserId)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:checks()});
  return receipt(row);
 };
 const prior=await replay();if(prior)return prior;
 const statement=db.prepare(`INSERT INTO administration_statistics_resets(account_group_id,id,warehouse_id,actor_id,actor_name,request_sequence,created_at)
  VALUES(?,?,'${scopeWarehouse(scope)}',?,COALESCE((SELECT COALESCE(NULLIF(display_name,''),username) FROM forge_users WHERE id=?),?),
  (SELECT COALESCE(max(rowid),0) FROM administration_requests WHERE account_group_id=?),?)`)
  .bind(group,id,scope.actorUserId,scope.actorUserId,scope.actorUsername,group,new Date().toISOString());
 try{await runTenantTransaction(db,scope,[statement],{requiredChanges:[0],checks:checks()});}
 catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return receipt((await read())!);
}
