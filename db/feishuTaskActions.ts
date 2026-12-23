import type { FeishuActorContext } from '../lib/feishu/contracts';
import { ordinaryTaskPredicate } from '../lib/feishu/taskPolicy';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { expectedHttpError } from '../lib/server/httpErrors';
import { revalidateFeishuActorScope } from './feishuActorScope';
import { updateWorkItemWithDb } from './operationWorkItems';
import { tenantTransactionCheck } from './tenantTransactions';

export function taskBindingGuard(actor:FeishuActorContext) {
 return {sql:"EXISTS(SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND id=? AND user_id=? AND app_id=? AND tenant_key=? AND open_id=? AND updated_at=? AND enabled=1)",bindings:[actor.scope.accountGroupId,actor.bindingId,actor.scope.actorUserId,actor.appId,actor.tenantKey,actor.openId,actor.bindingUpdatedAt]};
}
export function taskPolicyGuard(actor:FeishuActorContext,projectId:string){return {sql:`EXISTS(SELECT 1 FROM feishu_feature_policy WHERE account_group_id=? AND feature='task-center' AND enabled=1 AND EXISTS(SELECT 1 FROM json_each(allowed_user_ids) WHERE value=?) AND (?='' OR EXISTS(SELECT 1 FROM json_each(allowed_project_ids) WHERE value=?)))`,bindings:[actor.scope.accountGroupId,actor.scope.actorUserId,projectId,projectId]};}
export async function assertOrdinaryTask(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,id:string,claim=false) {
 if(!await revalidateFeishuActorScope(db,config,actor))throw expectedHttpError('access_denied');
 const assignment=claim?"a.assigned_to='' AND a.project_id<>''":"lower(a.assigned_to)=lower(?)";
 const row=await db.prepare(`SELECT a.* FROM forge_action_items a WHERE a.account_group_id=? AND a.id=? AND ${assignment} AND ${ordinaryTaskPredicate}`)
  .bind(actor.scope.accountGroupId,id,...claim?[]:[actor.scope.actorUsername]).first<Record<string,unknown>>();
 if(!row)throw expectedHttpError('access_denied');
 return row;
}
async function action(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,input:{taskId:string;expectedVersion?:number},claim:boolean) {
 const row=await assertOrdinaryTask(db,config,actor,input.taskId,claim), guard=taskBindingGuard(actor);
 if(!claim && row.status==='completed')throw expectedHttpError('state_conflict');
 const checks=[tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=? AND a.id=? AND ${ordinaryTaskPredicate})`,actor.scope.accountGroupId,input.taskId)];
 return updateWorkItemWithDb(db,actor.scope,{id:input.taskId,expectedVersion:input.expectedVersion??Number(row.version),...(claim?{assignedTo:actor.scope.actorUsername}:{status:'completed'}),changeNote:claim?'通过飞书认领任务':'通过飞书完成任务'},[],{checks,claim,ordinaryOnly:true});
}
export const completeFeishuTask=(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,input:{taskId:string;expectedVersion?:number})=>action(db,config,actor,input,false);
export const claimFeishuTask=(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,input:{taskId:string;expectedVersion?:number})=>action(db,config,actor,input,true);
