import type {TenantScope} from '../../db/accountGroupTypes';
import {comparisonGuard,type ComparisonRow} from '../../db/projectComparisonAccess';
import {predicateCheck} from '../../db/projectDeliverableLensAccess';
import {tenantTransactionCheck} from '../../db/tenantTransactions';
import {AiRunRepositoryError,type CreateAiRunInput} from './runRepository';
export async function comparisonQueueBinding(db:D1Database,scope:TenantScope,input:CreateAiRunInput,id:string){
 const row=await db.prepare('SELECT * FROM project_deliverable_comparisons WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,input.sourceId).first<ComparisonRow>();
 if(!row||row.status!=='queued')throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','核对来源不存在或状态已变化。');
 const snapshot=JSON.stringify(input.inputSnapshot);const guard=comparisonGuard(scope,row,true,true);
 return {checks:[predicateCheck(db,guard),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM project_deliverable_comparison_attempts WHERE account_group_id=? AND id=? AND comparison_id=? AND attempt=? AND central_run_id='' AND actor_id=? AND input_json=?)",scope.accountGroupId,input.requestId,row.id,row.attempt,scope.actorUserId,snapshot)],
 bind:db.prepare("UPDATE project_deliverable_comparison_attempts SET central_run_id=? WHERE account_group_id=? AND id=? AND comparison_id=? AND attempt=? AND central_run_id='' AND actor_id=? AND input_json=?").bind(id,scope.accountGroupId,input.requestId,row.id,row.attempt,scope.actorUserId,snapshot)};
}
