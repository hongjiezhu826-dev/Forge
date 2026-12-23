import { feishuDirectoryIdentity } from '../../lib/server/feishuClient';
import { boundRecipientDepartments, directoryAccountBinding, messageAddress, directoryBlockForBound, directoryChoices, directoryDeliveryGuard, directoryGrant, directoryTargetCheck, resolveDirectoryRecipient, type Recipient, type DeliveryAddress } from './recommendationDirectory';
import type { TenantScope } from '../accountGroupTypes';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { assertTalentContactAllowed, talentContactAllowedCheck } from '../talentContactPolicies';
import { storedObjectBelongsToGroup } from '../fileCompensations';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import { buildFeishuCard, FeishuError, sendFeishuCard, type FeishuCard, type FeishuConfig, type FeishuMutationGuard } from '../../lib/server/feishuClient';
import { RECOMMENDATION_FIELDS, LEGACY_RECOMMENDATION_FIELDS, type RecommendationDepartment, type RecommendationDetail, type RecommendationFields, type LegacyRecommendationFields, type RecommendationRecipient, type RecommendationReply } from '../../lib/recruitment/recommendationTypes';
import { withRecommendationDraft } from './recommendationDrafts';
import { buildRecommendationAutoRejectStatements } from './recommendationAutoReject';
import { recommendationReplyActions } from '../../lib/recruitment/recommendationCards';
import type { FeishuActorContext } from '../../lib/feishu/contracts';
import { env } from 'cloudflare:workers';
import { inspectFile, normalizeFilename } from '../../lib/server/filePolicy';
import { uploadFeishuMessageFile, sendFeishuFile, type FeishuFileMessage } from '../../lib/server/feishuClient';
import { canAccessApplication, canExecuteApplication, canManageRequisition, resolveRecruitmentScope } from './policy';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { isFeishuNotificationMuted } from '../feishuNotificationMute';

const fields=LEGACY_RECOMMENDATION_FIELDS.map(field=>field.key);
type Assessment=RecommendationFields & LegacyRecommendationFields;
type DocumentSnapshot={id:string;originalName:string;contentType:string;size:number;objectKey:string;sha256:string};
type Snapshot=Assessment & {candidateName:string;positionTitle:string;senderDisplayName:string;documents:DocumentSnapshot[]};
type Row={account_group_id:string;id:string;application_id:string;candidate_id:string;sender_user_id:string;sender_username:string;sender_scope_json:string;request_hash:string;snapshot_json:string;created_at:string;attachment_mode:'link_only'|'file'};
type Delivery=DeliveryAddress & {account_group_id:string;id:string;recommendation_id:string;user_id:string;username:string;display_name:string;binding_id:string;app_id:string;tenant_key:string;status:'pending'|'sending'|'sent'|'failed'|'skipped'|'uncertain';attempts:number;first_attempt_at:string;lease_token:string;error_code:string;sent_at:string;reply_decision:RecommendationReply['decision'];reply_available_time:string;reply_reason:string;replied_at:string};
type Source={requisition_id:string;current_stage:string;candidate_id:string;candidate_name:string;position_title:string;application_version:number;candidate_version:number;requisition_version:number;business_unit:string;department:string;requisition_created_by:string;hrbp_username:string;requisition_status:string};
export type { RecommendationDetail } from '../../lib/recruitment/recommendationTypes';
const sourceSql=`FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id WHERE a.account_group_id=? AND a.id=? AND a.deleted_at='' AND c.deleted_at='' AND r.deleted_at=''`;
const recipientsSql=`SELECT u.id AS userId,u.username,CASE WHEN u.display_name<>'' THEN u.display_name ELSE u.username END AS displayName,b.id AS bindingId,b.open_id AS openId
 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id JOIN account_groups g ON g.id=b.account_group_id
 LEFT JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id AND m.status='active'
 WHERE b.account_group_id=? AND b.enabled=1 AND b.app_id=? AND b.tenant_key=? AND u.status='active' AND g.status='active'
 AND ${directoryBlockForBound}
 AND (u.platform_role='platform_owner' OR (m.user_id IS NOT NULL AND m.role<>'visitor'))
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)`;
async function access(db:D1Database,scope:TenantScope){const current=await revalidateTenantScope(db,scope);if(current.effectiveRole==='visitor')throw expectedHttpError('access_denied');return current;}
async function senderAccess(db:D1Database,scope:TenantScope,applicationId?:string){const current=await access(db,scope);if(current.effectiveRole==='department_manager')throw expectedHttpError('access_denied');return applicationId?applicationAccess(db,current,applicationId,true):current;}
function canReviewAll(scope:TenantScope){return scope.effectiveRole==='owner'||scope.effectiveRole==='hrvp';}
async function applicationAccess(db:D1Database,scope:TenantScope,applicationId:string,write=false){
 const current=await access(db,scope);
 const target=await db.prepare(`SELECT r.id,r.business_unit,r.department,r.created_by,r.hrbp_username,r.status ${sourceSql}`).bind(current.accountGroupId,applicationId).first<{id:string;business_unit:string;department:string;created_by:string;hrbp_username:string;status:string}>();
 const recruitmentScope=await resolveRecruitmentScope(db,{username:current.actorUsername,userId:current.actorUserId,role:current.effectiveRole,accountGroup:current});
 if(!target)throw expectedHttpError('resource_not_found');
 const application={id:applicationId,requisition:{id:target.id,businessUnit:target.business_unit,department:target.department,createdBy:target.created_by,hrbpUsername:target.hrbp_username,status:target.status}};
 if(!(write?!recruitmentScope.readOnly&&(canExecuteApplication(recruitmentScope,application)||canManageRequisition(recruitmentScope,application.requisition)):canAccessApplication(recruitmentScope,application)))throw expectedHttpError('resource_not_found');
 return current;
}
function text(value:unknown,max:number){if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))throw expectedHttpError('invalid_request');return value.trim();}
async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}
async function recipients(db:D1Database,group:string,config:FeishuConfig){return (await db.prepare(recipientsSql+' ORDER BY displayName,u.username').bind(group,config.appId,config.tenantKey).all<Recipient>()).results;}
async function source(db:D1Database,group:string,id:string){return db.prepare(`SELECT a.candidate_id,c.name AS candidate_name,r.id AS requisition_id,a.current_stage,r.title AS position_title,a.version AS application_version,c.version AS candidate_version,r.version AS requisition_version,r.business_unit,r.department,r.created_by AS requisition_created_by,r.hrbp_username,r.status AS requisition_status ${sourceSql}`).bind(group,id).first<Source>();}
async function documents(db:D1Database,group:string,candidateId:string){const rows=(await db.prepare(`SELECT id,original_name,content_type,size,object_key,sha256 FROM recruitment_documents WHERE account_group_id=? AND deleted_at='' AND object_key<>'' AND document_type='resume' AND entity_type='candidate' AND entity_id=? ORDER BY created_at,id`).bind(group,candidateId).all<{id:string;original_name:string;content_type:string;size:number;object_key:string;sha256:string}>()).results;return rows.filter(r=>storedObjectBelongsToGroup(group,r.object_key)).map(r=>({id:r.id,originalName:r.original_name,contentType:r.content_type,size:r.size,objectKey:r.object_key,sha256:r.sha256}));}
export async function listRecommendationDocuments(db:D1Database,scope:TenantScope,applicationId:string){await applicationAccess(db,scope,text(applicationId,100),true);const live=await source(db,scope.accountGroupId,applicationId);if(!live)throw expectedHttpError('resource_not_found');return {documents:(await documents(db,scope.accountGroupId,live.candidate_id)).map(({id,originalName,contentType,size})=>({id,originalName,contentType,size}))};}
function filterVisibleDepartments(departments:RecommendationDepartment[],people:RecommendationRecipient[]) {
 const byId=new Map(departments.map(dept=>[dept.id,dept]));
 const normalizedPeople:RecommendationRecipient[]=people.map(person=>{
  const validIds=(person.departmentIds??[]).filter(id=>byId.has(id));
  if(!validIds.length) {
   return {userId:person.userId,username:person.username,displayName:person.displayName};
  }
  return {...person,departmentIds:validIds};
 });
 const needed=new Set<string>();
 for(const person of normalizedPeople) {
  for(const deptId of person.departmentIds??[]) {
   let current=deptId;
   const visited=new Set<string>();
   while(current&&byId.has(current)&&!visited.has(current)) {
    visited.add(current);
    needed.add(current);
    current=byId.get(current)!.parentId;
   }
  }
 }
 return {
  departments:departments.filter(dept=>needed.has(dept.id)),
  recipients:normalizedPeople,
 };
}
export async function listRecommendationRecipients(db:D1Database,scope:TenantScope,config:FeishuConfig|null,applicationId:string){
 await senderAccess(db,scope,text(applicationId,100));
 if(!config||config.groupId!==scope.accountGroupId)return {configured:false,directoryReady:false,departments:[],recipients:[]};
 const [bound,directory,boundDepts]=await Promise.all([recipients(db,scope.accountGroupId,config),directoryChoices(db,config),boundRecipientDepartments(db,config)]);
 const people:RecommendationRecipient[]=[
  ...bound.map(({userId,username,displayName})=>{
   const departmentIds=boundDepts.get(userId);
   return {userId,username,displayName,...(departmentIds?.length?{departmentIds}:{})};
  }),
  ...directory.recipients,
 ];
 const filtered=filterVisibleDepartments(directory.departments,people);
 return {
  configured:true,
  directoryReady:directory.directoryReady,
  departments:filtered.departments,
  recipients:filtered.recipients.sort((a,b)=>a.displayName.localeCompare(b.displayName,'zh-CN')||a.userId.localeCompare(b.userId)),
 };
}

