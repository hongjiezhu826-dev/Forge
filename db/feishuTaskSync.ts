import type {FeishuActorContext} from '../lib/feishu/contracts';
import type {FeishuTaskSyncMode} from '../lib/feishu/features';
import {mayRetryTaskCreate,ordinaryTaskPredicate,taskDue} from '../lib/feishu/taskPolicy';
import {FeishuError,type FeishuConfig} from '../lib/server/feishuClient';
import {feishuTaskIo,type TaskIo,type RemoteTask} from '../lib/server/feishuTasks';
import {expectedHttpError} from '../lib/server/httpErrors';
import {resolveFeishuActorScope} from './feishuActorScope';
import {assertOrdinaryTask,taskBindingGuard,taskPolicyGuard} from './feishuTaskActions';
import {isFeishuFeatureAllowed,readFeishuFeaturePolicy} from './feishuFeaturePolicy';
import {taskDigest,type TaskLinkRow} from './feishuTaskLinks';
import {workItemPermission} from './operationWorkItems';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {resolveAccountGroupContext} from '../app/auth/accountGroupContext';

type Source=Record<string,unknown>&{id:string;assigned_to:string;project_id:string;status:string;title:string;detail:string;due_at:string;version:number;updated_at:string};
export async function taskSource(db:D1Database,config:FeishuConfig,id:string):Promise<{row:Source;actor:FeishuActorContext}|null>{
 const row=await db.prepare(`SELECT a.* FROM forge_action_items a WHERE a.account_group_id=? AND a.id=? AND ${ordinaryTaskPredicate}`).bind(config.groupId,id).first<Source>();
 if(!row)return null;
 const binding=await db.prepare(`SELECT b.open_id FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=? AND b.app_id=? AND b.tenant_key=? AND b.enabled=1 AND lower(u.username)=lower(?)`).bind(config.groupId,config.appId,config.tenantKey,row.assigned_to).first<{open_id:string}>();
 const actor=binding?await resolveFeishuActorScope(db,config,binding.open_id):null;
 if(!actor)return null;
 const access=workItemPermission(actor.scope,'update');
 if(!await db.prepare(`SELECT 1 FROM forge_action_items a WHERE a.id=? AND ${access.sql}`).bind(id,...access.bindings).first())return null;
 return {row,actor};
}
export function taskPayload(config:FeishuConfig,row:Source,actor:FeishuActorContext,mode:FeishuTaskSyncMode){
 const link=config.origin+'/today';
 return {summary:row.title.slice(0,180),description:row.detail.slice(0,2000)+'\n'+link,completed_at:row.status==='completed'?String(Date.parse(row.updated_at)||Date.now()):'0',due:taskDue(row.due_at),
 members:[{id:actor.openId,type:'user',role:'assignee'}],extra:JSON.stringify({forgeTask:row.id,group:actor.scope.accountGroupId}),origin:{platform_i18n_name:{zh_cn:'FORGE',en_us:'FORGE'},href:{url:link}},
 ...(mode==='outbound'?{custom_complete:{pc:{href:link},ios:{href:link},android:{href:link}}}:{})};
}
export async function enableTaskSync(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,id:string,mode:FeishuTaskSyncMode){
 const row=await assertOrdinaryTask(db,config,actor,id) as Source;
 if(mode==='off'||row.status==='completed'||!await isFeishuFeatureAllowed(db,actor.scope,'task-center',true,row.project_id||undefined))throw expectedHttpError('access_denied');
 const access=workItemPermission(actor.scope,'update');if(!await db.prepare(`SELECT 1 FROM forge_action_items a WHERE a.id=? AND ${access.sql}`).bind(id,...access.bindings).first())throw expectedHttpError('access_denied');
 const policy=await readFeishuFeaturePolicy(db,actor.scope,'task-center');
 if(row.updated_at<policy.activatedAt)throw expectedHttpError('state_conflict');
 const generation=Number(await db.prepare('SELECT COALESCE(MAX(generation),0)+1 n FROM feishu_task_links WHERE account_group_id=? AND action_item_id=? AND app_id=? AND tenant_key=?').bind(config.groupId,id,config.appId,config.tenantKey).first('n'));
 const prior=await db.prepare('SELECT * FROM feishu_task_links WHERE account_group_id=? AND action_item_id=? AND app_id=? AND tenant_key=? AND is_current=1').bind(config.groupId,id,config.appId,config.tenantKey).first<TaskLinkRow>();
 if(prior){if(prior.binding_id!==actor.bindingId||prior.binding_updated_at!==actor.bindingUpdatedAt)throw expectedHttpError('state_conflict');return {id:prior.id,clientToken:prior.client_token,created:false};}
 const result={id:crypto.randomUUID(),clientToken:crypto.randomUUID(),created:true},now=new Date().toISOString(),guard=taskBindingGuard(actor),policyGuard=taskPolicyGuard(actor,row.project_id);
 await runTenantTransaction(db,actor.scope,[db.prepare(`INSERT INTO feishu_task_links(account_group_id,id,action_item_id,app_id,tenant_key,binding_id,binding_updated_at,actor_user_id,open_id,generation,source_version,create_payload,client_token,selected_at,selected_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(config.groupId,result.id,id,config.appId,config.tenantKey,actor.bindingId,actor.bindingUpdatedAt,actor.scope.actorUserId,actor.openId,generation,row.version,JSON.stringify(taskPayload(config,row,actor,mode)),result.clientToken,now,actor.scope.actorUserId,now,now)],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,policyGuard.sql,...policyGuard.bindings),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_action_items a WHERE a.id=? AND a.version=? AND lower(a.assigned_to)=lower(?) AND ${ordinaryTaskPredicate} AND ${access.sql})`,id,row.version,actor.scope.actorUsername,...access.bindings)]});
 return result;
}
export function remoteTaskHash(remote:RemoteTask){return taskDigest({guid:remote.guid,completed_at:remote.completed_at||'0',updated_at:remote.updated_at||'',summary:remote.summary,description:remote.description,due:remote.due??null,members:remote.members,extra:remote.extra});}
async function update(db:D1Database,row:TaskLinkRow,values:Record<string,unknown>,lease?:string){
 const entries=Object.entries(values);return db.prepare(`UPDATE feishu_task_links SET ${entries.map(([k])=>k+'=?').join(',')} WHERE account_group_id=? AND id=?${lease?' AND lease_token=?':''} RETURNING id`).bind(...entries.map(([,v])=>v),row.account_group_id,row.id,...lease?[lease]:[]).first();
}
async function fault(db:D1Database,row:TaskLinkRow,error:unknown,now:number,lease:string){
 const code=error instanceof FeishuError?error.code:error instanceof Error&&error.message==='TASK_DATE_INVALID'?'TASK_DATE_INVALID':'TASK_SYNC_FAILED';
 const state=['HTTP_404','API_1470404'].includes(code)?'remote_missing':['HTTP_403','API_1470403'].includes(code)?'permission_blocked':row.state==='reassign_pending'?'reassign_pending':'pending';
 await update(db,row,{state,error_code:code,retry_at:new Date(now+Math.max(60000,error instanceof FeishuError?error.retryAfterMs??0:0)).toISOString(),lease_token:'',lease_until:''},lease);
}
async function take(db:D1Database,row:TaskLinkRow,now:number){const lease=crypto.randomUUID();return await db.prepare("UPDATE feishu_task_links SET lease_token=?,lease_until=? WHERE account_group_id=? AND id=? AND (lease_until='' OR lease_until<=?) RETURNING id").bind(lease,new Date(now+120000).toISOString(),row.account_group_id,row.id,new Date(now).toISOString()).first()?lease:null;}
async function isPaused(db:D1Database,row:TaskLinkRow){
 const b=await db.prepare(`SELECT b.user_id,u.username FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=? AND b.user_id=? AND b.open_id=? AND b.app_id=? AND b.tenant_key=? AND b.enabled=0 AND u.status='active'`).bind(row.account_group_id,row.actor_user_id,row.open_id,row.app_id,row.tenant_key).first<{user_id:string;username:string}>();if(!b)return false;
 try{const scope=await resolveAccountGroupContext(db,{userId:b.user_id,username:b.username},row.account_group_id);if(!scope)return false;const access=workItemPermission(scope,'update');return Boolean(await db.prepare(`SELECT 1 FROM forge_action_items a WHERE a.id=? AND lower(a.assigned_to)=lower(?) AND ${ordinaryTaskPredicate} AND ${access.sql}`).bind(row.action_item_id,b.username,...access.bindings).first());}catch{return false;}
}
// A per-invocation limiter bounds a serial batch; the persisted application lease below prevents overlapping batches.
async function appLease(db:D1Database,config:FeishuConfig,now:number){const token=crypto.randomUUID();const got=await db.prepare(`INSERT INTO feishu_task_dispatch(account_group_id,app_id,tenant_key,lease_token,lease_until) VALUES(?,?,?,?,?) ON CONFLICT(account_group_id,app_id,tenant_key) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until WHERE feishu_task_dispatch.lease_until<=? RETURNING lease_token`).bind(config.groupId,config.appId,config.tenantKey,token,new Date(now+120000).toISOString(),new Date(now).toISOString()).first();return got?token:null;}
async function releaseApp(db:D1Database,c:FeishuConfig,token:string){await db.prepare("UPDATE feishu_task_dispatch SET lease_until='' WHERE account_group_id=? AND app_id=? AND tenant_key=? AND lease_token=?").bind(c.groupId,c.appId,c.tenantKey,token).run();}
async function requireLease(db:D1Database,row:TaskLinkRow,lease:string,now:number){if(!await db.prepare('SELECT 1 FROM feishu_task_links WHERE account_group_id=? AND id=? AND lease_token=? AND lease_until>?').bind(row.account_group_id,row.id,lease,new Date(now).toISOString()).first())throw new Error('TASK_LEASE_LOST');}
async function recheckSource(db:D1Database,config:FeishuConfig,expected:{row:Source;actor:FeishuActorContext}){
 const latest=await taskSource(db,config,expected.row.id);
 if(!latest||latest.row.version!==expected.row.version||latest.actor.bindingId!==expected.actor.bindingId||latest.actor.bindingUpdatedAt!==expected.actor.bindingUpdatedAt||!await isFeishuFeatureAllowed(db,latest.actor.scope,'task-center',true,latest.row.project_id||undefined))throw new Error('TASK_SOURCE_CHANGED');
 return latest;
}
export async function syncFeishuTasks(db:D1Database,config:FeishuConfig,mode:FeishuTaskSyncMode,io:TaskIo=feishuTaskIo,clock:()=>number=Date.now){
 const counts={created:0,updated:0,blocked:0};if(mode==='off')return counts;
 const batchNow=clock(),appToken=await appLease(db,config,batchNow);if(!appToken)return counts;
 let lastWrite=0,lastMember=0;
 const pace=async(member=false)=>{const wait=Math.max(0,lastWrite+210-Date.now(),member?lastMember+1010-Date.now():0);if(wait)await new Promise(r=>setTimeout(r,wait));lastWrite=Date.now();if(member)lastMember=lastWrite;};
 try{
 const rows=(await db.prepare(`SELECT * FROM feishu_task_links WHERE account_group_id=? AND app_id=? AND tenant_key=? AND state NOT IN ('retired','remote_missing','create_unknown','permission_blocked') AND (retry_at='' OR retry_at<=?) ORDER BY updated_at,id LIMIT 20`).bind(config.groupId,config.appId,config.tenantKey,new Date(batchNow).toISOString()).all<TaskLinkRow>()).results;
 for(const row of rows){const now=clock();if(now-batchNow>=90000)break;const lease=await take(db,row,now);if(!lease)continue;
 try{
  const source=await taskSource(db,config,row.action_item_id);
  if(!source&&row.state!=='retire_pending'&&await isPaused(db,row)){await update(db,row,{state:'paused'},lease);continue;}
  if(!source||row.state==='retire_pending'){
   if(row.remote_guid){await pace();await requireLease(db,row,lease,clock());await io.remove(config,row.remote_guid);}
   else if(row.first_sent_at){await update(db,row,{state:'create_unknown',error_code:'TASK_RETIRED_CREATE_UNKNOWN'},lease);counts.blocked++;continue;}
   await update(db,row,{state:'retired',is_current:0,tombstoned_at:new Date(now).toISOString()},lease);continue;
  }
  if(!await isFeishuFeatureAllowed(db,source.actor.scope,'task-center',true,source.row.project_id||undefined)){counts.blocked++;continue;}
  const payload=taskPayload(config,source.row,source.actor,mode),hash=await taskDigest(payload);
  if(row.state==='paused'&&source.actor.scope.actorUserId===row.actor_user_id&&source.actor.openId===row.open_id){await update(db,row,{binding_id:source.actor.bindingId,binding_updated_at:source.actor.bindingUpdatedAt,state:'pending'},lease);row.binding_id=source.actor.bindingId;row.binding_updated_at=source.actor.bindingUpdatedAt;}
  if((source.actor.bindingId!==row.binding_id||source.actor.bindingUpdatedAt!==row.binding_updated_at)&&(!row.remote_guid||source.actor.openId===row.open_id)){
   await update(db,row,{state:'retire_pending'},lease);continue;
  }
  if(!row.remote_guid){
   if(!row.first_sent_at&&(source.row.version!==row.source_version||await taskDigest(JSON.parse(row.create_payload))!==hash)){
    await update(db,row,{state:'retired',is_current:0,tombstoned_at:new Date(now).toISOString()},lease);
    if(row.selected_by===source.actor.scope.actorUserId)await enableTaskSync(db,config,source.actor,row.action_item_id,mode);
    continue;
   }
   if(row.first_sent_at&&!mayRetryTaskCreate(Date.parse(row.first_sent_at),now)){await update(db,row,{state:'create_unknown',error_code:'CREATE_WINDOW_EXPIRED'},lease);counts.blocked++;continue;}
   if(!row.first_sent_at)await update(db,row,{first_sent_at:new Date(now).toISOString()},lease);
   await pace();await recheckSource(db,config,source);await requireLease(db,row,lease,clock());const remote=await io.create(config,{...JSON.parse(row.create_payload),client_token:row.client_token});
   // Receipt identity survives a late response and expired worker lease. Never discard a known GUID.
   await db.prepare("UPDATE feishu_task_links SET remote_guid=?,state='pending',synced_version=source_version,synced_hash=?,remote_mode=?,updated_at=? WHERE account_group_id=? AND id=? AND client_token=? AND remote_guid IN ('',?)")
    .bind(remote.guid,await taskDigest(JSON.parse(row.create_payload)),JSON.parse(row.create_payload).custom_complete?'outbound':'confirm',new Date(now).toISOString(),row.account_group_id,row.id,row.client_token,remote.guid).run();counts.created++;
   row.remote_guid=remote.guid;
   const latest=await taskSource(db,config,row.action_item_id);if(!latest||latest.actor.bindingId!==row.binding_id)await update(db,row,{state:'retire_pending'});else await update(db,row,{state:'synced'});
  }else{
   if(source.actor.openId!==row.open_id){
    row.state='reassign_pending';
    await update(db,row,{state:'reassign_pending'},lease);
    if(!row.removed_member){await pace(true);await requireLease(db,row,lease,clock());await io.removeMembers(config,row.remote_guid,[{id:row.open_id,type:'user',role:'assignee'}]);await update(db,row,{removed_member:1},lease);}
    await pace(true);await recheckSource(db,config,source);await requireLease(db,row,lease,clock());await io.addMembers(config,row.remote_guid,[{id:source.actor.openId,type:'user',role:'assignee'}]);
    if(row.observed_payload!=='{}'){
     const observed=JSON.parse(row.observed_payload) as RemoteTask;
     observed.members=[...(observed.members??[]).filter(m=>m.role!=='assignee'||(m.id!==row.open_id&&m.id!==source.actor.openId)),{id:source.actor.openId,type:'user',role:'assignee'}];
     row.observed_payload=JSON.stringify(observed);
    }
    await update(db,row,{open_id:source.actor.openId,binding_id:source.actor.bindingId,binding_updated_at:source.actor.bindingUpdatedAt,actor_user_id:source.actor.scope.actorUserId,removed_member:0,observed_payload:row.observed_payload},lease);
   }
   if(row.observed_payload!=='{}'){
    const observed=JSON.parse(row.observed_payload) as RemoteTask;
    const extra=(observed.members??[]).filter(m=>m.role==='assignee'&&m.id!==source.actor.openId);
    if(extra.length){await pace(true);await requireLease(db,row,lease,clock());await io.removeMembers(config,row.remote_guid,extra);}
    if(!(observed.members??[]).some(m=>m.role==='assignee'&&m.id===source.actor.openId)){await pace(true);await recheckSource(db,config,source);await requireLease(db,row,lease,clock());await io.addMembers(config,row.remote_guid,[{id:source.actor.openId,type:'user',role:'assignee'}]);}
    if(extra.length||!(observed.members??[]).some(m=>m.role==='assignee'&&m.id===source.actor.openId))await update(db,row,{observed_payload:'{}'},lease);
   }
   const candidate=await db.prepare("SELECT 1 FROM feishu_task_status_candidates WHERE account_group_id=? AND link_id=? AND state='pending' AND expires_at>?").bind(row.account_group_id,row.id,new Date(now).toISOString()).first();
   if(hash!==row.synced_hash||row.remote_mode!==mode){
    const latestRemote=await io.get(config,row.remote_guid),remoteDone=Boolean(latestRemote.completed_at&&latestRemote.completed_at!=='0'),different=remoteDone!==(source.row.status==='completed');
    const rejected=await db.prepare("SELECT 1 FROM feishu_task_status_candidates WHERE account_group_id=? AND link_id=? AND remote_hash=? AND site_version=? AND state='rejected' AND binding_id=? AND binding_updated_at=?").bind(row.account_group_id,row.id,await remoteTaskHash(latestRemote),source.row.version,source.actor.bindingId,source.actor.bindingUpdatedAt).first();
    const awaitingNativeConfirmation=!candidate&&!rejected&&different&&mode==='confirm'&&source.row.version===row.synced_version;
    if(awaitingNativeConfirmation)await update(db,row,{needs_reconcile:1},lease);
    const writeStatus=!candidate&&!awaitingNativeConfirmation&&different;
    const task={summary:payload.summary,description:payload.description,due:payload.due,...(writeStatus?{completed_at:payload.completed_at}:{}),...mode==='outbound'?{custom_complete:payload.custom_complete}:{}};
    const fields=['summary','description','due','custom_complete',...writeStatus?['completed_at']:[]];
    await pace();await recheckSource(db,config,source);await requireLease(db,row,lease,clock());await io.patch(config,row.remote_guid,{task,update_fields:fields});counts.updated++;
    await update(db,row,{synced_hash:candidate?row.synced_hash:hash,synced_version:candidate?row.synced_version:source.row.version,remote_mode:mode,state:candidate?'candidate':'synced',error_code:''},lease);
   }
  }
  await update(db,row,{source_version:source.row.version,target_hash:hash,updated_at:new Date(now).toISOString()},lease);
 }catch(error){counts.blocked++;await fault(db,row,error,now,lease);}finally{await update(db,row,{lease_token:'',lease_until:''},lease);}
 }
 }finally{await releaseApp(db,config,appToken);}return counts;
}
export async function reconcileFeishuTasks(db:D1Database,config:FeishuConfig,mode:FeishuTaskSyncMode,io:TaskIo=feishuTaskIo,clock:()=>number=Date.now){
 const counts={checked:0,candidates:0,blocked:0};if(mode==='off')return counts;const now=clock();
 const rows=(await db.prepare(`SELECT * FROM feishu_task_links WHERE account_group_id=? AND app_id=? AND tenant_key=? AND is_current=1 AND remote_guid<>'' AND state NOT IN ('retired','retire_pending','remote_missing','permission_blocked') AND (retry_at='' OR retry_at<=?) AND (needs_reconcile=1 OR last_checked_at='' OR last_checked_at<=?) ORDER BY last_checked_at,id LIMIT 20`).bind(config.groupId,config.appId,config.tenantKey,new Date(now).toISOString(),new Date(now-600000).toISOString()).all<TaskLinkRow>()).results;
 for(const row of rows){const currentNow=clock();if(currentNow-now>=90000)break;const lease=await take(db,row,currentNow);if(!lease)continue;try{
  const source=await taskSource(db,config,row.action_item_id);if(!source){if(!await isPaused(db,row))await update(db,row,{state:'retire_pending'},lease);continue;}
  if(source.actor.bindingId!==row.binding_id||source.actor.bindingUpdatedAt!==row.binding_updated_at){
   // Sync owns member transfer and paused-binding refresh. Reconciliation must
   // preserve their GUID and avoid creating status candidates for the old actor.
   if(row.state==='paused'&&source.actor.scope.actorUserId===row.actor_user_id&&source.actor.openId===row.open_id)continue;
   if(source.actor.openId!==row.open_id){
    if(await isFeishuFeatureAllowed(db,source.actor.scope,'task-center',true,source.row.project_id||undefined))await update(db,row,{state:'reassign_pending'},lease);
   }else await update(db,row,{state:'retire_pending'},lease);
   continue;
  }
  if(!await isFeishuFeatureAllowed(db,source.actor.scope,'task-center',true,source.row.project_id||undefined))continue;
  const remote=await io.get(config,row.remote_guid);await recheckSource(db,config,source);await requireLease(db,row,lease,clock());const hash=await remoteTaskHash(remote);counts.checked++;
  const remoteDone=Boolean(remote.completed_at&&remote.completed_at!=='0'),different=remoteDone!==(source.row.status==='completed');
  if(different&&mode==='confirm'&&row.remote_mode==='confirm'){
   if(source.row.version!==row.synced_version||source.actor.bindingId!==row.binding_id)await update(db,row,{state:'conflict'},lease);
   else{const inserted=await db.prepare(`INSERT INTO feishu_task_status_candidates(account_group_id,id,link_id,site_version,binding_id,binding_updated_at,remote_hash,remote_updated_at,remote_done,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`).bind(row.account_group_id,crypto.randomUUID(),row.id,source.row.version,source.actor.bindingId,source.actor.bindingUpdatedAt,hash,remote.updated_at??'',Number(remoteDone),new Date(currentNow+86400000).toISOString(),new Date(currentNow).toISOString()).first();const pending=await db.prepare("SELECT 1 FROM feishu_task_status_candidates WHERE account_group_id=? AND link_id=? AND remote_hash=? AND state='pending'").bind(row.account_group_id,row.id,hash).first();await update(db,row,{state:pending?'candidate':'pending'},lease);if(inserted)counts.candidates++;}
  }
  // Force a website-owned field repair on the next outbound pass, preserving candidate completion.
  const expected=taskPayload(config,source.row,source.actor,mode);
  if(remote.summary!==expected.summary||remote.description!==expected.description||JSON.stringify(remote.due??null)!==JSON.stringify(expected.due??null)||(different&&mode==='outbound'))await update(db,row,{synced_hash:''},lease);
  await update(db,row,{observed_hash:hash,observed_at:remote.updated_at??'',observed_payload:JSON.stringify(remote),last_checked_at:new Date(currentNow).toISOString(),needs_reconcile:0},lease);
 }catch(error){counts.blocked++;await fault(db,row,error,now,lease);}finally{await update(db,row,{lease_token:'',lease_until:''},lease);}}
 return counts;
}
