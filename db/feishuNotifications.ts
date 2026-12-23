import { FeishuError, sendFeishuCard, type FeishuCard, type FeishuConfig } from "../lib/server/feishuClient";
import { feishuCardHash } from "./feishuTaskCards";
import { ASSESSMENT_SOURCE } from "../lib/operations/workItemPolicy";
import { assessmentRateLimited, boundAssessmentCard, dispatchDirectoryAssessments } from "./talentMap/assessmentDirectory";
import { isOrdinaryFeishuTask } from './feishuTaskAuthorization';
import { feishuRecruitmentTaskCard } from './feishuRecruitmentCards';
import { isFeishuNotificationMuted, notMutedFeishuUserSql } from "./feishuNotificationMute";
import { OFFER_DELIVERY_MESSAGE_KIND, resolveOfferDeliveryFeishuCard } from "./recruitment/offerDeliveryNotifications";
type Delivery={account_group_id:string;id:string;user_id:string;binding_id:string;source_type:"message"|"notification"|"task";source_id:string;status:string;error_code:string;attempts:number;first_attempt_at:string;lease_token:string};
type Recipient={username:string;role:string;open_id:string};
async function recipient(db:D1Database,row:Delivery,config:FeishuConfig){
 return db.prepare(`SELECT u.username,b.open_id,CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE m.role END AS role
 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id JOIN account_groups g ON g.id=b.account_group_id
 LEFT JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id AND m.status='active'
 WHERE b.account_group_id=? AND b.user_id=? AND b.id=? AND b.enabled=1 AND b.app_id=? AND b.tenant_key=? AND u.status='active' AND g.status='active'
 AND ${notMutedFeishuUserSql("b.account_group_id","b.user_id")}
 AND (u.platform_role='platform_owner' OR (m.user_id IS NOT NULL AND m.role<>'visitor'))
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)`).bind(row.account_group_id,row.user_id,row.binding_id,config.appId,config.tenantKey).first<Recipient>();
}
async function projectName(db:D1Database,group:string,projectId:string,user:Recipient){
 return db.prepare(`SELECT p.name FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND p.lifecycle='active'
 AND (? IN ('owner','hrvp','admin') OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'))`).bind(group,projectId,user.role,user.username).first<{name:string}>();
}
async function deliveryCard(db:D1Database,row:Delivery,config:FeishuConfig,nowIso:string):Promise<FeishuCard|null>{
 const user=await recipient(db,row,config);if(!user)return null;
 const base={openId:user.open_id,uuid:row.id};
 if(row.source_type==="message"){
  const source=await db.prepare("SELECT m.id,m.reference_id,m.metadata FROM forge_messages m JOIN feishu_notification_outbox q ON q.account_group_id=m.account_group_id AND q.source_id=m.id AND q.source_type='message' WHERE m.account_group_id=? AND q.binding_id=? AND lower(m.recipient_username)=lower(?) AND m.read_at='' AND m.recipient_deleted=0 AND (q.id=? OR q.coalesced_into=?) ORDER BY CASE WHEN q.id=? THEN 0 ELSE 1 END LIMIT 1").bind(row.account_group_id,row.binding_id,user.username,row.id,row.id,row.id).first<{id:string;reference_id:string;metadata:string}>();
  if(!source)return null;
  if(source.metadata&&source.metadata!=="{}"){
   let parsed:Record<string,unknown>|null=null;
   try{const value=JSON.parse(source.metadata) as unknown;if(value&&typeof value==="object"&&!Array.isArray(value))parsed=value as Record<string,unknown>;}catch{parsed=null;}
   if(parsed?.kind===OFFER_DELIVERY_MESSAGE_KIND){
    const offerCard=await resolveOfferDeliveryFeishuCard(db,row.account_group_id,row.user_id,user.username,source.reference_id,typeof parsed.event==="string"?parsed.event:"",nowIso);
    return offerCard?{...base,...offerCard}:null;
   }
  }
  return {...base,title:"FORGE · 收到新消息",detail:"你有新的站内消息，请登录本站查看。",path:"/messages"};
 }
 if(row.source_type==="notification"){
  const source=await db.prepare("SELECT project_id,notification_type,deliverable_id FROM project_notifications WHERE account_group_id=? AND id=? AND lower(recipient_username)=lower(?) AND read_at=''").bind(row.account_group_id,row.source_id,user.username).first<{project_id:string;notification_type:string;deliverable_id:string}>();
  if(!source)return null;
  if(source.notification_type==="automation_reminder"&&source.deliverable_id){
   const task=await db.prepare("SELECT status,deleted_at,assigned_to FROM forge_action_items WHERE account_group_id=? AND id=? AND project_id=?").bind(row.account_group_id,source.deliverable_id,source.project_id).first<{status:string;deleted_at:string;assigned_to:string}>();
   if(task&&(task.deleted_at||!["pending","rejected"].includes(task.status)||task.assigned_to.toLowerCase()!==user.username.toLowerCase()))return null;
  }
  const project=await projectName(db,row.account_group_id,source.project_id,user);if(!project)return null;
  const labels:Record<string,string>={deliverable_accepted:"交付物已验收",deliverable_returned:"交付物需要修改",automation_reminder:"项目待办提醒",project_comment:"有人在项目评论中提到你",project_event:"项目有新动态"};
  return {...base,title:"FORGE · "+(labels[source.notification_type]??"项目通知"),detail:project.name+"。请打开本站查看并处理。",path:"/projects?id="+encodeURIComponent(source.project_id)};
 }
 const task=await db.prepare("SELECT source_type,source_id,title,due_at,project_id,snoozed_until FROM forge_action_items WHERE account_group_id=? AND id=? AND lower(assigned_to)=lower(?) AND deleted_at='' AND status IN ('pending','rejected')").bind(row.account_group_id,row.source_id,user.username).first<{source_type:string;source_id:string;title:string;due_at:string;project_id:string;snoozed_until:string}>();
 if(!task||task.snoozed_until&&Date.parse(task.snoozed_until)>Date.now())return null;
 if(task.project_id&&!await projectName(db,row.account_group_id,task.project_id,user))return null;
 if(task.source_type===ASSESSMENT_SOURCE)return null;
 const approvalCard=await feishuRecruitmentTaskCard(db,config,user.open_id,row.user_id,row.binding_id,row.source_id);
 if(approvalCard)return {...base,...approvalCard};
 const detail=task.title+(task.due_at?"\n截止："+new Date(task.due_at).toLocaleDateString("en-CA",{timeZone:"Asia/Shanghai"}):"");
 const card={...base,title:"FORGE · 新待办",detail,path:"/today"};
 if(!await isOrdinaryFeishuTask(db,row.account_group_id,row.source_id))return card;
 return {...card,actions:[{text:"标记完成",value:{key:"task-complete",task:row.source_id,group:row.account_group_id}}]};
}
/** A task that was touched recently is still being edited: hold the reminder until it settles. */
const EDIT_SETTLE_MS=10*60*1000;
/** The hourly scheduler would otherwise re-nag the same due task all day long. */
const REMINDER_THROTTLE_MS=24*60*60*1000;