export function recommendationReplySender(db:D1Database,group:string,appId:string,tenant:string,senderId:string){
 return db.prepare(recipientsSql+' AND u.id=?').bind(group,appId,tenant,senderId).first<Recipient>();
}

async function deliveryTarget(db:D1Database,row:Delivery,config:FeishuConfig){
 if(row.app_id!==config.appId||row.tenant_key!==config.tenantKey||row.account_group_id!==config.groupId)return null;
 if(!row.directory_person_id){
  return db.prepare(recipientsSql+" AND u.id=? AND b.id=? AND (?='' OR b.open_id=?)").bind(config.groupId,config.appId,config.tenantKey,row.user_id,row.binding_id,row.recipient_open_id,row.recipient_open_id).first<Recipient>();
 }
 return db.prepare(`SELECT d.recipient_open_id AS openId,d.recipient_union_id AS unionId FROM recruitment_recommendation_deliveries d
  WHERE d.account_group_id=? AND d.id=? AND ${directoryDeliveryGuard('d')}`).bind(config.groupId,row.id).first<{openId:string;unionId:string}>();
}
async function readable(db:D1Database,scope:TenantScope,id:string){const current=await access(db,scope);const directoryId=await directoryGrant(db,scope.accountGroupId,scope.actorUserId,id);const row=await db.prepare(`SELECT r.* FROM recruitment_recommendations r WHERE r.account_group_id=? AND r.id=? AND (?=1 OR r.sender_user_id=? OR EXISTS(SELECT 1 FROM recruitment_recommendation_deliveries d WHERE d.account_group_id=r.account_group_id AND d.recommendation_id=r.id AND d.user_id IN (?,?)))`).bind(scope.accountGroupId,id,Number(canReviewAll(current)),scope.actorUserId,scope.actorUserId,directoryId??null).first<Row>();const live=row ? await source(db,scope.accountGroupId,row.application_id) : null;
 if(!row||!live||live.candidate_id!==row.candidate_id)throw expectedHttpError('resource_not_found');
 return {...row,live,directoryId};}
