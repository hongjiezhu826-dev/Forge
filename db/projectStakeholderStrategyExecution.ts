import type {AiRunView} from '../features/ai/runTypes';
import {getAiRunExecutionScope} from '../features/ai/runRepository';
import {parseStakeholderStrategyResult} from '../lib/projects/stakeholders/strategy';
import {strategyRow} from './projectStakeholderStrategies';
import {strategyGuard,stakeholderStrategyAiGuard} from './projectStakeholderStrategyAccess';
import {stakeholderPredicateCheck} from './projectStakeholderAccess';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';

export async function completeStakeholderStrategyRun(db:D1Database,run:AiRunView,leaseToken:string,now:string){
 const result=parseStakeholderStrategyResult(run.outputSnapshot),scope=await getAiRunExecutionScope(db,run.ref),row=await strategyRow(db,scope,run.projectId,run.sourceId);
 const guard=await stakeholderStrategyAiGuard(db,scope,{id:run.ref.id,source_id:row.id},true,true);
 await runTenantTransaction(db,scope,[
  db.prepare("UPDATE project_stakeholder_strategies SET result_json=? WHERE account_group_id=? AND id=? AND revision=? AND attempt=? AND status='running'").bind(JSON.stringify(result),scope.accountGroupId,row.id,row.revision,row.attempt),
  db.prepare("UPDATE forge_ai_runs SET status='succeeded',output_snapshot=?,completed_at=?,updated_at=?,progress_phase='completed',progress_percent=100,lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND surface='project-stakeholder-strategy' AND status='running' AND lease_token=? AND cancel_requested_at=''").bind(JSON.stringify(result),now,now,scope.accountGroupId,run.ref.id,leaseToken),
  db.prepare("INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at) VALUES(?,?,'generic',?,'finished_succeeded','running','succeeded',?,'{}',?)").bind(scope.accountGroupId,crypto.randomUUID(),run.ref.id,scope.actorUsername,now),
 ],{requiredChanges:[0,1],checks:[stakeholderPredicateCheck(db,guard)]});
}
export async function terminateStakeholderStrategyRun(db:D1Database,run:AiRunView,status:'canceled'|'failed',leaseToken:string,now:string){
 // Lease settlement contains no provider content and must remain reachable after permission changes.
 const results=await db.batch<{status:'failed'|'canceled'}>([
  db.prepare("UPDATE forge_ai_runs SET status=CASE WHEN cancel_requested_at<>'' OR status='canceling' THEN 'canceled' ELSE ? END,output_snapshot='',error_code=?,error_message=?,error_detail='',completed_at=?,updated_at=?,progress_phase=?,progress_percent=100,lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND surface='project-stakeholder-strategy' AND source_id=? AND status IN ('running','canceling') AND lease_token=? RETURNING status").bind(status,status==='failed'?'STAKEHOLDER_STRATEGY_FAILED':'',status==='failed'?'策略生成未完成，请重试。':'',now,now,status,run.ref.accountGroupId,run.ref.id,run.sourceId,leaseToken),
  db.prepare("INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at) SELECT ?,?,'generic',id,'strategy_terminal','running',status,'system:strategy','{}',? FROM forge_ai_runs WHERE account_group_id=? AND id=? AND changes()=1").bind(run.ref.accountGroupId,crypto.randomUUID(),now,run.ref.accountGroupId,run.ref.id),
 ]);
 return (results[0].results[0]?.status as 'failed'|'canceled'|undefined)??status;
}
export async function recordStakeholderStrategyInvocation(db:D1Database,run:AiRunView){
 const scope=await getAiRunExecutionScope(db,run.ref),row=await strategyRow(db,scope,run.projectId,run.sourceId),now=new Date().toISOString();
 await runTenantTransaction(db,scope,[db.prepare(`INSERT INTO project_stakeholder_strategy_invocations(account_group_id,id,project_id,strategy_id,attempt_id,actor_id,invoked_at)
  SELECT ?,?,?,?,a.id,?,? FROM project_stakeholder_strategy_attempts a WHERE a.account_group_id=? AND a.strategy_id=? AND a.attempt=? AND a.central_run_id=? AND a.actor_id=?`).bind(scope.accountGroupId,crypto.randomUUID(),row.project_id,row.id,scope.actorUserId,now,scope.accountGroupId,row.id,row.attempt,run.ref.id,scope.actorUserId)],
  {requiredChanges:[0],checks:[stakeholderPredicateCheck(db,strategyGuard(scope,row,true,true)),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=? AND status='running' AND cancel_requested_at='')",scope.accountGroupId,run.ref.id),
   tenantTransactionCheck(db,'(SELECT COUNT(*) FROM project_stakeholder_strategy_invocations WHERE account_group_id=? AND actor_id=? AND invoked_at>?)<20',scope.accountGroupId,scope.actorUserId,new Date(Date.now()-3600000).toISOString())]});
}