// Only task assignments and automatic reminders have a task key. Other project
// notices can use the same deliverable_id for unrelated events.
const reminderSource=`FROM feishu_notification_outbox q
 LEFT JOIN project_notifications n ON q.source_type='notification' AND n.account_group_id=q.account_group_id
  AND n.id=q.source_id AND n.notification_type='automation_reminder'`;
const reminderTaskId=`CASE WHEN q.source_type='task' THEN q.source_id ELSE nullif(n.deliverable_id,'') END`;
const reminderQueue=`(SELECT q.*,${reminderTaskId} AS task_id ${reminderSource})`;
const sameReminder=`peer.account_group_id=c.account_group_id AND peer.user_id=c.user_id AND peer.binding_id=c.binding_id
 AND peer.source_type=c.source_type AND peer.task_id=c.task_id AND peer.id<>c.id`;
// Old queues can contain several retries. Keep the earliest provider UUID in
// charge until it finishes, even if another row becomes available sooner.
const blocksReminder=`((peer.status='sending' AND peer.lease_until>=?)
 OR (peer.status IN ('pending','sending') AND peer.attempts>0
  AND (c.attempts=0 OR (peer.first_attempt_at,peer.id)<(c.first_attempt_at,c.id))))`;

/** When was the backing task last touched? Editing must finish before a reminder fires. */
async function sourceTask(db:D1Database,group:string,taskId:string|null){
 if(!taskId)return null;
 return db.prepare("SELECT source_type,created_at,updated_at FROM forge_action_items WHERE account_group_id=? AND id=?")
   .bind(group,taskId).first<{source_type:string;created_at:string;updated_at:string}>();
}