export async function getRecommendation(db:D1Database,scope:TenantScope,id:string):Promise<RecommendationDetail>{
 const row=await readable(db,scope,text(id,100)),snapshot=JSON.parse(row.snapshot_json) as Snapshot;
 const deliveries=(await db.prepare('SELECT * FROM recruitment_recommendation_deliveries WHERE account_group_id=? AND recommendation_id=? ORDER BY created_at,id').bind(scope.accountGroupId,row.id).all<Delivery>()).results;
 const assessment=Object.fromEntries(fields.filter(field=>typeof snapshot[field]==='string').map(field=>[field,snapshot[field]])) as Assessment;
 const files=(await db.prepare('SELECT f.* FROM recruitment_recommendation_files f JOIN recruitment_recommendation_deliveries d ON d.account_group_id=f.account_group_id AND d.id=f.delivery_id WHERE f.account_group_id=? AND d.recommendation_id=? ORDER BY f.created_at,f.id').bind(scope.accountGroupId,row.id).all<FileDelivery>()).results;
 const draftContext={applicationId:row.application_id,candidateId:row.candidate_id,candidateName:snapshot.candidateName,positionTitle:snapshot.positionTitle};
 let canSchedule=false,canReject=false;
 if(row.sender_user_id===scope.actorUserId && deliveries.some(person=>person.reply_decision!=='pending')) {
   const actorScope=await resolveRecruitmentScope(db,{username:scope.actorUsername,userId:scope.actorUserId,role:scope.effectiveRole,accountGroup:scope});
   const canOperate=!actorScope.readOnly && canExecuteApplication(actorScope,{id:row.application_id,requisition:{id:row.live.requisition_id,businessUnit:row.live.business_unit,department:row.live.department,createdBy:row.live.requisition_created_by,hrbpUsername:row.live.hrbp_username,status:row.live.requisition_status}});
   canSchedule=canOperate && ['screening','interview'].includes(row.live.current_stage) && deliveries.some(d=>d.reply_decision==='arrange_interview');
   canReject=canOperate && ['new','screening','interview','interview_passed','offer'].includes(row.live.current_stage);
 }
 return {...assessment,canSchedule,canReject,applicationStage:row.live.current_stage,applicationVersion:row.live.application_version,id:row.id,applicationId:row.application_id,candidateId:row.candidate_id,candidateName:snapshot.candidateName,positionTitle:snapshot.positionTitle,senderUsername:row.sender_username,senderDisplayName:snapshot.senderDisplayName,createdAt:row.created_at,isSender:row.sender_user_id===scope.actorUserId,attachmentMode:row.attachment_mode,documents:snapshot.documents.map(({id,originalName,contentType,size})=>({id,originalName,contentType,size,downloadPath:`/api/recruitment/recommendations/${encodeURIComponent(row.id)}/documents/${encodeURIComponent(id)}`})),recipients:deliveries.filter(d=>canReviewAll(scope)||row.sender_user_id===scope.actorUserId||d.user_id===scope.actorUserId||d.user_id===row.directoryId).map(d=>({userId:d.user_id,username:d.username,displayName:d.display_name,status:d.status,errorCode:d.error_code,sentAt:d.sent_at,reply:withRecommendationDraft({decision:d.reply_decision,availableTime:d.reply_available_time,reason:d.reply_reason,repliedAt:d.replied_at},draftContext,d.directory_person_id?d.user_id:d.username),canReply:(d.user_id===scope.actorUserId||d.user_id===row.directoryId)&&d.reply_decision==='pending',attachments:files.filter(file=>file.delivery_id===d.id).map(file=>({documentId:file.document_id,originalName:file.original_name,status:file.status,errorCode:file.error_code,sentAt:file.sent_at}))}))};
}

