import type {ProjectActor} from './projectTenancy';
import {projectAccessPredicate,projectScope} from './projectTenancy';
import type {TenantScope} from './accountGroupTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {lifecycleLabels} from '../lib/projects/collaboration';
import {prepareTenantUserSummaryInvalidation} from './userSummaryInvalidation';
import {readFeishuProjectGroups} from './feishuProjectGroups';
import {hasOwnerPermissions} from '../app/auth/roles';

function str(v:unknown,max=160){if(typeof v!=='string'||!v.trim()||v.length>max)throw expectedHttpError('invalid_request');return v.trim();}
async function access(db:D1Database,actor:ProjectActor,projectId:string){
 const scope=await projectScope(db,actor.username,actor.accountGroup,actor.role),read=projectAccessPredicate(scope),manage=projectAccessPredicate(scope,true);
 const row=await db.prepare(`SELECT p.lifecycle,p.version,(${manage.sql}) AS manager FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${read.sql}`).bind(...manage.bindings,scope.accountGroupId,projectId,...read.bindings).first<{lifecycle:string;version:number;manager:number}>();
 if(!row)throw expectedHttpError('resource_not_found');return {scope,row};
}
export const eligibleProjectMemberSql=`SELECT m.username FROM project_members m JOIN forge_users u ON lower(u.username)=lower(m.username)
 WHERE m.account_group_id=? AND m.project_id=? AND m.status='active' AND u.status='active'
 AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships g WHERE g.account_group_id=m.account_group_id AND g.user_id=u.id AND g.status='active' AND g.role<>'visitor'))
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`;
function targetPredicate(scope:TenantScope,projectId:string,type:string,id:string){
 if(type==='task')return {sql:`EXISTS(SELECT 1 FROM forge_action_items WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='')`,args:[scope.accountGroupId,projectId,id]};
 if(type==='milestone')return {sql:`EXISTS(SELECT 1 FROM project_hubs p,json_each(p.payload,'$.milestones') m WHERE p.account_group_id=? AND p.id=? AND json_extract(m.value,'$.id')=?)`,args:[scope.accountGroupId,projectId,id]};
 throw expectedHttpError('invalid_request');
}
export async function collaborationRead(db:D1Database,actor:ProjectActor,projectId:string,targetType='',targetId=''){
 const {scope,row}=await access(db,actor,projectId);
 const comments=targetType&&targetId?(await db.prepare(`SELECT id,target_type AS targetType,target_id AS targetId,author,content,mentions_json AS mentionsJson,created_at AS createdAt FROM project_comments WHERE account_group_id=? AND project_id=? AND target_type=? AND target_id=? ORDER BY created_at,id LIMIT 500`).bind(scope.accountGroupId,projectId,targetType,targetId).all()).results:[];
 const members=(await db.prepare(eligibleProjectMemberSql).bind(scope.accountGroupId,projectId).all<{username:string}>()).results;
 const canComment=Boolean(row.manager)||Boolean(await db.prepare(`SELECT 1 FROM project_members WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?) AND status='active' AND project_role<>'viewer'`).bind(scope.accountGroupId,projectId,scope.actorUsername).first());
 const subscriptions=(await db.prepare('SELECT event_type FROM project_subscriptions WHERE account_group_id=? AND project_id=? AND username=?').bind(scope.accountGroupId,projectId,scope.actorUsername).all<{event_type:string}>()).results.map(r=>r.event_type);
 const settings=await db.prepare('SELECT enabled,days_json,overdue,revision FROM project_collaboration_settings WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,projectId).first<{enabled:number;days_json:string;overdue:number;revision:number}>();
 const groupWebhook=await db.prepare('SELECT webhook_url,enabled FROM feishu_project_webhooks WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,projectId).first<{webhook_url:string;enabled:number}>();
 const groupBindings=(await readFeishuProjectGroups(db,scope.accountGroupId,projectId)).map(binding=>({chatId:binding.chatId,enabled:Boolean(binding.enabled),notificationsEnabled:Boolean(binding.notificationsEnabled),revision:binding.revision}));
 const groupSync=await db.prepare(`SELECT coalesce(sum(CASE WHEN q.status IN ('pending','sending') THEN 1 ELSE 0 END),0) AS pending,
  coalesce(sum(CASE WHEN q.status='failed' THEN 1 ELSE 0 END),0) AS failed,max(CASE WHEN q.status='sent' THEN q.updated_at ELSE NULL END) AS lastSuccessAt
  FROM feishu_group_outbox q JOIN project_collaboration_events e ON e.account_group_id=q.account_group_id AND e.id=q.source_id
  WHERE q.account_group_id=? AND e.project_id=?`).bind(scope.accountGroupId,projectId).first<{pending:number;failed:number;lastSuccessAt:string|null}>();
 // The webhook URL is a write credential: only managers see it in full.
 return {comments,members,subscriptions,canComment,settings:{enabled:settings?Boolean(settings.enabled):true,days:settings?JSON.parse(settings.days_json) as number[]:[2,1,0],overdue:settings?Boolean(settings.overdue):true,revision:settings?.revision??0},groupBindings,groupSync,groupWebhook:{configured:Boolean(groupWebhook),url:row.manager?groupWebhook?.webhook_url??'':'',enabled:groupWebhook?Boolean(groupWebhook.enabled):true},canManage:Boolean(row.manager),readOnly:row.lifecycle==='archived'};
}
export async function collaborationWrite(db:D1Database,actor:ProjectActor,input:Record<string,unknown>){
 const projectId=str(input.projectId),{scope,row}=await access(db,actor,projectId),now=new Date().toISOString();
 const managing=input.action==='lifecycle'||input.action==='settings'||input.action==='groupwebhook'||input.action==='groupunbind';
 if(managing&&!row.manager)throw expectedHttpError('access_denied');
 if(row.lifecycle==='archived'&&!['lifecycle','subscription'].includes(String(input.action)))throw expectedHttpError('access_denied');
 const predicate=projectAccessPredicate(scope,managing);
 const check=tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${predicate.sql} ${['lifecycle','subscription'].includes(String(input.action))?'':"AND p.lifecycle<>'archived'"})`,scope.accountGroupId,projectId,...predicate.bindings);
 if(input.action==='lifecycle'){
  const state=str(input.lifecycle);if(!(state in lifecycleLabels)||!Number.isInteger(input.expectedVersion))throw expectedHttpError('invalid_request');
  if(row.version!==input.expectedVersion)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[db.prepare('UPDATE project_hubs SET lifecycle=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?').bind(state,now,scope.accountGroupId,projectId,input.expectedVersion),await prepareTenantUserSummaryInvalidation(db,scope,{projectIds:[projectId],includePrivileged:true})],{checks:[check],requiredChanges:[0]});
 }else if(input.action==='settings'){
  if(!Array.isArray(input.days)||input.days.length>10||input.days.some(d=>!Number.isInteger(d)||d<0||d>30)||typeof input.enabled!=='boolean'||typeof input.overdue!=='boolean'||!Number.isInteger(input.revision))throw expectedHttpError('invalid_request');
  await runTenantTransaction(db,scope,[db.prepare(`INSERT INTO project_collaboration_settings(account_group_id,project_id,enabled,days_json,overdue,revision) SELECT ?,?,?,?,?,1 WHERE ?=0 ON CONFLICT(account_group_id,project_id) DO NOTHING`).bind(scope.accountGroupId,projectId,Number(input.enabled),JSON.stringify([...new Set(input.days)]),Number(input.overdue),input.revision),...(Number(input.revision)>0?[db.prepare(`UPDATE project_collaboration_settings SET enabled=?,days_json=?,overdue=?,revision=revision+1 WHERE account_group_id=? AND project_id=? AND revision=?`).bind(Number(input.enabled),JSON.stringify([...new Set(input.days)]),Number(input.overdue),scope.accountGroupId,projectId,input.revision)]:[])],{checks:[check],requiredChanges:[Number(input.revision)>0?1:0]});
 }else if(input.action==='groupunbind'){
  const chatId=str(input.chatId);if(!Number.isInteger(input.revision))throw expectedHttpError('invalid_request');
  await runTenantTransaction(db,scope,[db.prepare(`UPDATE feishu_chat_projects SET enabled=0,notifications_enabled=0,revision=revision+1,updated_at=?
    WHERE account_group_id=? AND project_id=? AND chat_id=? AND enabled=1 AND revision=?`).bind(now,scope.accountGroupId,projectId,chatId,input.revision)],{checks:[check],requiredChanges:[0]});
 }else if(input.action==='groupwebhook'){
  const url=typeof input.url==='string'?input.url.trim().slice(0,400):'';
  const secret=typeof input.secret==='string'?input.secret.trim().slice(0,120):'';
  if(typeof input.enabled!=='boolean')throw expectedHttpError('invalid_request');
  if(url&&!/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]{8,128}$/u.test(url))throw expectedHttpError('invalid_request');
  const statements=url
   ?[db.prepare(`INSERT INTO feishu_project_webhooks(account_group_id,project_id,webhook_url,secret,enabled,created_at,updated_at) VALUES (?,?,?,?,1,?,?)
      ON CONFLICT(account_group_id,project_id) DO UPDATE SET webhook_url=excluded.webhook_url,secret=excluded.secret,enabled=excluded.enabled,updated_at=excluded.updated_at`).bind(scope.accountGroupId,projectId,url,secret,now,now)]
   :[db.prepare('DELETE FROM feishu_project_webhooks WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,projectId)];
  if(url&&!input.enabled)statements.push(db.prepare('UPDATE feishu_project_webhooks SET enabled=0,updated_at=? WHERE account_group_id=? AND project_id=?').bind(now,scope.accountGroupId,projectId));
  await runTenantTransaction(db,scope,statements,{checks:[check],requiredChanges:url?[0]:[]});
 }else if(input.action==='subscription'){
  if(!Array.isArray(input.events)||input.events.length>3||input.events.some(e=>!['member','submission','acceptance'].includes(e)))throw expectedHttpError('invalid_request');
  await runTenantTransaction(db,scope,[db.prepare('DELETE FROM project_subscriptions WHERE account_group_id=? AND project_id=? AND username=?').bind(scope.accountGroupId,projectId,scope.actorUsername),...[...new Set(input.events)].map(e=>db.prepare('INSERT INTO project_subscriptions(account_group_id,project_id,username,event_type,created_at) VALUES(?,?,?,?,?)').bind(scope.accountGroupId,projectId,scope.actorUsername,e,now))],{checks:[check]});
 }else if(input.action==='comment'){
  const writer=tenantTransactionCheck(db,`?=1 OR EXISTS(SELECT 1 FROM project_members WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?) AND status='active' AND project_role<>'viewer')`,hasOwnerPermissions(scope.effectiveRole)?1:0,scope.accountGroupId,projectId,scope.actorUsername);
  if(!row.manager&&!await db.prepare(`SELECT 1 FROM project_members WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?) AND status='active' AND project_role<>'viewer'`).bind(scope.accountGroupId,projectId,scope.actorUsername).first())throw expectedHttpError('access_denied');
  const type=str(input.targetType),target=str(input.targetId),content=str(input.content,4000),key=str(input.requestKey),targetCheck=targetPredicate(scope,projectId,type,target);
  if(!Array.isArray(input.mentions)||input.mentions.length>20||input.mentions.some(m=>typeof m!=='string'||m.length>160))throw expectedHttpError('invalid_request');
  const mentions=[...new Set((input.mentions as string[]).map(m=>m.toLowerCase()))];
  const old=await db.prepare('SELECT * FROM project_comments WHERE account_group_id=? AND project_id=? AND author=? AND request_key=?').bind(scope.accountGroupId,projectId,scope.actorUsername,key).first<{content:string;target_type:string;target_id:string;mentions_json:string}>();
  if(old){if(old.content!==content||old.target_id!==target||old.target_type!==type||old.mentions_json!==JSON.stringify(mentions))throw expectedHttpError('state_conflict');return {ok:true};}
  const eligible=(await db.prepare(eligibleProjectMemberSql).bind(scope.accountGroupId,projectId).all<{username:string}>()).results;
  if(mentions.some(m=>!eligible.some(u=>u.username.toLowerCase()===m))||!await db.prepare(`SELECT 1 WHERE ${targetCheck.sql}`).bind(...targetCheck.args).first())throw expectedHttpError('invalid_request');
  const id=crypto.randomUUID();
  const statements=[db.prepare(`INSERT INTO project_comments(account_group_id,project_id,id,target_type,target_id,author,content,mentions_json,request_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,project_id,author,request_key) DO NOTHING`).bind(scope.accountGroupId,projectId,id,type,target,scope.actorUsername,content,JSON.stringify(mentions),key,now)];
  for(const name of mentions.filter(n=>n!==scope.actorUsername.toLowerCase()))statements.push(db.prepare(`INSERT INTO project_notifications(account_group_id,id,project_id,recipient_username,actor_username,notification_type,title,message,deliverable_id,read_at,created_at)
    SELECT ?,?,?,username,?,'project_comment','项目讨论中有人提到你',?,'','',? FROM (${eligibleProjectMemberSql}) WHERE lower(username)=? AND EXISTS(SELECT 1 FROM project_comments WHERE account_group_id=? AND project_id=? AND id=?) ON CONFLICT DO NOTHING`).bind(scope.accountGroupId,`comment:${id}:${name}`,projectId,scope.actorUsername,content.slice(0,1000),now,scope.accountGroupId,projectId,name,scope.accountGroupId,projectId,id));
  await runTenantTransaction(db,scope,statements,{checks:[check,writer,tenantTransactionCheck(db,targetCheck.sql,...targetCheck.args),...mentions.map(name=>tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (${eligibleProjectMemberSql}) WHERE lower(username)=?)`,scope.accountGroupId,projectId,name))]});
 }else throw expectedHttpError('invalid_request');
 return {ok:true};
}
