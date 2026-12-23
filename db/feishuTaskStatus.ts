import {getRuntimeEnv} from '../app/runtimeEnv';
import type {FeishuActorContext} from '../lib/feishu/contracts';
import {readFeishuCapabilities,type FeishuTaskSyncMode} from '../lib/feishu/features';
import {ordinaryTaskPredicate} from '../lib/feishu/taskPolicy';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {feishuTaskIo,type TaskIo} from '../lib/server/feishuTasks';
import {expectedHttpError} from '../lib/server/httpErrors';
import {assertOrdinaryTask,taskBindingGuard,taskPolicyGuard} from './feishuTaskActions';
import {isFeishuFeatureAllowed} from './feishuFeaturePolicy';
import type {TaskLinkRow} from './feishuTaskLinks';
import {remoteTaskHash,taskPayload,taskSource} from './feishuTaskSync';
import {taskDigest} from './feishuTaskLinks';
import {updateWorkItemWithDb} from './operationWorkItems';
import {tenantTransactionCheck} from './tenantTransactions';
export type TaskCandidate={account_group_id:string;id:string;link_id:string;state:string;site_version:number;binding_id:string;binding_updated_at:string;remote_hash:string;remote_updated_at:string;remote_done:number;expires_at:string;processed_by:string;processed_at:string;applied_version:number};
export function decideTaskStatus(input:{siteVersion:number;syncedVersion:number;siteStatus:string;remoteDone:boolean;inFlight:boolean}):'none'|'candidate'|'conflict'{
 if((input.siteStatus==='completed')===input.remoteDone)return 'none';return input.inFlight||input.siteVersion!==input.syncedVersion?'conflict':'candidate';
}
export async function confirmTaskStatus(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,input:{candidateId:string;expectedVersion:number},io:TaskIo=feishuTaskIo,mode:FeishuTaskSyncMode=readFeishuCapabilities(getRuntimeEnv).taskSyncMode):Promise<{status:'applied'|'already_applied';version:number}>{
 const candidate=await db.prepare('SELECT * FROM feishu_task_status_candidates WHERE account_group_id=? AND id=?').bind(actor.scope.accountGroupId,input.candidateId).first<TaskCandidate>();
 if(!candidate)throw expectedHttpError('resource_not_found');
 const link=await db.prepare('SELECT * FROM feishu_task_links WHERE account_group_id=? AND id=? AND app_id=? AND tenant_key=?').bind(actor.scope.accountGroupId,candidate.link_id,config.appId,config.tenantKey).first<TaskLinkRow>();
 if(!link)throw expectedHttpError('access_denied');
 const row=await assertOrdinaryTask(db,config,actor,link.action_item_id);
 if(mode!=='confirm'||!await isFeishuFeatureAllowed(db,actor.scope,'task-center',true,String(row.project_id)||undefined))throw expectedHttpError('access_denied');
 if(candidate.binding_id!==actor.bindingId||candidate.binding_updated_at!==actor.bindingUpdatedAt||link.binding_id!==actor.bindingId||link.binding_updated_at!==actor.bindingUpdatedAt)throw expectedHttpError('access_denied');
 if(candidate.state==='applied'&&candidate.processed_by===actor.scope.actorUserId)return {status:'already_applied',version:candidate.applied_version};
 let now=new Date().toISOString();
 if(candidate.state!=='pending'||candidate.expires_at<=now||candidate.site_version!==input.expectedVersion||row.version!==input.expectedVersion||link.lease_until>now||link.remote_mode!=='confirm')throw expectedHttpError('state_conflict');
 const remote=await io.get(config,link.remote_guid);if(await remoteTaskHash(remote)!==candidate.remote_hash)throw expectedHttpError('state_conflict');
 const source=await taskSource(db,config,link.action_item_id);if(!source||source.actor.bindingId!==actor.bindingId)throw expectedHttpError('access_denied');
 now=new Date().toISOString();
 const status=candidate.remote_done?'completed':'pending',binding=taskBindingGuard(actor),policy=taskPolicyGuard(actor,String(row.project_id)||'');
 const resultingHash=await taskDigest(taskPayload(config,{...source.row,status,updated_at:now},actor,'confirm'));
 const writes=[db.prepare("UPDATE feishu_task_status_candidates SET state='applied',processed_by=?,processed_at=?,applied_version=? WHERE account_group_id=? AND id=? AND state='pending'").bind(actor.scope.actorUserId,now,input.expectedVersion+1,actor.scope.accountGroupId,candidate.id),tenantTransactionCheck(db,'changes()=1'),db.prepare("UPDATE feishu_task_links SET synced_version=?,source_version=?,synced_hash=?,target_hash=?,state='synced',updated_at=? WHERE account_group_id=? AND id=?").bind(input.expectedVersion+1,input.expectedVersion+1,resultingHash,resultingHash,now,actor.scope.accountGroupId,link.id)];
 const result=await updateWorkItemWithDb(db,actor.scope,{id:link.action_item_id,status,expectedVersion:input.expectedVersion,changeNote:candidate.remote_done?'确认飞书完成状态':'确认飞书恢复待办'},writes,{now,ordinaryOnly:true,checks:[tenantTransactionCheck(db,policy.sql,...policy.bindings),tenantTransactionCheck(db,binding.sql,...binding.bindings),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=? AND a.id=? AND lower(a.assigned_to)=lower(?) AND ${ordinaryTaskPredicate})`,actor.scope.accountGroupId,link.action_item_id,actor.scope.actorUsername),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM feishu_task_status_candidates WHERE account_group_id=? AND id=? AND state='pending' AND remote_hash=? AND expires_at>?)",actor.scope.accountGroupId,candidate.id,candidate.remote_hash,now),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM feishu_task_links WHERE account_group_id=? AND id=? AND binding_id=? AND binding_updated_at=? AND is_current=1 AND (lease_until='' OR lease_until<=?))",actor.scope.accountGroupId,link.id,actor.bindingId,actor.bindingUpdatedAt,now)]});
 return {status:'applied',version:result.version};
}
