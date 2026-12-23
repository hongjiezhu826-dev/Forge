import { feishuActors, feishuProjectMembers } from "./feishuAccess";
import { bindFeishuProjectGroup } from './feishuProjectGroups';
import { tenantTransactionCheck } from "./tenantTransactions";
import { buildFeishuCard, replyFeishuCard, sendFeishuCard, type FeishuConfig, type FeishuReplyContent } from "../lib/server/feishuClient";
import { DomainError } from "../lib/server/httpErrors";
import { probationBotQuery } from "./probationBotIdentity";
import { isProbationQuery, probationFeishuSender } from "./probationFeishuCallbacks";
import { resolveFeishuActorScope } from "./feishuActorScope";
import { completeFeishuTask, claimFeishuTask } from "./feishuTaskActions";
import { ordinaryTaskPredicate } from "../lib/feishu/taskPolicy";
import { isFeishuNotificationMuted } from "./feishuNotificationMute";
type Unknown=Record<string,unknown>;
function asString(value:unknown):string{return typeof value==="string"?value:"";}
function asObject(value:unknown):Unknown{return value&&typeof value==="object"&&!Array.isArray(value)?value as Unknown:{};}
const ordinaryTask=ordinaryTaskPredicate.replace(/\ba\./g,'forge_action_items.');
/**
 * Feishu redelivers the same message under a fresh event id, so a create command must not be keyed
 * on the delivery. Deriving the task id from the message id makes the insert itself the guard: the
 * same instruction can only ever produce one row, and a redelivery can look the row up again.
 */
async function stableTaskId(messageId:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("forge-feishu-task:"+messageId));
 return "ai_"+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("").slice(0,16);
}

export type CardCallbackOutcome={kind:"ignored"}|{kind:"challenge";challenge:string}|{kind:"toast";type:"success"|"error";content:string;card?:ReturnType<typeof buildFeishuCard> | import("../features/weeklyReports/cards").WeeklyCard | import("../lib/recruitment/interviewEvaluationCards").InterviewEvaluationCard};
/** Handles Feishu message-card button callbacks (卡片请求网址). */
export async function handleFeishuCardCallback(db:D1Database,expectedToken:string|null,payload:unknown,clock=new Date(),config?:FeishuConfig|null):Promise<CardCallbackOutcome>{
 const body=asObject(payload);
 // URL verification only proves that the address belongs to this app, and newer Feishu apps
 // no longer expose a verification token at all, so the challenge is answered without one.
 if(body.type==="url_verification"){
  const challenge=asString(body.challenge);
  return challenge?{kind:"challenge",challenge}:{kind:"ignored"};
 }
 const event=asObject(body.event);
 const token=asString(body.token)||asString(asObject(body.header).token)||asString(asObject(event.header).token);
 // Business actions require an authenticated callback source and an active account binding.
 if(!expectedToken||token!==expectedToken)return {kind:"ignored"};
 const value=asObject(asObject(body.action).value||asObject(event.action).value);
 const openId=asString(asObject(body.operator).open_id)||asString(asObject(asObject(body.operator).operator_id).open_id)||asString(asObject(asObject(event.operator).operator_id).open_id)||asString(asObject(event.operator).open_id);
 if(typeof value.task!=="string"||!/^[A-Za-z0-9_-]{1,64}$/u.test(value.task))return {kind:"ignored"};
 const group=config?.groupId??'ag_example';
 if(value.group!==undefined&&value.group!==group)return {kind:"ignored"};
 const actor=(await feishuActors(db,group,config)).find(a=>a.open_id===openId);
 if(!actor)return {kind:"toast",type:"error",content:"请先在本站个人中心绑定飞书账号。"};
 const taskProject=await db.prepare("SELECT project_id FROM forge_action_items WHERE account_group_id=? AND id=? AND deleted_at=''").bind(group,value.task).first<{project_id:string}>();
 if(taskProject?.project_id&&!(await feishuProjectMembers(db,group,taskProject.project_id,config)).some(a=>a.open_id===openId))return {kind:"toast",type:"error",content:"您已无权操作此项目。"};
 try{
  if(value.key==="task-complete"){
   const ordinary=await db.prepare(`SELECT 1 FROM forge_action_items WHERE account_group_id=? AND id=? AND deleted_at='' AND ${ordinaryTask}`).bind(group,value.task).first();
   if(!ordinary)return {kind:"toast",type:"error",content:"此事项请回本站处理。",...(config?{card:buildFeishuCard({title:"FORGE · 回站处理",detail:"请打开本站按业务流程处理此事项。",path:"/today",actions:[]},config)}:{})};
   const current=config?await resolveFeishuActorScope(db,config,openId):null;
   if(!current||!config)return {kind:"toast",type:"error",content:"任务不存在、已完成或已改派。"};
   await completeFeishuTask(db,config,current,{taskId:value.task});
   const now=clock.toISOString();
   await db.prepare(`UPDATE feishu_notification_outbox SET status='skipped',error_code='TASK_COMPLETED_VIA_CARD',updated_at=?
    WHERE account_group_id=? AND source_type='task' AND source_id=? AND status IN ('pending','sending')`).bind(now,group,value.task).run();
   return {kind:"toast",type:"success",content:"已标记完成。",...(config?{card:buildFeishuCard({title:"FORGE · 待办已完成",detail:"该待办已标记完成，可回本站查看记录。",path:"/today",actions:[]},config)}:{})};
  }
  if(value.key==="task-claim"){
   const ordinary=await db.prepare(`SELECT 1 FROM forge_action_items WHERE account_group_id=? AND id=? AND deleted_at='' AND ${ordinaryTask}`).bind(group,value.task).first();
   if(!ordinary)return {kind:"toast",type:"error",content:"此事项请回本站处理。",...(config?{card:buildFeishuCard({title:"FORGE · 回站处理",detail:"请打开本站按业务流程处理此事项。",path:"/today",actions:[]},config)}:{})};
   const current=config?await resolveFeishuActorScope(db,config,openId):null;
   if(!current||!config)return {kind:"toast",type:"error",content:"任务不存在、已完成或已改派。"};
   await claimFeishuTask(db,config,current,{taskId:value.task});
   return {kind:"toast",type:"success",content:"已认领。",...(config?{card:buildFeishuCard({title:"FORGE · 待办已认领",detail:"负责人："+current.scope.actorUsername,path:"/today",actions:[{text:"标记完成",value:{key:"task-complete",task:value.task,group}}]},config)}:{})};
  }
  return {kind:"ignored"};
 }catch{
  return {kind:"toast",type:"error",content:"暂时无法处理，请到本站操作。"};
 }
}

