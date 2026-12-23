import { feishuActors,feishuProjectMembers } from "./feishuAccess";
import { FeishuError,patchFeishuCard,type FeishuCardContent,type FeishuConfig } from "../lib/server/feishuClient";
import { isOrdinaryFeishuTask } from './feishuTaskAuthorization';
import { feishuRecruitmentTaskCard } from './feishuRecruitmentCards';
import { ASSESSMENT_SOURCE } from '../lib/operations/workItemPolicy';
import { refreshedAssessmentCard } from './talentMap/assessmentDirectory';

type CardReceipt={account_group_id:string;id:string;user_id:string;binding_id:string;source_id:string;message_id:string;card_hash:string;card_target_hash:string;card_error:string;card_attempts:number;card_retry_at:string};
const unavailable:FeishuCardContent={title:"FORGE · 待办状态已变更",detail:"该待办已不在你的可操作范围内，请回本站查看。",path:"/today",actions:[]};
export async function feishuCardHash(card:FeishuCardContent){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({title:card.title,detail:card.detail,path:card.path,actions:card.actions??[],...(card.decisionForm?{decisionForm:card.decisionForm}:{})})));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function currentTaskCard(db:D1Database,row:CardReceipt,config:FeishuConfig):Promise<FeishuCardContent>{
 const task=await db.prepare("SELECT source_type,title,status,assigned_to,project_id,due_at,deleted_at FROM forge_action_items WHERE account_group_id=? AND id=?").bind(row.account_group_id,row.source_id).first<{source_type:string;title:string;status:string;assigned_to:string;project_id:string;due_at:string;deleted_at:string}>();
 if(task?.source_type===ASSESSMENT_SOURCE)return await refreshedAssessmentCard(db,config,row)??unavailable;
 const actor=(await feishuActors(db,row.account_group_id,config)).find(a=>a.id===row.user_id);
 const binding=await db.prepare("SELECT id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND id=?").bind(row.account_group_id,row.user_id,row.binding_id).first();
 if(!actor||!binding)return unavailable;
 if(!task||task.deleted_at||task.assigned_to.toLowerCase()!==actor.username.toLowerCase())return unavailable;
 if(task.project_id&&!(await feishuProjectMembers(db,row.account_group_id,task.project_id,config)).some(a=>a.id===actor.id))return unavailable;
 const approvalCard=await feishuRecruitmentTaskCard(db,config,actor.open_id,actor.id,row.binding_id,row.source_id);
 if(approvalCard)return approvalCard;
 const ordinary=await isOrdinaryFeishuTask(db,row.account_group_id,row.source_id);
 const actionable=ordinary&&["pending","rejected"].includes(task.status);
 const label=task.status==="completed"?"已完成":actionable?"待处理":"状态已更新";
 return {title:"FORGE · 待办"+label,detail:`${task.title}\n负责人：${actor.username}\n状态：${label}`+(task.due_at?"\n截止："+new Date(task.due_at).toLocaleDateString("en-CA",{timeZone:"Asia/Shanghai"}):""),path:"/today",actions:actionable?[{text:"标记完成",value:{key:"task-complete",task:row.source_id,group:row.account_group_id}}]:[]};
}
/** Reconcile original messages only. PATCH is idempotent and never creates a notification. */
export async function refreshFeishuTaskCards(db:D1Database,config:FeishuConfig|null,patch:typeof patchFeishuCard=patchFeishuCard,clock=new Date()){
 if(!config)return {updated:0,unchanged:0,failed:0};
 const now=clock.toISOString(),oldest=new Date(clock.getTime()-14*86400000).toISOString();let updated=0,unchanged=0,failed=0;
 const predicate=`account_group_id=? AND source_type='task' AND message_id<>'' AND card_app_id=? AND card_tenant_key=? AND card_sent_at>? AND status IN ('sent','skipped') AND (lease_until='' OR lease_until<?) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=feishu_notification_outbox.account_group_id)`;
 const args=[config.groupId,config.appId,config.tenantKey,oldest,now];
 const rows=(await db.prepare(`SELECT * FROM feishu_notification_outbox WHERE ${predicate} ORDER BY card_checked_at,id LIMIT 12`).bind(...args).all<CardReceipt>()).results;
 for(let offset=0;offset<rows.length;offset+=4)await Promise.all(rows.slice(offset,offset+4).map(async row=>{
  const lease=crypto.randomUUID();
  const claimed=await db.prepare(`UPDATE feishu_notification_outbox SET lease_token=?,lease_until=? WHERE id=? AND ${predicate} RETURNING *`).bind(lease,new Date(clock.getTime()+120000).toISOString(),row.id,...args).first<CardReceipt>();
  if(!claimed)return;
  let targetHash=claimed.card_target_hash,sourceChanged=false;
  try{
   let card=await currentTaskCard(db,claimed,config);targetHash=await feishuCardHash(card);
   const sameTarget=targetHash===claimed.card_target_hash;
   if(targetHash===claimed.card_hash&&!claimed.card_error){
    // A failed PATCH may have reached Feishu. When an error exists, overwrite even
    // a matching local hash so reverting an edit also restores the remote content.
    await db.prepare("UPDATE feishu_notification_outbox SET card_target_hash=card_hash,card_error='',card_attempts=0,card_retry_at='' WHERE account_group_id=? AND id=? AND lease_token=?").bind(config.groupId,row.id,lease).run();
    unchanged++;return;
   }
   if(sameTarget&&(claimed.card_attempts>=5||claimed.card_retry_at>now)){unchanged++;return;}
   // A slow response can arrive after a completion callback or an access change. Re-read
   // under the same lease and correct that original message immediately, with bounded I/O.
   for(let pass=0;pass<2;pass++){
    await patch(claimed.message_id,card,config);
    await db.prepare("UPDATE feishu_notification_outbox SET card_hash=?,card_target_hash=?,card_error='',card_attempts=0,card_retry_at='' WHERE account_group_id=? AND id=? AND lease_token=?").bind(targetHash,targetHash,config.groupId,row.id,lease).run();
    const latest=await currentTaskCard(db,claimed,config),latestHash=await feishuCardHash(latest);
    sourceChanged=latestHash!==targetHash;
    if(!sourceChanged)break;
    card=latest;targetHash=latestHash;
   }
   if(sourceChanged)await db.prepare("UPDATE feishu_notification_outbox SET card_target_hash=? WHERE account_group_id=? AND id=? AND lease_token=?").bind(targetHash,config.groupId,row.id,lease).run();
   updated++;
  }catch(error){
   const attempts=targetHash===claimed.card_target_hash?claimed.card_attempts+1:1;
   const retryable=!(error instanceof FeishuError)||error.retryable;
   await db.prepare("UPDATE feishu_notification_outbox SET card_target_hash=?,card_error=?,card_attempts=?,card_retry_at=? WHERE account_group_id=? AND id=? AND lease_token=?").bind(targetHash,error instanceof FeishuError?error.code:"TRANSIENT_FAILURE",retryable?attempts:5,new Date(clock.getTime()+Math.min(600000,60000*2**attempts)).toISOString(),config.groupId,row.id,lease).run();failed++;
  }finally{
   await db.prepare("UPDATE feishu_notification_outbox SET card_checked_at=?,lease_token='',lease_until='' WHERE account_group_id=? AND id=? AND lease_token=?").bind(sourceChanged?"":now,config.groupId,row.id,lease).run();
  }
 }));
 return {updated,unchanged,failed};
}
