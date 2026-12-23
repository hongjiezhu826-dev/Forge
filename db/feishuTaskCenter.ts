import type {FeishuActorContext} from '../lib/feishu/contracts';
import type {FeishuTaskSyncMode} from '../lib/feishu/features';
import {ordinaryTaskPredicate} from '../lib/feishu/taskPolicy';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {feishuTaskIo,type TaskIo} from '../lib/server/feishuTasks';
import {expectedHttpError} from '../lib/server/httpErrors';
import {revalidateFeishuActorScope} from './feishuActorScope';
import {assertOrdinaryTask,taskBindingGuard,taskPolicyGuard} from './feishuTaskActions';
import {isFeishuFeatureAllowed} from './feishuFeaturePolicy';
import type {TaskLinkRow} from './feishuTaskLinks';
import {confirmTaskStatus,type TaskCandidate} from './feishuTaskStatus';
import {enableTaskSync,taskSource} from './feishuTaskSync';
import {workItemPermission} from './operationWorkItems';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
export type TaskCenterView={mode:FeishuTaskSyncMode;items:Array<{taskId:string;title:string;status:string;version:number;linkId:string;state:string;canEnable:boolean;remoteGuid:string}>;candidates:Array<{id:string;linkId:string;taskId:string;title:string;siteVersion:number;siteStatus:string;remoteDone:boolean;expiresAt:string}>};
export async function listTaskCenter(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,mode:FeishuTaskSyncMode):Promise<TaskCenterView>{
 if(!await revalidateFeishuActorScope(db,config,actor))throw expectedHttpError('access_denied');
 const access=workItemPermission(actor.scope,'update');
 const rows=(await db.prepare(`SELECT a.id,a.title,a.status,a.version,a.project_id,a.assigned_to,l.id link_id,l.state,l.remote_guid FROM forge_action_items a LEFT JOIN feishu_task_links l ON l.account_group_id=a.account_group_id AND l.action_item_id=a.id AND l.app_id=? AND l.tenant_key=? AND l.is_current=1 WHERE (lower(a.assigned_to)=lower(?) OR (?=1 AND l.state='create_unknown')) AND ${ordinaryTaskPredicate} AND ${access.sql} ORDER BY a.updated_at DESC LIMIT 100`).bind(config.appId,config.tenantKey,actor.scope.actorUsername,Number(['owner','admin'].includes(actor.scope.effectiveRole)),...access.bindings).all<{id:string;title:string;status:string;version:number;project_id:string;assigned_to:string;link_id:string|null;state:string|null;remote_guid:string|null}>()).results;
 const items:TaskCenterView['items']=[];for(const r of rows)items.push({taskId:r.id,title:r.title,status:r.status,version:r.version,linkId:r.link_id??'',state:r.state??'not-enabled',remoteGuid:r.remote_guid??'',canEnable:r.assigned_to.toLowerCase()===actor.scope.actorUsername.toLowerCase()&&!r.link_id&&r.status!=='completed'&&mode!=='off'&&await isFeishuFeatureAllowed(db,actor.scope,'task-center',true,r.project_id||undefined)});
 const raw=(await db.prepare("SELECT * FROM feishu_task_status_candidates WHERE account_group_id=? AND state='pending' AND binding_id=? AND binding_updated_at=? AND expires_at>? ORDER BY created_at DESC LIMIT 100").bind(actor.scope.accountGroupId,actor.bindingId,actor.bindingUpdatedAt,new Date().toISOString()).all<TaskCandidate>()).results;
 const candidates:TaskCenterView['candidates']=[];for(const c of raw){const item=items.find(i=>i.linkId===c.link_id);if(item)candidates.push({id:c.id,linkId:c.link_id,taskId:item.taskId,title:item.title,siteVersion:c.site_version,siteStatus:item.status,remoteDone:Boolean(c.remote_done),expiresAt:c.expires_at});}
 return {mode,items,candidates};
}
export async function taskCenterAction(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,mode:FeishuTaskSyncMode,input:Record<string,unknown>,io:TaskIo=feishuTaskIo){
 if(mode==='off'||!await revalidateFeishuActorScope(db,config,actor))throw expectedHttpError('access_denied');
 const action=String(input.action??'');
 if(action==='enable-task')return enableTaskSync(db,config,actor,String(input.taskId??''),mode);
 if(action==='confirm-status')return confirmTaskStatus(db,config,actor,{candidateId:String(input.candidateId??''),expectedVersion:Number(input.expectedVersion)},io,mode);
 if(!['keep-site','retry-update','reconcile','adopt-existing'].includes(action))throw expectedHttpError('invalid_request');
 const link=await db.prepare('SELECT * FROM feishu_task_links WHERE account_group_id=? AND id=? AND app_id=? AND tenant_key=? AND is_current=1').bind(actor.scope.accountGroupId,String(input.linkId??''),config.appId,config.tenantKey).first<TaskLinkRow>();
 if(!link)throw expectedHttpError('resource_not_found');
 const source=action==='adopt-existing'?await taskSource(db,config,link.action_item_id):null;
 if(action==='adopt-existing'&&(!['owner','admin'].includes(actor.scope.effectiveRole)||!source))throw expectedHttpError('access_denied');
 const taskActor=source?.actor??actor,row=source?.row??await assertOrdinaryTask(db,config,actor,link.action_item_id),access=workItemPermission(actor.scope,'update');
 if(!await db.prepare(`SELECT 1 FROM forge_action_items a WHERE a.id=? AND ${access.sql}`).bind(link.action_item_id,...access.bindings).first())throw expectedHttpError('access_denied');
 if(!await isFeishuFeatureAllowed(db,taskActor.scope,'task-center',true,String(row.project_id)||undefined)||link.binding_id!==taskActor.bindingId||link.binding_updated_at!==taskActor.bindingUpdatedAt)throw expectedHttpError('access_denied');
 const now=new Date().toISOString(),guard=taskBindingGuard(actor),taskGuard=taskBindingGuard(taskActor),policy=taskPolicyGuard(taskActor,String(row.project_id)||''),checks=[tenantTransactionCheck(db,policy.sql,...policy.bindings),tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,taskGuard.sql,...taskGuard.bindings),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_action_items a WHERE a.id=? AND a.version=? AND lower(a.assigned_to)=lower(?) AND ${ordinaryTaskPredicate} AND ${access.sql})`,link.action_item_id,row.version,taskActor.scope.actorUsername,...access.bindings),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM feishu_task_links WHERE account_group_id=? AND id=? AND (lease_until='' OR lease_until<=?))",actor.scope.accountGroupId,link.id,now)];
 const writes:D1PreparedStatement[]=[];
 if(action==='adopt-existing'){
  if(!['owner','admin'].includes(actor.scope.effectiveRole)||link.state!=='create_unknown'||link.remote_guid)throw expectedHttpError('access_denied');
  const guid=String(input.guid??'');if(!/^[a-zA-Z0-9_-]{1,100}$/.test(guid))throw expectedHttpError('invalid_request');
  const remote=await io.get(config,guid);if(remote.creator?.id!==config.appId||remote.creator.type!=='app'||remote.extra!==JSON.parse(link.create_payload).extra)throw expectedHttpError('access_denied');
  writes.push(db.prepare("UPDATE feishu_task_links SET remote_guid=?,state='pending',retry_at='',error_code='',needs_reconcile=1 WHERE account_group_id=? AND id=? AND remote_guid='' AND state='create_unknown'").bind(guid,actor.scope.accountGroupId,link.id));
 }else{
  if(!link.remote_guid)throw expectedHttpError('state_conflict');
  if(action==='keep-site'){
   const candidate=await db.prepare("SELECT * FROM feishu_task_status_candidates WHERE account_group_id=? AND id=? AND link_id=? AND state='pending'").bind(actor.scope.accountGroupId,String(input.candidateId??''),link.id).first<TaskCandidate>();
   if(!candidate||candidate.site_version!==Number(input.expectedVersion)||row.version!==Number(input.expectedVersion)||candidate.expires_at<=now)throw expectedHttpError('state_conflict');
   checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM feishu_task_status_candidates WHERE account_group_id=? AND id=? AND state='pending' AND site_version=? AND expires_at>?)",actor.scope.accountGroupId,candidate.id,row.version,now));
   writes.push(db.prepare("UPDATE feishu_task_status_candidates SET state='rejected',processed_by=?,processed_at=? WHERE account_group_id=? AND id=?").bind(actor.scope.actorUserId,now,actor.scope.accountGroupId,candidate.id));
  }
  writes.push(db.prepare("UPDATE feishu_task_links SET state='pending',synced_hash='',needs_reconcile=1,retry_at='',error_code='' WHERE account_group_id=? AND id=?").bind(actor.scope.accountGroupId,link.id));
 }
 await runTenantTransaction(db,actor.scope,writes,{checks,requiredChanges:[writes.length-1]});return {status:'accepted'};
}