export type EventCallbackOutcome={kind:"ignored"}|{kind:"challenge";challenge:string}|{kind:"handled"}|{kind:"retry"};
/** Handles Feishu event subscription callbacks: URL verification and P2P bot commands (待办). */
async function processFeishuEvent(db:D1Database,expectedToken:string|null,config:FeishuConfig|null,payload:unknown,reply?:(messageId:string,input:FeishuReplyContent)=>Promise<unknown>,dm?:(input:{openId:string;uuid:string;title:string;detail:string;path:string})=>Promise<{messageId:string}>,clock=new Date()):Promise<EventCallbackOutcome>{
 const send=reply??((messageId:string,input:FeishuReplyContent)=>replyFeishuCard(messageId,input,config!));
 const sendDm=dm??((input)=>sendFeishuCard(input,config!));
 const body=asObject(payload);
 // URL verification only proves that the address belongs to this app, and newer Feishu apps
 // no longer expose a verification token at all, so the challenge is answered without one.
 if(body.type==="url_verification"){
  const challenge=asString(body.challenge);
  return challenge?{kind:"challenge",challenge}:{kind:"ignored"};
 }
 const header=asObject(body.header);
 if(!expectedToken||asString(header.token)!==expectedToken)return {kind:"ignored"};
 if(asString(header.event_type)!=="im.message.receive_v1")return {kind:"handled"};
 const eventId=asString(header.event_id);
 if(!eventId)return {kind:"ignored"};
 // Event receipts deduplicate one delivery and expire after 30 days; message receipts ("msg:" rows,
 // written by create commands) are the durable "this instruction already ran" record and survive.
 const receipt=await db.prepare("INSERT INTO feishu_event_receipts(id,created_at) VALUES (?,?) ON CONFLICT DO NOTHING RETURNING id").bind("evt:"+eventId,clock.toISOString()).first();
 if(!receipt)return {kind:"handled"};
 await db.prepare("DELETE FROM feishu_event_receipts WHERE id LIKE 'evt:%' AND created_at<?").bind(new Date(clock.getTime()-30*86400000).toISOString()).run();
 const event=asObject(body.event),message=asObject(event.message);
 const chatType=asString(message.chat_type);
 if(asString(message.message_type)!=="text"||!chatType)return {kind:"handled"};
 let text="";
 // Groups deliver @-mentions as placeholders ("@_user_1 待办"); strip them so @机器人 指令 still matches.
 try{text=asString(asObject(JSON.parse(asString(message.content)||"{}")).text).replace(/@_user_\d+/g,"").replace(/@_all/g,"").trim();}catch{return {kind:"handled"};}
 const messageId=asString(message.message_id);
 if(!messageId||!config)return {kind:"handled"};
 const sender=asObject(event.sender), ids=asObject(sender.sender_id), openId=asString(ids.open_id);
 const shanghai=(iso:string)=>new Date(iso).toLocaleDateString("en-CA",{timeZone:"Asia/Shanghai"});
 async function replyCard(title:string,detail:string,path:string,items?:FeishuReplyContent["items"]):Promise<EventCallbackOutcome>{
  try{await send(messageId,{title,detail,path,...(items?{items}:{})});return {kind:"handled"};}
  catch{await db.prepare("DELETE FROM feishu_event_receipts WHERE id=?").bind("evt:"+eventId).run();return {kind:"retry"};}
 }
 if(isProbationQuery(text)){
  if(header.app_id!==config.appId || header.tenant_key!==config.tenantKey || sender.sender_type!=="user"
    || (sender.tenant_key!==undefined && sender.tenant_key!==config.tenantKey))return {kind:"handled"};
  if(chatType!=="p2p")return {kind:"handled"};
  const identity=probationFeishuSender(ids);
  if(!identity)return {kind:"handled"};
  try{
   const result=await probationBotQuery(db,config,identity.openId,identity);
   return replyCard("我的试用期待办",result.message,"/probation",result.items);
  }catch(error){
   if(error instanceof DomainError && error.status===403)return replyCard("我的试用期待办",error.publicMessage,"/probation");
   throw error;
  }
 }
 const actor=(await feishuActors(db,config.groupId,config)).find(a=>a.open_id===openId);
 if(!actor)return replyCard("FORGE · 账号连接","请先在本站个人中心绑定有效的飞书账号。","/profile");
 if(chatType==="group"){
  const chatId=asString(message.chat_id);
  if(text.startsWith("绑定项目")){
   const projectName=text.replace(/^绑定项目\s*/,"").trim().slice(0,120);
   if(!chatId||!projectName)return replyCard("FORGE · 绑定项目","请这样发：绑定项目 项目名（项目名要和本站完全一致）。","/projects");
   const result=await bindFeishuProjectGroup(db,config,openId,chatId,projectName,messageId,clock);
   if('error' in result)return replyCard("FORGE · 绑定项目",result.error!,"/projects");
   return replyCard("FORGE · 绑定项目",result.duplicate?"这条绑定指令已处理，没有重复更改绑定。":"本群已绑定到项目《"+result.project.name+"》。项目动态和群内指令共用此绑定。","/projects?id="+encodeURIComponent(result.project.id));
  }
  if(!text.startsWith("绑定项目")){
   const linked=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(linked&&!(await feishuProjectMembers(db,config.groupId,linked.project_id,config)).some(a=>a.open_id===openId))return replyCard("FORGE · 项目权限","您不是该项目的有效成员。","/projects");
  }
  if(text.startsWith("待办")){
   const chatProject=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(!chatProject)return replyCard("FORGE · 项目待办","本群还没有绑定项目。请让项目负责人在群里发「绑定项目 项目名」。","/projects");
   const project=await db.prepare("SELECT id,name FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at=''").bind(config.groupId,chatProject.project_id).first<{id:string;name:string}>();
   if(!project)return replyCard("FORGE · 项目待办","本群绑定的项目已不存在，请重新绑定。","/projects");
   const tasks=(await db.prepare(`SELECT a.title,a.assigned_to,a.due_at FROM forge_action_items a
    WHERE a.account_group_id=? AND a.project_id=? AND a.deleted_at='' AND a.status IN ('pending','rejected') ORDER BY a.due_at LIMIT 8`).bind(config.groupId,project.id).all<{title:string;assigned_to:string;due_at:string}>()).results;
   const detail=tasks.length?tasks.map((task,index)=>`${index+1}. ${task.title}（${task.assigned_to||"未指派"}${task.due_at?" · 截止 "+shanghai(task.due_at):""}）`).join("\n"):"该项目当前没有待办事项。";
   return replyCard("FORGE · "+project.name+" 待办",detail,"/projects?id="+encodeURIComponent(project.id));
  }
  if(text.startsWith("新建待办")){
   const chatProject=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(!chatProject)return replyCard("FORGE · 新建待办","本群还没有绑定项目。请让项目负责人先发「绑定项目 项目名」。","/projects");
   const manager=await db.prepare(`SELECT u.username AS username FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
    WHERE b.account_group_id=? AND b.open_id=? AND b.enabled=1 AND u.status='active'
     AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(u.username) AND m.status='active' AND m.project_role IN ('sponsor','pm','pmo')))`).bind(config.groupId,openId,config.groupId,chatProject.project_id).first<{username:string}>();
   if(!manager)return replyCard("FORGE · 新建待办","只有项目负责人（sponsor/pm/pmo）或站点负责人才能新建待办。","/projects");
   const body2=text.replace(/^新建待办\s*/,"").trim();
   const assignMatch=body2.match(/负责人[：: ]?\s*(\S+)/);
   const dueMatch=body2.match(/截止[：: ]?\s*(\S+)/);
   const title=body2.replace(/负责人[：: ]?\s*\S+/,"").replace(/截止[：: ]?\s*\S+/,"").trim().slice(0,200);
   if(!title)return replyCard("FORGE · 新建待办","请这样发：新建待办 任务标题 负责人张三 截止2026-09-30（负责人/截止可选）。","/projects");
   const path="/projects?id="+encodeURIComponent(chatProject.project_id);
   const taskId=await stableTaskId(messageId);
   const claimed=await db.prepare("SELECT id FROM feishu_event_receipts WHERE id=?").bind("msg:"+messageId).first();
   if(claimed){
    const existing=await db.prepare("SELECT title,deleted_at FROM forge_action_items WHERE account_group_id=? AND id=?").bind(config.groupId,taskId).first<{title:string;deleted_at:string}>();
    if(existing&&!existing.deleted_at)return replyCard("FORGE · 新建待办","这条指令已经执行过了，待办《"+existing.title+"》就在项目里，没有重复创建。",path);
    return replyCard("FORGE · 新建待办","这条指令已经执行过了，它创建的待办已删除，不会再重复创建。",path);
   }
   const matched=assignMatch?await db.prepare("SELECT username FROM forge_users WHERE status='active' AND lower(username)=lower(?) LIMIT 1").bind(assignMatch[1]).first<{username:string}>():null;
   const assignee=matched?matched.username:"";
   if(assignMatch&&(!matched||!(await feishuProjectMembers(db,config.groupId,chatProject.project_id,config)).some(a=>a.username===assignee)))return replyCard("FORGE · 新建待办","负责人须为已绑定飞书的有效项目成员，请填写本站账号。",path);
   if(dueMatch&&(!/^\d{4}-\d{2}-\d{2}$/.test(dueMatch[1])||Number.isNaN(Date.parse(dueMatch[1]))||new Date(dueMatch[1]).toISOString().slice(0,10)!==dueMatch[1]))return replyCard("FORGE · 新建待办","请填写有效截止日期，使用 YYYY-MM-DD 格式。",path);
   const now=clock.toISOString();
   await db.batch([
    db.prepare(`INSERT INTO forge_action_items(account_group_id,id,project_id,created_by,assigned_to,item_type,title,due_at,status,created_at,updated_at,version,deleted_at)
     SELECT ?,?,?,?,?, 'task',?,?,?,?,?,1,'' WHERE NOT EXISTS(SELECT 1 FROM feishu_event_receipts WHERE id=?)
     ON CONFLICT DO NOTHING`).bind(config.groupId,taskId,chatProject.project_id,manager.username,assignee,title,dueMatch?dueMatch[1]+"T15:59:59.000Z":"",'pending',now,now,"msg:"+messageId),
    // Only the delivery that inserted the task advances the project. A concurrent duplicate already has a receipt.
    db.prepare("UPDATE project_hubs SET version=version+1,updated_at=? WHERE changes()=1 AND account_group_id=? AND id=? AND deleted_at=''")
     .bind(now,config.groupId,chatProject.project_id),
    tenantTransactionCheck(db,"changes()=1 OR EXISTS(SELECT 1 FROM feishu_event_receipts WHERE id=?)","msg:"+messageId),
    db.prepare("INSERT INTO feishu_event_receipts(id,created_at) VALUES (?,?) ON CONFLICT DO NOTHING").bind("msg:"+messageId,now),
   ]);
   return replyCard("FORGE · 新建待办","已创建待办《"+title+"》"+(assignee?"，负责人 "+assignee:"（未指派，成员可认领）")+(dueMatch?"，截止 "+dueMatch[1]:""),path);
  }
  if(text.startsWith("催办")){
   const chatProject=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(!chatProject)return replyCard("FORGE · 催办","本群还没有绑定项目。","/projects");
   const manager=await db.prepare(`SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
    WHERE b.account_group_id=? AND b.open_id=? AND b.enabled=1 AND u.status='active'
     AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(u.username) AND m.status='active' AND m.project_role IN ('sponsor','pm','pmo')))`).bind(config.groupId,openId,config.groupId,chatProject.project_id).first();
   if(!manager)return replyCard("FORGE · 催办","只有项目负责人或站点负责人才能催办。","/projects");
   const path="/projects?id="+encodeURIComponent(chatProject.project_id);
   // Nudging is an outbound side effect: a redelivered command must not page the team twice.
   const claimed=await db.prepare("INSERT INTO feishu_event_receipts(id,created_at) VALUES (?,?) ON CONFLICT DO NOTHING RETURNING id").bind("msg:"+messageId,clock.toISOString()).first();
   if(!claimed)return replyCard("FORGE · 催办","这条催办指令已经执行过了，没有重复发送私信。",path);
   const now=clock.toISOString();
   const overdue=(await db.prepare(`SELECT a.id,a.title,a.assigned_to FROM forge_action_items a
    WHERE a.account_group_id=? AND a.project_id=? AND a.deleted_at='' AND a.status IN ('pending','rejected')
     AND a.assigned_to<>'' AND a.due_at<>'' AND a.due_at<? ORDER BY a.due_at LIMIT 20`).bind(config.groupId,chatProject.project_id,now).all<{id:string;title:string;assigned_to:string}>()).results;
   let nudged=0;
   for(const task of overdue){
    const target=await db.prepare(`SELECT b.open_id FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
     WHERE b.account_group_id=? AND b.enabled=1 AND u.status='active' AND lower(u.username)=lower(?) LIMIT 1`).bind(config.groupId,task.assigned_to).first<{open_id:string}>();
    if(target&&!await isFeishuNotificationMuted(db,config.groupId,{openId:target.open_id}))try{await sendDm({openId:target.open_id,uuid:await stableTaskId(messageId+":"+task.id),title:"FORGE · 催办",detail:"待办《"+task.title+"》已逾期，请尽快处理。",path:"/today"});nudged++;}catch{}
   }
   return replyCard("FORGE · 催办",nudged?("已向 "+nudged+" 位同事发送催办私信。"):"当前没有逾期的待办，无需催办。",path);
  }
  if(text.startsWith("进度")){
   const chatProject=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(!chatProject)return replyCard("FORGE · 进度","本群还没有绑定项目。","/projects");
   const stats=(await db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS done FROM forge_action_items
    WHERE account_group_id=? AND project_id=? AND deleted_at=''`).bind(config.groupId,chatProject.project_id).first<{total:number;done:number}>());
   const total=stats?.total??0, done=stats?.done??0;
   const pct=total?Math.round(done/total*100):0;
   return replyCard("FORGE · 进度","项目待办 "+done+"/"+total+" 已完成，完成率 "+pct+"%。","/projects?id="+encodeURIComponent(chatProject.project_id));
  }
  if(text.startsWith("认领")){
   const chatProject=await db.prepare("SELECT project_id FROM feishu_chat_projects WHERE account_group_id=? AND chat_id=? AND enabled=1").bind(config.groupId,chatId).first<{project_id:string}>();
   if(!chatProject)return replyCard("FORGE · 认领","本群还没有绑定项目。","/projects");
   const member=await db.prepare(`SELECT u.username AS username FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
    WHERE b.account_group_id=? AND b.open_id=? AND b.enabled=1 AND u.status='active'
     AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(u.username) AND m.status='active'))`).bind(config.groupId,openId,config.groupId,chatProject.project_id).first<{username:string}>();
   if(!member)return replyCard("FORGE · 认领","只有本项目成员才能认领任务。","/projects");
   const kw=text.replace(/^认领\s*/,"").trim();
   const like=kw?"%"+kw+"%":"%";
   const candidates=(await db.prepare(`SELECT id,title FROM forge_action_items WHERE account_group_id=? AND project_id=? AND deleted_at='' AND status IN ('pending','rejected') AND assigned_to='' AND ${ordinaryTask} AND lower(assigned_to)<>lower(?) AND (?='%' OR lower(title) LIKE ?) ORDER BY due_at LIMIT 10`).bind(config.groupId,chatProject.project_id,member.username,like,like).all<{id:string;title:string}>()).results;
   if(!candidates.length)return replyCard("FORGE · 认领","没有未指派的待办任务。","/projects?id="+encodeURIComponent(chatProject.project_id));
   if(candidates.length>1)return replyCard("FORGE · 认领","匹配到 "+candidates.length+" 个任务，请补充关键词，例如：认领 整理花名册。","/projects?id="+encodeURIComponent(chatProject.project_id));
   const pick=candidates[0];
   const current=await resolveFeishuActorScope(db,config,openId);
   if(!current)return replyCard("FORGE · 认领","账号绑定已失效，请回本站检查。","/profile");
   try{await claimFeishuTask(db,config,current,{taskId:pick.id});}
   catch{return replyCard("FORGE · 认领","任务已变更，请刷新后重试。","/projects?id="+encodeURIComponent(chatProject.project_id));}
   return replyCard("FORGE · 认领","已认领《"+pick.title+"》，任务归你啦。","/projects?id="+encodeURIComponent(chatProject.project_id));
  }
  return {kind:"handled"};
 }
 if(chatType!=="p2p")return {kind:"handled"};
 if(!text.startsWith("待办")){
  // A private message must never be met with silence: a hint beats a silent drop.
  return replyCard("FORGE · 助手","发「待办」查看我的待办，发「我的试用期待办」查看试用期事项。项目群里可以发「进度」查看完成率。","/today");
 }
 const binding=await db.prepare(`SELECT u.username FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
  WHERE b.account_group_id=? AND b.open_id=? AND b.enabled=1 AND u.status='active'`).bind(config.groupId,openId).first<{username:string}>();
 if(!binding)return replyCard("FORGE · 我的待办","请先在本站个人中心绑定飞书账号，我才能看到你的待办。","/profile");
 const candidates=(await db.prepare(`SELECT title,due_at,project_id FROM forge_action_items
  WHERE account_group_id=? AND lower(assigned_to)=lower(?) AND deleted_at='' AND status IN ('pending','rejected')
  AND (snoozed_until='' OR snoozed_until<=?) ORDER BY due_at,created_at`).bind(config.groupId,binding.username,clock.toISOString()).all<{title:string;due_at:string;project_id:string}>()).results;
 const tasks:typeof candidates=[];
 const accessible=new Map<string,boolean>();
 for(const task of candidates){
  if(task.project_id&&!accessible.has(task.project_id))accessible.set(task.project_id,(await feishuProjectMembers(db,config.groupId,task.project_id,config)).some(a=>a.open_id===openId));
  if(!task.project_id||accessible.get(task.project_id))tasks.push(task);
  if(tasks.length===5)break;
 }
 const detail=tasks.length?tasks.map((task,index)=>`${index+1}. ${task.title}${task.due_at?"（截止 "+shanghai(task.due_at)+"）":""}`).join("\n"):"当前没有待办事项。";
 return replyCard("FORGE · 我的待办",detail,"/today");
}

export type AnyCallbackOutcome=CardCallbackOutcome|EventCallbackOutcome;
/**
 * Feishu's console exposes a single callback address, so a card action can arrive on the event URL
 * and an event can arrive on the card URL. Dispatching on the payload shape rather than on the path
 * keeps a click from being silently dropped just because it came in through the other door.
 */
export async function handleFeishuAnyCallback(db:D1Database,expectedToken:string|null,config:FeishuConfig|null,payload:unknown,reply?:(messageId:string,input:FeishuReplyContent)=>Promise<unknown>,dm?:(input:{openId:string;uuid:string;title:string;detail:string;path:string})=>Promise<{messageId:string}>,clock=new Date()):Promise<AnyCallbackOutcome>{
 const card=await handleFeishuCardCallback(db,expectedToken,payload,clock,config);
 if(card.kind!=="ignored")return card;
 const event=await handleFeishuEvent(db,expectedToken,config,payload,reply,dm,clock);
 if(event.kind!=="ignored")return event;
 return {kind:"ignored"};
}

export async function handleFeishuEvent(...args:Parameters<typeof processFeishuEvent>):Promise<EventCallbackOutcome>{
 try{return await processFeishuEvent(...args);}catch{
  const body=asObject(args[3]),header=asObject(body.header);
  if(args[1]&&header.token===args[1]&&typeof header.event_id==="string")await args[0].prepare("DELETE FROM feishu_event_receipts WHERE id=?").bind("evt:"+header.event_id).run();
  return {kind:"retry"};
 }
}