/** A recipient owns one immutable reply; retries return the same saved receipt. */
export async function submitRecommendationReply(db:D1Database,scope:TenantScope,id:string,input:unknown,feishuActor?:FeishuActorContext):Promise<RecommendationDetail>{
 const bindingPredicate='EXISTS(SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND id=? AND user_id=? AND app_id=? AND tenant_key=? AND open_id=? AND updated_at=? AND enabled=1)';
 const bindingValues=feishuActor?[scope.accountGroupId,feishuActor.bindingId,scope.actorUserId,feishuActor.appId,feishuActor.tenantKey,feishuActor.openId,feishuActor.bindingUpdatedAt]:[];
 const bindingCheck=feishuActor?tenantTransactionCheck(db,bindingPredicate,...bindingValues):null;
 if(feishuActor&&(feishuActor.scope.accountGroupId!==scope.accountGroupId||feishuActor.scope.actorUserId!==scope.actorUserId))throw expectedHttpError('access_denied');
 const row=await readable(db,scope,text(id,100));
 const recipientId=feishuActor ? scope.actorUserId : row.directoryId??scope.actorUserId;
 const readDelivery=()=>db.prepare('SELECT * FROM recruitment_recommendation_deliveries WHERE account_group_id=? AND recommendation_id=? AND user_id=?').bind(scope.accountGroupId,row.id,recipientId).first<Delivery>();
 const delivery=await readDelivery();
 if(!delivery)throw expectedHttpError('access_denied');
 if(!input||typeof input!=='object'||Array.isArray(input))throw expectedHttpError('invalid_request');
 const body=input as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['decision','availableTime','reason'].includes(key)))throw expectedHttpError('invalid_request');
 if(body.decision!=='arrange_interview'&&body.decision!=='not_suitable')throw expectedHttpError('invalid_request');
 const optionalText=(value:unknown)=>value===undefined||typeof value==='string'&&!value.trim()?'':text(value,500);
 const decision=body.decision,availableTime=optionalText(body.availableTime),reason=optionalText(body.reason);
 if(decision==='arrange_interview'&&(!availableTime||reason)||decision==='not_suitable'&&availableTime)throw expectedHttpError('invalid_request');
 const duplicate=async(current:Delivery)=>{
  await readable(db,scope,row.id);
  if(feishuActor&&!(await db.prepare(`SELECT ${bindingPredicate} AS valid`).bind(...bindingValues).first<{valid:number}>())?.valid)throw expectedHttpError('access_denied');
  if(current.reply_decision!==decision||current.reply_available_time!==availableTime||current.reply_reason!==reason)throw new DomainError({code:'RECOMMENDATION_REPLY_ALREADY_SAVED',status:409,publicMessage:'这条推荐已提交回执，请刷新查看已保存的结果。',reasonCode:'recommendation_reply_already_saved'});
  return getRecommendation(db,scope,row.id);
 };
 if(delivery.reply_decision!=='pending')return duplicate(delivery);
 const sender=await recommendationReplySender(db,scope.accountGroupId,delivery.app_id,delivery.tenant_key,row.sender_user_id);
 const time=new Date().toISOString(),snapshot=JSON.parse(row.snapshot_json) as Snapshot;
 const reply=withRecommendationDraft({decision,availableTime,reason,repliedAt:time},{applicationId:row.application_id,candidateId:row.candidate_id,candidateName:snapshot.candidateName,positionTitle:snapshot.positionTitle},delivery.directory_person_id?delivery.user_id:delivery.username);
 const statements=[
  db.prepare(`UPDATE recruitment_recommendation_deliveries SET reply_decision=?,reply_available_time=?,reply_reason=?,replied_at=?,
   reply_notify_status=?,reply_notify_binding_id=?,reply_notify_app_id=?,reply_notify_tenant_key=?,reply_notify_open_id=?,reply_notify_available_at=?,reply_notify_error_code=?,updated_at=?
   WHERE account_group_id=? AND id=? AND recommendation_id=? AND user_id=? AND reply_decision='pending'`)
   .bind(decision,availableTime,reason,time,sender?'pending':'skipped',sender?.bindingId??'',sender?delivery.app_id:'',sender?delivery.tenant_key:'',sender?.openId??'',time,sender?'':'RECIPIENT_UNBOUND',time,scope.accountGroupId,delivery.id,row.id,recipientId),
  db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'reply_recommendation','application',?,'{}',?,?,?)")
   .bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,row.application_id,JSON.stringify(reply),JSON.stringify({recommendationId:row.id,recipientUserId:recipientId}),time),
  ...(decision==='not_suitable'?buildRecommendationAutoRejectStatements(db,{
    groupId:scope.accountGroupId,deliveryId:delivery.id,recommendationId:row.id,applicationId:row.application_id,
    candidateId:row.candidate_id,reviewerName:delivery.display_name||delivery.username||scope.actorUsername,actorUsername:scope.actorUsername,reason,repliedAt:time,
  }):[]),
 ];
 try{
  await runTenantTransaction(db,scope,statements,{requiredChanges:[0,1],checks:[
   ...(bindingCheck?[bindingCheck]:[]),
   ...(delivery.directory_person_id?[tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM recruitment_recommendation_deliveries d JOIN feishu_bindings b
    ON ${directoryAccountBinding}
    WHERE d.account_group_id=? AND d.id=? AND b.user_id=? AND b.enabled=1 AND ${directoryDeliveryGuard('d')})`,
    scope.accountGroupId,delivery.id,scope.actorUserId)]:[]),
   tenantTransactionCheck(db,`EXISTS(SELECT 1 ${sourceSql} AND a.candidate_id=?)`,scope.accountGroupId,row.application_id,row.candidate_id),
   tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)',scope.accountGroupId),
  ]});
 }catch(error){
  const current=await readDelivery();
  if(current&&current.reply_decision!=='pending')return duplicate(current);
  throw error;
 }
 return getRecommendation(db,scope,row.id);
}
export async function listRecommendations(db:D1Database,scope:TenantScope,applicationId:string){const current=await applicationAccess(db,scope,text(applicationId,100));if(!await source(db,scope.accountGroupId,applicationId))throw expectedHttpError('resource_not_found');const rows=(await db.prepare('SELECT id FROM recruitment_recommendations WHERE account_group_id=? AND application_id=? AND (?=1 OR sender_user_id=?) ORDER BY created_at DESC,id DESC').bind(scope.accountGroupId,applicationId,Number(canReviewAll(current)),scope.actorUserId).all<{id:string}>()).results;return {recommendations:await Promise.all(rows.map(row=>getRecommendation(db,scope,row.id)))};}
function recommendationCard(row:Row,snapshot:Snapshot,target:Pick<Recipient,'openId'|'unionId'>,uuid:string):FeishuCard{return {...messageAddress(target),uuid,title:'FORGE · 简历推荐',detail:`候选人：${snapshot.candidateName}\n岗位：${snapshot.positionTitle}\n推荐人：${snapshot.senderDisplayName}`,path:`/recruitment/recommendations/${encodeURIComponent(row.id)}`,sections:LEGACY_RECOMMENDATION_FIELDS.flatMap(({key,label})=>typeof snapshot[key]==='string'?[{label,text:snapshot[key]!}]:[]),actions:recommendationReplyActions(row.id,row.account_group_id)};}
export async function createRecommendation(db:D1Database,scope:TenantScope,input:unknown,config:FeishuConfig|null,lookup=feishuDirectoryIdentity):Promise<RecommendationDetail>{
 await senderAccess(db,scope);if(!config||config.groupId!==scope.accountGroupId)throw expectedHttpError('state_conflict');
 if(!input||typeof input!=='object'||Array.isArray(input))throw expectedHttpError('invalid_request');const body=input as Record<string,unknown>;
 if(Object.keys(body).some(key=>![...fields,'applicationId','idempotencyKey','recipientUserIds','documentIds'].includes(key)))throw expectedHttpError('invalid_request');
 const applicationId=text(body.applicationId,100),key=text(body.idempotencyKey,100);if(!/^[a-zA-Z0-9_-]{16,100}$/u.test(key))throw expectedHttpError('invalid_request');
 const live=await source(db,scope.accountGroupId,applicationId);if(!live)throw expectedHttpError('resource_not_found');
 const authorization=await recruitmentAuthorizationSnapshot(db,scope);await senderAccess(db,scope,applicationId);
 if(!Array.isArray(body.recipientUserIds)||body.recipientUserIds.length<1||body.recipientUserIds.length>20)throw expectedHttpError('invalid_request');const userIds=body.recipientUserIds.map(id=>text(id,100)).sort();if(new Set(userIds).size!==userIds.length)throw expectedHttpError('invalid_request');
 const requiredFields=new Set<string>(RECOMMENDATION_FIELDS.map(field=>field.key));
 const assessment=Object.fromEntries(fields.filter(field=>requiredFields.has(field)||body[field]!==undefined).map(field=>[field,text(body[field],500)])) as Assessment;
 let documentIds:string[]|undefined;if(body.documentIds!==undefined){if(!Array.isArray(body.documentIds)||body.documentIds.length>10)throw expectedHttpError('invalid_request');documentIds=body.documentIds.map(id=>text(id,100)).sort();if(new Set(documentIds).size!==documentIds.length)throw expectedHttpError('invalid_request');}
 const requestHash=await hash(JSON.stringify({applicationId,userIds,...(documentIds?{documentIds}:{}),...assessment}));
 const prior=async()=>{const old=await db.prepare('SELECT id,request_hash FROM recruitment_recommendations WHERE account_group_id=? AND sender_user_id=? AND idempotency_key=?').bind(scope.accountGroupId,scope.actorUserId,key).first<{id:string;request_hash:string}>();if(old&&old.request_hash!==requestHash)throw expectedHttpError('state_conflict');return old?getRecommendation(db,scope,old.id):null;};
 const old=await prior();if(old)return old;
 await assertTalentContactAllowed(db,scope,{candidateId:live.candidate_id});
 if(!documentIds)throw expectedHttpError('invalid_request');
 const bound=(await recipients(db,scope.accountGroupId,config)).filter(r=>userIds.includes(r.userId));
 const directoryIds=userIds.filter(id=>/^feishu:[a-f0-9]{64}$/.test(id));
 if(bound.length+directoryIds.length!==userIds.length)throw expectedHttpError('state_conflict');
 const targets=[...bound,...await Promise.all(directoryIds.map(ref=>resolveDirectoryRecipient(db,config,ref,lookup)))];
 if(new Set(targets.map(t=>t.unionId||t.openId)).size!==targets.length)throw expectedHttpError('state_conflict');
 const user=await db.prepare('SELECT display_name FROM forge_users WHERE id=?').bind(scope.actorUserId).first<{display_name:string}>();
 const eligibleDocuments=await documents(db,scope.accountGroupId,live.candidate_id),selectedDocuments=eligibleDocuments.filter(document=>documentIds!.includes(document.id));if(selectedDocuments.length!==documentIds.length||eligibleDocuments.length>0&&documentIds.length===0)throw new DomainError({code:'RECOMMENDATION_DOCUMENT_CHANGED',status:409,publicMessage:'所选简历附件已变化，请刷新附件列表后重新确认。',reasonCode:'recommendation_document_changed'});
 if(selectedDocuments.some(document=>!Number.isInteger(document.size)||document.size<1||document.size>20*1024*1024))throw new DomainError({code:'RECOMMENDATION_FILE_SIZE_INVALID',status:413,publicMessage:'单个简历附件须为非空文件，且不超过20MB。',reasonCode:'recommendation_file_size_invalid'});
 const snapshot:Snapshot={...assessment,candidateName:text(live.candidate_name,100),positionTitle:text(live.position_title,160),senderDisplayName:(user?.display_name||scope.actorUsername).slice(0,100),documents:selectedDocuments};
 const time=new Date().toISOString(),id=crypto.randomUUID(),row:Row={account_group_id:scope.accountGroupId,id,application_id:applicationId,candidate_id:live.candidate_id,sender_user_id:scope.actorUserId,sender_username:scope.actorUsername,sender_scope_json:JSON.stringify(scope),request_hash:requestHash,snapshot_json:JSON.stringify(snapshot),created_at:time,attachment_mode:'file'};
 const sample=recommendationCard(row,snapshot,targets[0],crypto.randomUUID());if(new TextEncoder().encode(JSON.stringify({receive_id:sample.recipient?.id??sample.openId,msg_type:'interactive',content:JSON.stringify(buildFeishuCard(sample,config)),uuid:sample.uuid})).length>30000)throw expectedHttpError('invalid_request');
 const deliveryTargets=targets.map(target=>({...target,deliveryId:crypto.randomUUID()}));
 const statements=[db.prepare("INSERT INTO recruitment_recommendations(account_group_id,id,application_id,candidate_id,sender_user_id,sender_username,sender_scope_json,idempotency_key,request_hash,snapshot_json,created_at,attachment_mode) VALUES(?,?,?,?,?,?,?,?,?,?,?,'file')").bind(scope.accountGroupId,id,applicationId,live.candidate_id,scope.actorUserId,scope.actorUsername,JSON.stringify(scope),key,requestHash,JSON.stringify(snapshot),time),...deliveryTargets.map(target=>db.prepare('INSERT INTO recruitment_recommendation_deliveries(account_group_id,id,recommendation_id,user_id,username,display_name,binding_id,app_id,tenant_key,available_at,created_at,updated_at,directory_person_id,recipient_open_id,recipient_union_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,target.deliveryId,id,target.userId,target.username,target.displayName,target.bindingId,config.appId,config.tenantKey,time,time,time,target.directoryId??'',target.openId,target.unionId??'')),...deliveryTargets.flatMap(target=>snapshot.documents.map(document=>db.prepare('INSERT INTO recruitment_recommendation_files(account_group_id,id,delivery_id,document_id,original_name,open_id,available_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,crypto.randomUUID(),target.deliveryId,document.id,document.originalName,target.openId,time,time,time))),db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'recommend_resume','application',?,'{}','{}',?,?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,applicationId,JSON.stringify({recommendationId:id,recipientCount:targets.length,documentCount:snapshot.documents.length}),time)];
 const checks=[talentContactAllowedCheck(db,scope,{candidateId:live.candidate_id}),recruitmentAuthorizationCheck(db,scope,authorization),tenantTransactionCheck(db,`EXISTS(SELECT 1 ${sourceSql} AND a.version=? AND c.version=? AND r.version=? AND a.candidate_id=? AND r.business_unit=? AND r.department=? AND r.created_by=? AND r.hrbp_username=? AND r.status=?)`,scope.accountGroupId,applicationId,live.application_version,live.candidate_version,live.requisition_version,live.candidate_id,live.business_unit,live.department,live.requisition_created_by,live.hrbp_username,live.requisition_status),...targets.map(t=>t.directoryId?directoryTargetCheck(db,config,t):tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (${recipientsSql}) eligible WHERE eligible.userId=? AND eligible.bindingId=? AND eligible.openId=?)`,scope.accountGroupId,config.appId,config.tenantKey,t.userId,t.bindingId,t.openId)),...snapshot.documents.map(d=>tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_documents WHERE account_group_id=? AND id=? AND object_key=? AND sha256=? AND deleted_at='' AND entity_type='candidate' AND entity_id=? AND document_type='resume' AND size=?)",scope.accountGroupId,d.id,d.objectKey,d.sha256,live.candidate_id,d.size)),tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)',scope.accountGroupId)];
 try{await runTenantTransaction(db,scope,statements,{requiredChanges:statements.map((_,i)=>i),checks});}catch(error){const existing=await prior();if(existing)return existing;throw error;}
 return getRecommendation(db,scope,id);
}
export async function getRecommendationDocument(db:D1Database,scope:TenantScope,id:string,documentId:string){const row=await readable(db,scope,text(id,100)),snapshot=JSON.parse(row.snapshot_json) as Snapshot,document=snapshot.documents.find(d=>d.id===documentId);if(!document||!storedObjectBelongsToGroup(scope.accountGroupId,document.objectKey))throw expectedHttpError('resource_not_found');const live=await db.prepare("SELECT * FROM recruitment_documents WHERE account_group_id=? AND id=? AND object_key=? AND sha256=? AND deleted_at='' AND ((entity_type='candidate' AND entity_id=?) OR (entity_type='application' AND entity_id=?))").bind(scope.accountGroupId,document.id,document.objectKey,document.sha256,row.candidate_id,row.application_id).first<{object_key:string;original_name:string;document_type:string;content_type:string;entity_type:string;entity_id:string}>();if(!live)throw expectedHttpError('resource_not_found');return live;}
/** Each delivery retains its provider UUID; uncertain sends stop before Feishu's deduplication window expires. */
export async function dispatchRecruitmentRecommendations(db:D1Database,config:FeishuConfig|null,send:(card:FeishuCard,config:FeishuConfig,beforeMutation?:FeishuMutationGuard)=>Promise<{messageId:string}>=sendFeishuCard,clock=new Date(),fileIo:RecommendationFileIo=defaultFileIo){
 const startedAt=Date.now();if(!config)return {sent:0,skipped:0,failed:0};const now=clock.toISOString(),leaseUntil=new Date(clock.getTime()+120000).toISOString();let sent=0,skipped=0,failed=0;
 const rows=(await db.prepare("SELECT * FROM recruitment_recommendation_deliveries d WHERE account_group_id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=d.account_group_id) ORDER BY created_at,id LIMIT 12").bind(config.groupId,now,now).all<Delivery>()).results;
 for(let offset=0;offset<rows.length;offset+=4)await Promise.all(rows.slice(offset,offset+4).map(async row=>{
  const lease=crypto.randomUUID();const claim=await db.prepare("UPDATE recruitment_recommendation_deliveries SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=? WHERE account_group_id=? AND id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) RETURNING *").bind(lease,leaseUntil,now,now,row.account_group_id,row.id,now,now).first<Delivery>();if(!claim)return;
  const finish=async(status:string,code='',messageId='',available=now)=>db.prepare("UPDATE recruitment_recommendation_deliveries SET status=?,error_code=?,message_id=?,sent_at=?,available_at=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?").bind(status,code,messageId,status==='sent'?now:'',available,now,row.account_group_id,row.id,lease).run();
  const muted=(openId:string)=>isFeishuNotificationMuted(db,claim.account_group_id,{userId:claim.user_id,openId});
  if(await muted(claim.recipient_open_id)){await finish('skipped','RECIPIENT_MUTED');skipped++;return;}
  if(claim.attempts>5||clock.getTime()-Date.parse(claim.first_attempt_at)>=50*60000){await finish('uncertain','RETRY_WINDOW_EXPIRED');failed++;return;}
  try{
   const recommendation=await db.prepare('SELECT * FROM recruitment_recommendations WHERE account_group_id=? AND id=?').bind(row.account_group_id,row.recommendation_id).first<Row>();
   const target=await deliveryTarget(db,row,config);
   let eligible=!!recommendation&&!!target&&row.app_id===config.appId&&row.tenant_key===config.tenantKey;
   if(recommendation){try{await assertTalentContactAllowed(db,{accountGroupId:recommendation.account_group_id},{candidateId:recommendation.candidate_id});await senderAccess(db,JSON.parse(recommendation.sender_scope_json) as TenantScope,recommendation.application_id);}catch(error){if(error instanceof DomainError&&error.status<500)eligible=false;else throw error;}if((await source(db,row.account_group_id,recommendation.application_id))?.candidate_id!==recommendation.candidate_id)eligible=false;const snapshot=JSON.parse(recommendation.snapshot_json) as Snapshot;for(const document of snapshot.documents){if(!await db.prepare("SELECT id FROM recruitment_documents WHERE account_group_id=? AND id=? AND object_key=? AND sha256=? AND deleted_at=''").bind(row.account_group_id,document.id,document.objectKey,document.sha256).first())eligible=false;}}
   if(!eligible||!recommendation||!target){await finish('skipped','NO_LONGER_ELIGIBLE');skipped++;return;}
   const stillClaimed=await db.prepare("SELECT id FROM recruitment_recommendation_deliveries WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?").bind(row.account_group_id,row.id,lease).first();if(!stillClaimed)return;
   const guard=async()=>{
    try{
     const senderScope=JSON.parse(recommendation.sender_scope_json) as TenantScope;
     await senderAccess(db,senderScope,recommendation.application_id);
     await assertTalentContactAllowed(db,senderScope,{candidateId:recommendation.candidate_id});
     for(const document of (JSON.parse(recommendation.snapshot_json) as Snapshot).documents)await getRecommendationDocument(db,senderScope,recommendation.id,document.id);
     if((await source(db,row.account_group_id,recommendation.application_id))?.candidate_id!==recommendation.candidate_id)throw new FeishuError('NO_LONGER_ELIGIBLE');
     const recipient=await deliveryTarget(db,row,config);
     if(!recipient||recipient.openId!==target.openId||recipient.unionId!==target.unionId)throw new FeishuError('NO_LONGER_ELIGIBLE');
     const held=await db.prepare("SELECT lease_until FROM recruitment_recommendation_deliveries WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?").bind(row.account_group_id,row.id,lease).first<{lease_until:string}>();
     if(!held)throw new FeishuError('NO_LONGER_ELIGIBLE');
     if(held.lease_until<=new Date(clock.getTime()+Date.now()-startedAt).toISOString())throw new FeishuError('LEASE_EXPIRED',true);
     if(await muted(recipient.openId))throw new FeishuError('RECIPIENT_MUTED');
    }catch(error){if(error instanceof DomainError&&error.status<500)throw new FeishuError('NO_LONGER_ELIGIBLE');throw error;}
   };
   if(await muted(target.openId))throw new FeishuError('RECIPIENT_MUTED');
   const response=await send(recommendationCard(recommendation,JSON.parse(recommendation.snapshot_json) as Snapshot,target,row.id),config,guard);await finish('sent','',response.messageId);sent++;
  }catch(error){if(error instanceof FeishuError&&(error.code==='NO_LONGER_ELIGIBLE'||error.code==='RECIPIENT_MUTED')){await finish('skipped',error.code);skipped++;return;}const retryable=!(error instanceof FeishuError)||error.retryable,retry=retryable&&claim.attempts<5;await finish(retry?'pending':retryable?'uncertain':'failed',error instanceof FeishuError?error.code:'TRANSIENT_FAILURE','',new Date(clock.getTime()+Math.min(600000,60000*2**claim.attempts)).toISOString());if(!retry)failed++;}
 }));const files=await dispatchRecommendationFiles(db,config,fileIo,new Date(clock.getTime()+Date.now()-startedAt));return {sent,skipped,failed,files};
}

type FileDelivery={account_group_id:string;id:string;delivery_id:string;document_id:string;original_name:string;open_id:string;status:Delivery['status'];file_key:string;message_id:string;error_code:string;attempts:number;first_attempt_at:string;send_started_at:string;lease_token:string;sent_at:string};
export type RecommendationFileIo={
 readFile(objectKey:string):Promise<{bytes:Uint8Array;contentType:string}|null>;
 uploadFile:typeof uploadFeishuMessageFile;
 sendFile:(input:FeishuFileMessage,config:FeishuConfig,beforeMutation?:FeishuMutationGuard)=>Promise<{messageId:string}>;
};
const defaultFileIo:RecommendationFileIo={
 readFile:async(objectKey:string)=>{const bucket=(env as {FILES?:R2Bucket}).FILES;if(!bucket)throw new FeishuError('FILE_STORAGE_UNAVAILABLE',true);const object=await bucket.get(objectKey);if(!object)return null;if(object.size>20*1024*1024||!object.size)throw new FeishuError('FILE_SIZE_INVALID');return {bytes:new Uint8Array(await object.arrayBuffer()),contentType:object.httpMetadata?.contentType||'application/octet-stream'};},
 uploadFile:uploadFeishuMessageFile,sendFile:sendFeishuFile,
};
async function fileDeliveryContext(db:D1Database,config:FeishuConfig,file:FileDelivery,lease:string,at:string){
 const delivery=await db.prepare('SELECT * FROM recruitment_recommendation_deliveries WHERE account_group_id=? AND id=?').bind(file.account_group_id,file.delivery_id).first<Delivery>();
 if(await isFeishuNotificationMuted(db,file.account_group_id,{userId:delivery?.user_id,openId:file.open_id}))throw new FeishuError('RECIPIENT_MUTED');
 if(!delivery||delivery.status!=='sent'||delivery.app_id!==config.appId||delivery.tenant_key!==config.tenantKey)throw new FeishuError('NO_LONGER_ELIGIBLE');
 const recommendation=await db.prepare("SELECT * FROM recruitment_recommendations WHERE account_group_id=? AND id=? AND attachment_mode='file'").bind(file.account_group_id,delivery.recommendation_id).first<Row>();if(!recommendation)throw new FeishuError('NO_LONGER_ELIGIBLE');
 const scope=JSON.parse(recommendation.sender_scope_json) as TenantScope;
 try{await senderAccess(db,scope,recommendation.application_id);await assertTalentContactAllowed(db,scope,{candidateId:recommendation.candidate_id});const document=await getRecommendationDocument(db,scope,recommendation.id,file.document_id);
  const snapshotDocument=(JSON.parse(recommendation.snapshot_json) as Snapshot).documents.find(d=>d.id===file.document_id);if(!snapshotDocument||document.document_type!=='resume'||document.entity_type!=='candidate'||document.entity_id!==recommendation.candidate_id)throw new FeishuError('NO_LONGER_ELIGIBLE');
  const target=await deliveryTarget(db,delivery,config);if(!target||target.openId!==file.open_id)throw new FeishuError('NO_LONGER_ELIGIBLE');
  const held=await db.prepare("SELECT lease_until FROM recruitment_recommendation_files WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?").bind(file.account_group_id,file.id,lease).first<{lease_until:string}>();if(!held)throw new FeishuError('NO_LONGER_ELIGIBLE');if(held.lease_until<=at)throw new FeishuError('LEASE_EXPIRED',true);
  return {document: snapshotDocument,target};
 }catch(error){if(error instanceof DomainError&&error.status<500)throw new FeishuError('NO_LONGER_ELIGIBLE');throw error;}
}
/** New requests alone create file rows. A sent card never implies its attachments were sent. */
export async function dispatchRecommendationFiles(db:D1Database,config:FeishuConfig|null,io:RecommendationFileIo=defaultFileIo,clock=new Date()){
 if(!config)return {sent:0,skipped:0,failed:0};const startedAt=Date.now(),now=clock.toISOString();let sent=0,skipped=0,failed=0;
 const rows=(await db.prepare(`SELECT f.*,d.user_id FROM recruitment_recommendation_files f JOIN recruitment_recommendation_deliveries d ON d.account_group_id=f.account_group_id AND d.id=f.delivery_id
  WHERE f.account_group_id=? AND d.status IN('sent','failed','skipped','uncertain') AND ((f.status='pending' AND f.available_at<=?) OR (f.status='sending' AND f.lease_until<?))
  AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=f.account_group_id) ORDER BY f.created_at,f.id LIMIT 4`).bind(config.groupId,now,now).all<FileDelivery & {user_id:string}>()).results;
 const currentTime=()=>new Date(clock.getTime()+Date.now()-startedAt).toISOString();
 const processFile=async(row:FileDelivery & {user_id:string})=>{
  const claimAt=currentTime(),lease=crypto.randomUUID(),leaseUntil=new Date(Date.parse(claimAt)+120000).toISOString();
  const claim=await db.prepare("UPDATE recruitment_recommendation_files SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=? WHERE account_group_id=? AND id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) RETURNING *").bind(lease,leaseUntil,claimAt,claimAt,row.account_group_id,row.id,claimAt,claimAt).first<FileDelivery>();if(!claim)return;
  const finish=async(status:Delivery['status'],code='',messageId='',available=currentTime())=>{const completed=currentTime();return db.prepare("UPDATE recruitment_recommendation_files SET status=?,error_code=?,message_id=?,sent_at=?,available_at=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?").bind(status,code,messageId,status==='sent'?completed:'',available,completed,row.account_group_id,row.id,lease).run();};
  if(await isFeishuNotificationMuted(db,claim.account_group_id,{userId:row.user_id,openId:claim.open_id})){await finish('skipped','RECIPIENT_MUTED');skipped++;return;}
  if(claim.attempts>5||Date.parse(claimAt)-Date.parse(claim.first_attempt_at)>=50*60000){await finish(claim.send_started_at?'uncertain':'failed','RETRY_WINDOW_EXPIRED');failed++;return;}
  const hadPriorSend=!!claim.send_started_at;let sendStarted=hadPriorSend;
  try{
   let context=await fileDeliveryContext(db,config,claim,lease,currentTime());const address=context.target;
   const guard=async()=>{const current=await fileDeliveryContext(db,config,claim,lease,currentTime());if(current.target.openId!==address.openId||current.target.unionId!==address.unionId)throw new FeishuError('NO_LONGER_ELIGIBLE');context=current;};
   let fileKey=claim.file_key;
   if(!fileKey){
    const stored=await io.readFile(context.document.objectKey);if(!stored)throw new FeishuError('FILE_MISSING');
    if(!stored.bytes.length||stored.bytes.length>20*1024*1024||stored.bytes.length!==context.document.size)throw new FeishuError('FILE_SIZE_INVALID');
    if(context.document.sha256){const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',stored.bytes as BufferSource)),b=>b.toString(16).padStart(2,'0')).join('');if(digest!==context.document.sha256)throw new FeishuError('FILE_CONTENT_CHANGED');}
    const name=normalizeFilename(context.document.originalName),inspection=inspectFile({filename:name,bytes:stored.bytes.slice(0,4096),profile:'recruitment',size:stored.bytes.length});
    await guard();const uploaded=await io.uploadFile(config,{name,contentType:inspection.contentType,bytes:stored.bytes},guard);fileKey=uploaded.fileKey;
    const saved=await db.prepare("UPDATE recruitment_recommendation_files SET file_key=?,updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND file_key='' RETURNING id").bind(fileKey,now,row.account_group_id,row.id,lease).first();if(!saved)return;
   }
   await guard();
   // Persist the first send boundary so exhausted uploads are failures and ambiguous messages stay uncertain.
   const sendAt=new Date(clock.getTime()+Date.now()-startedAt).toISOString();
   const ready=await db.prepare("UPDATE recruitment_recommendation_files SET send_started_at=CASE WHEN send_started_at='' THEN ? ELSE send_started_at END,updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? RETURNING id").bind(sendAt,sendAt,row.account_group_id,row.id,lease).first();if(!ready)return;sendStarted=true;
   const response=await io.sendFile({...messageAddress(address),uuid:claim.id,fileKey},config,guard);await finish('sent','',response.messageId);sent++;
  }catch(error){
   if(error instanceof FeishuError&&error.code==='RECIPIENT_MUTED'){await finish('skipped',error.code);skipped++;return;}
   if(error instanceof FeishuError&&error.code==='NO_LONGER_ELIGIBLE'){await finish(hadPriorSend?'uncertain':'skipped',error.code);if(hadPriorSend)failed++;else skipped++;return;}
   const retryable=error instanceof FeishuError?error.retryable:!(error instanceof DomainError&&error.status<500),retry=retryable&&claim.attempts<5;
   await finish(retry?'pending':hadPriorSend||(retryable&&sendStarted)?'uncertain':'failed',error instanceof FeishuError?error.code:error instanceof DomainError?'FILE_REJECTED':'TRANSIENT_FAILURE','',new Date(Date.parse(currentTime())+Math.min(600000,60000*2**claim.attempts)).toISOString());if(!retry)failed++;
  }
 };
 // A single original may retain both its R2 bytes and multipart Blob in memory.
 for(const row of rows)await processFile(row);
 return {sent,skipped,failed};
}