/** Independent background job; never runs network requests inside a business transaction. */
export async function dispatchFeishuNotifications(db:D1Database,config:FeishuConfig|null,send:(input:FeishuCard,config:FeishuConfig)=>Promise<{messageId:string}>=sendFeishuCard,clock=new Date()){
 if(!config)return {sent:0,skipped:0,failed:0};
 const now=clock.toISOString(),leaseUntil=new Date(clock.getTime()+120000).toISOString();let sent=0,skipped=0,failed=0;
 // Expired OAuth state and completed delivery history do not need indefinite retention.
 await db.prepare("DELETE FROM feishu_oauth_states WHERE expires_at<?").bind(now).run();
 await db.prepare("DELETE FROM feishu_notification_outbox WHERE status IN ('sent','skipped','failed') AND updated_at<?").bind(new Date(clock.getTime()-30*86400000).toISOString()).run();
 // Several unread private messages become one generic reminder in this dispatch window; Offer approval notices stay standalone so their deep link is preserved.
 const isOrdinaryMessage=(alias:string)=>`NOT EXISTS(SELECT 1 FROM forge_messages m WHERE m.account_group_id=${alias}.account_group_id AND m.id=${alias}.source_id AND json_valid(m.metadata) AND json_extract(m.metadata,'$.kind')='${OFFER_DELIVERY_MESSAGE_KIND}')`;
 await db.prepare(`UPDATE feishu_notification_outbox AS older SET status='skipped',error_code='COALESCED',updated_at=?,coalesced_into=(SELECT n.id FROM feishu_notification_outbox n WHERE n.account_group_id=older.account_group_id AND n.user_id=older.user_id AND n.binding_id=older.binding_id AND n.source_type='message' AND n.status='pending' AND n.attempts=0 AND ${isOrdinaryMessage("n")} ORDER BY n.created_at DESC,n.id DESC LIMIT 1)
 WHERE older.account_group_id=? AND older.source_type='message' AND older.status='pending' AND older.attempts=0 AND ${isOrdinaryMessage("older")}
 AND ${notMutedFeishuUserSql("older.account_group_id","older.user_id")}
 AND EXISTS(SELECT 1 FROM feishu_notification_outbox newer WHERE newer.account_group_id=older.account_group_id AND newer.user_id=older.user_id AND newer.binding_id=older.binding_id
 AND newer.source_type='message' AND newer.status='pending' AND newer.attempts=0 AND ${isOrdinaryMessage("newer")} AND (newer.created_at>older.created_at OR (newer.created_at=older.created_at AND newer.id>older.id)))
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=older.account_group_id)`).bind(now,config.groupId).run();
 // Merge only ready, unread, unattempted reminders. A retry keeps its original
 // provider UUID and a live lease must not consume a later reminder on failure.
 const merged=await db.prepare(`WITH ready AS (
  SELECT q.account_group_id,q.id,first_value(q.id) OVER (
   PARTITION BY q.user_id,q.binding_id,q.source_type,${reminderTaskId}
   ORDER BY n.created_at DESC,q.created_at DESC,q.id DESC) AS latest
  ${reminderSource}
  WHERE q.account_group_id=? AND q.status='pending' AND q.attempts=0 AND q.available_at<=?
   AND (q.source_type='task' OR (n.deliverable_id<>'' AND n.read_at=''))
   AND ${notMutedFeishuUserSql("q.account_group_id","q.user_id")}
   AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=q.account_group_id)
 )
 UPDATE feishu_notification_outbox AS older SET status='skipped',error_code='COALESCED',updated_at=?,coalesced_into=ready.latest
 FROM ready WHERE older.account_group_id=ready.account_group_id AND older.id=ready.id AND ready.id<>ready.latest
 RETURNING 1`).bind(config.groupId,now,now).all();
 skipped+=merged.results.length;
 const rows=(await db.prepare(`SELECT c.* FROM ${reminderQueue} c
 WHERE c.account_group_id=? AND ((c.status='pending' AND c.available_at<=?) OR (c.status='sending' AND c.lease_until<?))
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=c.account_group_id)
 AND (c.task_id IS NULL OR NOT EXISTS(SELECT 1 FROM ${reminderQueue} peer WHERE ${sameReminder} AND ${blocksReminder}))
 ORDER BY c.created_at,c.id LIMIT 12`).bind(config.groupId,now,now,now).all<Delivery & {task_id:string|null}>()).results;
 const since=new Date(clock.getTime()-REMINDER_THROTTLE_MS).toISOString();
 // Bounded batches keep a 12s transport timeout within the 2 minute scheduler lease.
 for(let offset=0;offset<rows.length;offset+=4)await Promise.all(rows.slice(offset,offset+4).map(async row=>{
  const lease=crypto.randomUUID();
  // Check the whole key in the claim statement. The queue may have changed
  // since selection, including another dispatcher finishing or starting a send.
  const claim=await db.prepare(`WITH peers AS (
    SELECT peer.status FROM ${reminderQueue} c JOIN ${reminderQueue} peer ON ${sameReminder}
    WHERE c.account_group_id=? AND c.id=? AND c.task_id IS NOT NULL
     AND ((peer.status='sent' AND peer.updated_at>=?) OR ${blocksReminder})
   )
   UPDATE feishu_notification_outbox SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=?
   WHERE account_group_id=? AND id=? AND status=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))
    AND NOT EXISTS(SELECT 1 FROM peers WHERE status<>'sent')
   RETURNING *,EXISTS(SELECT 1 FROM peers WHERE status='sent') AS already_reminded`)
   .bind(row.account_group_id,row.id,since,now,
    lease,leaseUntil,now,now,row.account_group_id,row.id,row.status,now,now).first<Delivery & {already_reminded:number}>();
  if(!claim)return;
  async function finish(status:string,code="",messageId="",available=now){await db.prepare("UPDATE feishu_notification_outbox SET status=?,error_code=?,message_id=?,available_at=?,lease_until='',lease_token='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(status,code,messageId,available,now,row.account_group_id,row.id,lease).run();}
  const userId=claim.user_id;
  if(await isFeishuNotificationMuted(db,claim.account_group_id,{userId})){await finish("skipped","RECIPIENT_MUTED");skipped++;return;}
  if(claim.attempts>5||clock.getTime()-Date.parse(claim.first_attempt_at)>=50*60000){await finish("failed","RETRY_WINDOW_EXPIRED");failed++;return;}
  const task=await sourceTask(db,claim.account_group_id,row.task_id);
  const assessment=claim.source_type==="task"&&task?.source_type===ASSESSMENT_SOURCE;
  if(assessment&&(row.status!=="pending"||(claim.attempts>1&&!assessmentRateLimited(claim.error_code)))){
   await finish("failed","DELIVERY_UNKNOWN");failed++;return;
  }
  if(task&&task.updated_at&&task.created_at&&task.updated_at>task.created_at){
   const settledAt=Date.parse(task.updated_at)+EDIT_SETTLE_MS;
   if(Number.isFinite(settledAt)&&clock.getTime()<settledAt){
    // Still being edited: wait for the edit to settle. This must not spend a retry,
    // or a long editing session would exhaust the budget before the reminder ever fires.
    await db.prepare("UPDATE feishu_notification_outbox SET status='pending',error_code='WAITING_FOR_EDIT_SETTLE',attempts=max(attempts-1,0),first_attempt_at=CASE WHEN attempts<=1 THEN '' ELSE first_attempt_at END,available_at=?,lease_until='',lease_token='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'")
      .bind(new Date(settledAt).toISOString(),now,row.account_group_id,row.id,lease).run();
    skipped++;return;
   }
  }
  if(claim.already_reminded){await finish("skipped","ALREADY_REMINDED");skipped++;return;}
  try{
   const card=assessment?await boundAssessmentCard(db,config,claim):await deliveryCard(db,claim,config,now);
   if(!card){
    const muted=await isFeishuNotificationMuted(db,claim.account_group_id,{userId});
    await finish("skipped",muted?"RECIPIENT_MUTED":"NO_LONGER_ELIGIBLE");skipped++;return;
   }
   // Pausing or rebinding can cancel a row while the source is being read.
   const stillClaimed=await db.prepare(`SELECT (${notMutedFeishuUserSql("q.account_group_id","q.user_id")}) AS can_notify
    FROM feishu_notification_outbox q WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?`)
    .bind(row.account_group_id,row.id,lease).first<{can_notify:number}>();
   if(!stillClaimed)return;
   if(!stillClaimed.can_notify){await finish("skipped","RECIPIENT_MUTED");skipped++;return;}
   const response=await send(card,config);
   // Keep the receipt even if pause/reassignment cancelled the row while the provider sent it.
   // It lets the reconciler remove stale controls without sending a second message.
   const cardHash=await feishuCardHash(card);
   await db.prepare("UPDATE feishu_notification_outbox SET message_id=?,card_app_id=?,card_tenant_key=?,card_sent_at=?,card_hash=?,card_target_hash=? WHERE account_group_id=? AND id=? AND lease_token=?")
    .bind(response.messageId,config.appId,config.tenantKey,now,cardHash,cardHash,row.account_group_id,row.id,lease).run();
   await finish("sent","",response.messageId);sent++;
  }catch(error){
   const retryable=!(error instanceof FeishuError)||error.retryable;
   const retry=retryable&&claim.attempts<5&&(!assessment||(error instanceof FeishuError&&assessmentRateLimited(error.code)));
   await finish(retry?"pending":"failed",error instanceof FeishuError?error.code:"TRANSIENT_FAILURE","",new Date(clock.getTime()+Math.min(600000,60000*2**claim.attempts)).toISOString());if(!retry)failed++;
  }
 }));
 const directory=await dispatchDirectoryAssessments(db,config,send,now);
 return {sent:sent+directory.sent,skipped:skipped+directory.skipped,failed:failed+directory.failed};
}
