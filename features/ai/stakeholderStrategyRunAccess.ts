import type {TenantScope} from '../../db/accountGroupTypes';
import {strategyGuard,type StrategyRow} from '../../db/projectStakeholderStrategyAccess';
import {stakeholderPredicateCheck} from '../../db/projectStakeholderAccess';
import {tenantTransactionCheck} from '../../db/tenantTransactions';
import {AiRunRepositoryError,type CreateAiRunInput} from './runRepository';
import {STAKEHOLDER_STRATEGY_MODEL,STAKEHOLDER_STRATEGY_PROMPT_VERSION} from '../../lib/projects/stakeholders/strategy';

export async function stakeholderStrategyQueueBinding(db:D1Database,scope:TenantScope,input:CreateAiRunInput,id:string){
 const row=await db.prepare('SELECT * FROM project_stakeholder_strategies WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,input.sourceId).first<StrategyRow>();
 if(!row||row.status!=='queued'||input.store!=='generic'||input.projectId!==row.project_id||input.model!==STAKEHOLDER_STRATEGY_MODEL||input.promptVersion!==STAKEHOLDER_STRATEGY_PROMPT_VERSION||input.schemaVersion!=='v1'||input.sourcePath!=='/projects'||input.retryOf)throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','策略来源或执行配置已变化。');
 const snapshot=JSON.stringify(input.inputSnapshot),guard=strategyGuard(scope,row,true,true);
 return {checks:[stakeholderPredicateCheck(db,guard),
 tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM project_stakeholder_strategies WHERE account_group_id=? AND id=? AND status='queued' AND revision=? AND attempt=?)",scope.accountGroupId,row.id,row.revision,row.attempt),
 tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM project_stakeholder_strategy_attempts WHERE account_group_id=? AND id=? AND strategy_id=? AND attempt=? AND central_run_id='' AND actor_id=? AND input_json=?)",scope.accountGroupId,input.requestId,row.id,row.attempt,scope.actorUserId,snapshot)],
 bind:db.prepare("UPDATE project_stakeholder_strategy_attempts SET central_run_id=? WHERE account_group_id=? AND id=? AND strategy_id=? AND attempt=? AND central_run_id='' AND actor_id=? AND input_json=?").bind(id,scope.accountGroupId,input.requestId,row.id,row.attempt,scope.actorUserId,snapshot)};
}
