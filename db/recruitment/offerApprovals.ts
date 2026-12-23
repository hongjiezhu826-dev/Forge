import { prepareGroupSummaryRefresh, prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { revalidateTenantScope, resolveAccountGroupContext } from '../../app/auth/accountGroupContext';
import {getRuntimeEnv} from '../../app/runtimeEnv';
import {readFeishuCapabilities} from '../../lib/feishu/features';
import { expectedHttpError } from '../../lib/server/httpErrors';
import type { TenantScope } from '../accountGroupTypes';
import { tenantMutationGuard } from '../tenantScope';
import { runTenantTransaction, tenantTransactionCheck,tenantRequireChanges } from '../tenantTransactions';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { canAccessRequisition, canManageRequisition, digest } from './repository/core';
import { hasOwnerPermissions } from '../../app/auth/roles';
import { canConsumeApproval, validateDecisionComment, validateOfferTerms } from './offerApprovalPolicy';
import type { DecideInput, OfferApprovalStatus, OfferApprovalView, OfferPolicy, OfferSnapshot, RevokeInput, SubmitInput } from './offerApprovalTypes';

type Row=Record<string,unknown>;
const conflict=()=>expectedHttpError('state_conflict');
const actor=(scope:TenantScope)=>({username:scope.actorUsername,userId:scope.actorUserId,role:scope.effectiveRole,accountGroup:scope});
const text=(v:unknown,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw expectedHttpError('invalid_request');return v.trim();};
const check=(db:D1Database,scope:TenantScope,sql:string,...values:unknown[])=>tenantTransactionCheck(db,sql,scope.accountGroupId,...values);
function scopeCheck(db:D1Database,scope:TenantScope){const guard=tenantMutationGuard(scope);return tenantTransactionCheck(db,guard.sql,...guard.bindings);}

export async function getOfferApprovalPolicy(db:D1Database,scope:TenantScope):Promise<OfferPolicy>{
  await revalidateTenantScope(db,scope);
  const row=await db.prepare('SELECT * FROM recruitment_offer_approval_policy WHERE account_group_id=?').bind(scope.accountGroupId).first<Row>();
  return row?{enforcementEnabledAt:String(row.enforcement_enabled_at),acceptNewRequests:row.accept_new_requests===1,approvalTtlHours:Number(row.approval_ttl_hours),version:Number(row.version)}:{enforcementEnabledAt:'',acceptNewRequests:false,approvalTtlHours:72,version:0};
}
export async function updateOfferApprovalPolicy(db:D1Database,scope:TenantScope,input:{expectedVersion:number;enableEnforcement:boolean;acceptNewRequests:boolean;approvalTtlHours:number},now=new Date()){
  await revalidateTenantScope(db,scope);
  if(!hasOwnerPermissions(scope.effectiveRole))throw expectedHttpError('access_denied');
  if(!Number.isInteger(input.approvalTtlHours)||input.approvalTtlHours<1||input.approvalTtlHours>8760||typeof input.enableEnforcement!=='boolean'||typeof input.acceptNewRequests!=='boolean')throw expectedHttpError('invalid_request');
  const current=await getOfferApprovalPolicy(db,scope); if(current.version!==input.expectedVersion)throw conflict();
  const time=now.toISOString(),enabled=current.enforcementEnabledAt||(input.enableEnforcement?time:'');
  const stmt=current.version?db.prepare('UPDATE recruitment_offer_approval_policy SET enforcement_enabled_at=?,accept_new_requests=?,approval_ttl_hours=?,version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND version=?').bind(enabled,input.acceptNewRequests?1:0,input.approvalTtlHours,scope.actorUsername,time,scope.accountGroupId,input.expectedVersion):db.prepare('INSERT INTO recruitment_offer_approval_policy(account_group_id,enforcement_enabled_at,accept_new_requests,approval_ttl_hours,version,updated_by,updated_at) VALUES(?,?,?,?,1,?,?)').bind(scope.accountGroupId,enabled,input.acceptNewRequests?1:0,input.approvalTtlHours,scope.actorUsername,time);
  await runTenantTransaction(db,scope,[stmt],{requiredChanges:[0]});return getOfferApprovalPolicy(db,scope);
}
async function application(db:D1Database,scope:TenantScope,id:string,reading=false){
  await revalidateTenantScope(db,scope);
  const row=await db.prepare('SELECT * FROM recruitment_applications WHERE account_group_id=? AND id=? AND deleted_at=\'\'').bind(scope.accountGroupId,text(id)).first<Row>();
  if(!row)throw expectedHttpError('resource_not_found');
  if(!(reading ? await canAccessRequisition(db,actor(scope),String(row.requisition_id)) : await canManageRequisition(db,actor(scope),String(row.requisition_id))))throw expectedHttpError('access_denied');
  return row;
}
async function approver(db:D1Database,scope:TenantScope,userId:string,requisitionId:string){
  const user=await db.prepare('SELECT id,username,display_name FROM forge_users WHERE id=? AND status=\'active\'').bind(userId).first<Row>();
  if(!user)throw expectedHttpError('access_denied');
  const resolved=await resolveAccountGroupContext(db,{userId:String(user.id),username:String(user.username)},scope.accountGroupId);
  if(!resolved||!await canManageRequisition(db,actor(resolved),requisitionId))throw expectedHttpError('access_denied');
  return {scope:resolved,displayName:String(user.display_name||user.username)};
}
export async function listOfferApprovers(db:D1Database,scope:TenantScope,applicationId:string){
  const app=await application(db,scope,applicationId,true);
  const users=await db.prepare("SELECT u.id FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id WHERE m.account_group_id=? AND m.status='active' AND u.status='active' AND u.id<>?").bind(scope.accountGroupId,scope.actorUserId).all<{id:string}>();
  const result:Array<{userId:string;displayName:string}>=[];
  for(const user of users.results){try{const a=await approver(db,scope,user.id,String(app.requisition_id));result.push({userId:user.id,displayName:a.displayName});}catch(error){if(!(error instanceof Error&&'status'in error&&error.status===403))throw error;}}
  return result;
}
async function snapshot(db:D1Database,scope:TenantScope,app:Row,draftId:string,profileVersionId:string):Promise<OfferSnapshot>{
  const req=await db.prepare("SELECT r.*,l.position_id,p.version AS position_version,p.deleted_at AS position_deleted FROM recruitment_requisitions r LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id LEFT JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id WHERE r.account_group_id=? AND r.id=? AND r.deleted_at=''").bind(scope.accountGroupId,app.requisition_id).first<Row>();
  const draft=await db.prepare('SELECT * FROM recruitment_offer_drafts WHERE account_group_id=? AND id=? AND application_id=?').bind(scope.accountGroupId,draftId,app.id).first<Row>();
  const profile=await db.prepare("SELECT id,payload FROM recruitment_job_profile_versions WHERE account_group_id=? AND requisition_id=? AND id=? AND status='published'").bind(scope.accountGroupId,app.requisition_id,profileVersionId).first();
  if(!req||!draft||!profile||(req.position_id&&req.position_deleted!==''))throw conflict();
  return {applicationId:String(app.id),applicationVersion:Number(app.version),requisitionId:String(req.id),requisitionVersion:Number(req.version),positionId:req.position_id?String(req.position_id):null,positionVersion:req.position_id?Number(req.position_version):null,profileVersionId,profilePayload:String(profile.payload),offerDraftId:draftId,offerVersion:Number(draft.version),terms:validateOfferTerms(JSON.parse(String(draft.terms_json)))};
}
function snapshotChecks(db:D1Database,scope:TenantScope,s:OfferSnapshot){return [
  check(db,scope,"EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND version=? AND current_stage IN ('interview','interview_passed') AND deleted_at='')",s.applicationId,s.applicationVersion),
  check(db,scope,"EXISTS(SELECT 1 FROM recruitment_requisitions WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')",s.requisitionId,s.requisitionVersion),
  check(db,scope,"EXISTS(SELECT 1 FROM recruitment_job_profile_versions WHERE account_group_id=? AND id=? AND requisition_id=? AND status='published' AND payload=?)",s.profileVersionId,s.requisitionId,s.profilePayload||''),
  s.positionId?check(db,scope,"EXISTS(SELECT 1 FROM recruitment_position_requisitions l JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id WHERE l.account_group_id=? AND l.requisition_id=? AND p.id=? AND p.version=? AND p.deleted_at='')",s.requisitionId,s.positionId,s.positionVersion):check(db,scope,'NOT EXISTS(SELECT 1 FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=?)',s.requisitionId),
];}
function audit(db:D1Database,scope:TenantScope,id:string,action:string,time:string){return db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,'offer-approval',?,'{}','{}','{}',?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,action,id,time);}
function notice(db:D1Database,scope:TenantScope,id:string,to:string,time:string){return db.prepare("INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,reference_id,metadata,created_at,read_at,sender_deleted,recipient_deleted) VALUES(?,?,?,?,'录用审批状态已更新，请回站查看。','text',?,?,?,'',0,0)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,to,id,JSON.stringify({kind:'approval',sourcePath:'/recruitment'}),time);}
async function rowFor(db:D1Database,scope:TenantScope,id:string){const row=await db.prepare('SELECT l.*,a.status,a.comment,a.requester_username,a.approver_username FROM recruitment_offer_approval_links l JOIN forge_approvals a ON a.account_group_id=l.account_group_id AND a.id=l.approval_id WHERE l.account_group_id=? AND l.approval_id=?').bind(scope.accountGroupId,text(id)).first<Row>();if(!row)throw expectedHttpError('resource_not_found');return row;}
async function matches(db:D1Database,scope:TenantScope,app:Row,row:Row){try{return await digest(JSON.stringify(await snapshot(db,scope,app,String(row.offer_draft_id),JSON.parse(String(row.snapshot_json)).profileVersionId)))===row.snapshot_hash;}catch{return false;}}
export async function getOfferApproval(db:D1Database,scope:TenantScope,id:string):Promise<OfferApprovalView>{
  const row=await rowFor(db,scope,id),app=await application(db,scope,String(row.application_id),true);
  const valid=await matches(db,scope,app,row),time=new Date().toISOString();let reviewerValid=true;
  try{await approver(db,scope,String(row.approver_user_id),String(app.requisition_id));}catch{reviewerValid=false;}
  const expired=!row.consumed_at&&['pending','approved'].includes(String(row.status))&&time>=String(row.expires_at);
  const status=(expired?'expired':row.status) as OfferApprovalStatus;
  const canAct=await canManageRequisition(db,actor(scope),String(app.requisition_id));
  const binding=await db.prepare("SELECT id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND enabled=1").bind(scope.accountGroupId,row.approver_user_id).first();
  let delivery:OfferApprovalView['delivery']=binding?'pending':'unbound';
  if(binding){
    const latest=await db.prepare("SELECT o.status,o.error_code FROM feishu_notification_outbox o JOIN forge_action_items t ON t.account_group_id=o.account_group_id AND t.id=o.source_id WHERE o.account_group_id=? AND o.source_type='task' AND t.source_type='approval' AND t.source_id=? AND o.binding_id=? ORDER BY o.created_at DESC LIMIT 1").bind(scope.accountGroupId,id,binding.id).first<{status:string;error_code:string}>();
    if(latest?.status==='sent')delivery='sent';else if(latest?.status==='failed')delivery=latest.error_code.includes('UNKNOWN')?'needs_review':'failed';else if(latest?.status==='skipped')delivery='paused';
    else {
      const allowed=await db.prepare("SELECT 1 FROM feishu_feature_policy WHERE account_group_id=? AND feature='recruitment-approval' AND enabled=1 AND EXISTS(SELECT 1 FROM json_each(allowed_user_ids) WHERE value=?)").bind(scope.accountGroupId,row.approver_user_id).first();
      if(!allowed||!readFeishuCapabilities(getRuntimeEnv)['recruitment-approval'])delivery='paused';
    }
  }
  return {id,applicationId:String(row.application_id),version:Number(row.version),status,approverUserId:String(row.approver_user_id),expiresAt:String(row.expires_at),snapshot:JSON.parse(String(row.snapshot_json)),comment:String(row.comment),consumedAt:String(row.consumed_at),canDecide:canAct&&status==='pending'&&valid&&reviewerValid&&row.approver_user_id===scope.actorUserId,canRevoke:canAct&&!row.consumed_at&&['pending','approved'].includes(String(row.status)),canRecordSent:canAct&&reviewerValid&&canConsumeApproval({status,consumedAt:String(row.consumed_at),expiresAt:String(row.expires_at),now:time,snapshotMatches:valid}),delivery,invalidReason:!reviewerValid?'审批人权限已失效':!valid&&!row.consumed_at?'资料已变更，需重新提交':undefined};
}
export async function listOfferApprovals(db:D1Database,scope:TenantScope,applicationId:string){await application(db,scope,applicationId,true);const rows=await db.prepare('SELECT approval_id FROM recruitment_offer_approval_links WHERE account_group_id=? AND application_id=? ORDER BY created_at DESC').bind(scope.accountGroupId,applicationId).all<{approval_id:string}>();return Promise.all(rows.results.map(r=>getOfferApproval(db,scope,r.approval_id)));}
export async function expireOfferApprovals(db:D1Database,scope:TenantScope,applicationId:string,now=new Date()){
  const auth=await recruitmentAuthorizationSnapshot(db,scope);await application(db,scope,applicationId);const time=now.toISOString();
  const rows=await db.prepare("SELECT approval_id,version FROM recruitment_offer_approval_links WHERE account_group_id=? AND application_id=? AND retired_at='' AND consumed_at='' AND expires_at<=?").bind(scope.accountGroupId,applicationId,time).all<{approval_id:string;version:number}>();
  for(const row of rows.results){const statements=[
    db.prepare("UPDATE recruitment_offer_approval_links SET retired_at=?,version=version+1,updated_at=? WHERE account_group_id=? AND approval_id=? AND version=? AND consumed_at='' AND retired_at='' AND expires_at<=?").bind(time,time,scope.accountGroupId,row.approval_id,row.version,time),
    db.prepare("UPDATE forge_approvals SET status='expired',updated_at=? WHERE account_group_id=? AND id=? AND status IN ('pending','approved')").bind(time,scope.accountGroupId,row.approval_id),
    db.prepare("UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1 WHERE account_group_id=? AND source_type='approval' AND source_id=? AND item_type='approval' AND deleted_at=''").bind(time,scope.accountGroupId,row.approval_id),
    audit(db,scope,row.approval_id,'expire_offer_approval',time),
  ];await runTenantTransaction(db,scope,[...statements,prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true})],{requiredChanges:statements.map((_,i)=>i),checks:[recruitmentAuthorizationCheck(db,scope,auth)]});}
  return rows.results.length;
}
/** Deterministic clock expiry. It records a system actor and cannot approve, send or advance a candidate. */
export async function expireDueOfferApprovals(db:D1Database,now=new Date(),limit=25){
  const time=now.toISOString();let expired=0,failed=0;
  const rows=await db.prepare("SELECT l.account_group_id,l.approval_id,l.version FROM recruitment_offer_approval_links l JOIN forge_approvals a ON a.account_group_id=l.account_group_id AND a.id=l.approval_id WHERE l.retired_at='' AND l.consumed_at='' AND l.expires_at<=? AND a.status IN ('pending','approved') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=l.account_group_id) ORDER BY l.expires_at LIMIT ?").bind(time,Math.max(1,Math.min(100,limit))).all<{account_group_id:string;approval_id:string;version:number}>();
  for(const row of rows.results){try{await db.batch([
    tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)",row.account_group_id),
    db.prepare("UPDATE recruitment_offer_approval_links SET retired_at=?,version=version+1,updated_at=? WHERE account_group_id=? AND approval_id=? AND version=? AND consumed_at='' AND retired_at='' AND expires_at<=?").bind(time,time,row.account_group_id,row.approval_id,row.version,time),tenantRequireChanges(db),
    db.prepare("UPDATE forge_approvals SET status='expired',updated_at=? WHERE account_group_id=? AND id=? AND status IN ('pending','approved')").bind(time,row.account_group_id,row.approval_id),tenantRequireChanges(db),
    db.prepare("UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1 WHERE account_group_id=? AND source_type='approval' AND source_id=? AND item_type='approval' AND deleted_at=''").bind(time,row.account_group_id,row.approval_id),tenantRequireChanges(db),
    db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,'system:offer-expiry','expire_offer_approval','offer-approval',?,'{}','{}','{}',?)").bind(row.account_group_id,crypto.randomUUID(),row.approval_id,time),tenantRequireChanges(db),
    prepareGroupSummaryRefresh(db,row.account_group_id),
  ]);expired++;}catch{failed++;}}
  return {expired,failed};
}
export async function submitOfferApproval(db:D1Database,scope:TenantScope,input:SubmitInput,now=new Date()):Promise<OfferApprovalView>{
  if(typeof input.resubmitReason!=='string'||input.resubmitReason.length>2000)throw expectedHttpError('invalid_request');
  const auth=await recruitmentAuthorizationSnapshot(db,scope),app=await application(db,scope,input.applicationId),time=now.toISOString();
  const requestKey=text(input.requestKey),hash=await digest(JSON.stringify({...input,requestKey,actor:scope.actorUserId}));
  const previous=await db.prepare('SELECT approval_id,request_hash FROM recruitment_offer_approval_links WHERE account_group_id=? AND request_key=?').bind(scope.accountGroupId,requestKey).first<{approval_id:string;request_hash:string}>();
  if(previous){if(previous.request_hash!==hash)throw conflict();return getOfferApproval(db,scope,previous.approval_id);}
  const policy=await getOfferApprovalPolicy(db,scope);
  if(!policy.enforcementEnabledAt||!policy.acceptNewRequests)throw conflict();
  if(input.approverUserId===scope.actorUserId)throw expectedHttpError('access_denied');
  if(!['interview','interview_passed'].includes(String(app.current_stage))||app.version!==input.expectedApplicationVersion)throw conflict();
  const assigned=await approver(db,scope,text(input.approverUserId),String(app.requisition_id));
  const snap=await snapshot(db,scope,app,text(input.draftId),text(input.profileVersionId));
  const old=await db.prepare("SELECT l.offer_draft_id,a.status FROM recruitment_offer_approval_links l JOIN forge_approvals a ON a.account_group_id=l.account_group_id AND a.id=l.approval_id WHERE l.account_group_id=? AND l.application_id=? ORDER BY l.created_at DESC LIMIT 1").bind(scope.accountGroupId,input.applicationId).first<Row>();
  if(old&&(old.offer_draft_id===input.draftId||(old.status==='rejected'&&!text(input.resubmitReason,2000))))throw conflict();
  const id=crypto.randomUUID(),expires=new Date(now.getTime()+policy.approvalTtlHours*3600000).toISOString(),sourcePath=`/recruitment?view=interviews&applicationId=${encodeURIComponent(input.applicationId)}`;
  const statements=[
    db.prepare("INSERT INTO forge_approvals(account_group_id,id,requester_username,approver_username,project_id,entity_type,entity_id,source_path,title,status,snapshot_before,snapshot_after,evidence,comment,due_at,decided_at,created_at,updated_at) VALUES(?,?,?,?,'','recruitment-offer',?,?,'录用审批','pending','{}','{}',?,'',?,'',?,?)").bind(scope.accountGroupId,id,scope.actorUsername,assigned.scope.actorUsername,input.applicationId,sourcePath,input.resubmitReason||'',expires,time,time),
    db.prepare('INSERT INTO recruitment_offer_approval_links(account_group_id,approval_id,application_id,offer_draft_id,approver_user_id,snapshot_json,snapshot_hash,request_key,request_hash,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,id,input.applicationId,input.draftId,input.approverUserId,JSON.stringify(snap),await digest(JSON.stringify(snap)),requestKey,hash,expires,time,time),
    db.prepare("INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,metadata,created_at,updated_at) VALUES(?,?,?,?,'approval','','approval',?,'录用审批','','high','pending',?,?,?,?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,assigned.scope.actorUsername,id,expires,JSON.stringify({approvalId:id,entityType:'recruitment-offer',entityId:input.applicationId,sourcePath}),time,time),
    audit(db,scope,id,'submit_offer_approval',time),notice(db,scope,id,assigned.scope.actorUsername,time),
  ];
  try{await runTenantTransaction(db,scope,[...statements,prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[assigned.scope.actorUsername]})],{requiredChanges:statements.map((_,i)=>i),checks:[recruitmentAuthorizationCheck(db,scope,auth),scopeCheck(db,assigned.scope),...snapshotChecks(db,scope,snap),check(db,scope,'EXISTS(SELECT 1 FROM recruitment_offer_approval_policy WHERE account_group_id=? AND version=? AND accept_new_requests=1)',policy.version)]});}
  catch(error){
    if(!(error instanceof Error&&/UNIQUE constraint failed/.test(error.message)))throw error;
    const replay=await db.prepare('SELECT approval_id,request_hash FROM recruitment_offer_approval_links WHERE account_group_id=? AND request_key=?').bind(scope.accountGroupId,requestKey).first<{approval_id:string;request_hash:string}>();
    if(!replay||replay.request_hash!==hash)throw conflict();
    await approver(db,scope,input.approverUserId,String(app.requisition_id));return getOfferApproval(db,scope,replay.approval_id);
  }
  return getOfferApproval(db,scope,id);
}
export async function decideOfferApproval(db:D1Database,scope:TenantScope,input:DecideInput,now=new Date()):Promise<OfferApprovalView>{
  const auth=await recruitmentAuthorizationSnapshot(db,scope),row=await rowFor(db,scope,input.approvalId),app=await application(db,scope,String(row.application_id));
  if(row.approver_user_id!==scope.actorUserId||row.requester_username===scope.actorUsername)throw expectedHttpError('access_denied');
  const comment=validateDecisionComment(input.decision,input.comment),key=text(input.requestKey),hash=await digest(JSON.stringify({decision:input.decision,comment,actor:scope.actorUserId}));
  if(row.decision_request_key===key&&row.decision_request_hash!==hash)throw conflict();
  if(row.status===input.decision){if(row.decision_request_hash!==hash)throw conflict();return getOfferApproval(db,scope,input.approvalId);}
  const time=now.toISOString();if(row.status!=='pending'||Number(row.version)!==input.expectedVersion||time>=String(row.expires_at)||row.retired_at||!await matches(db,scope,app,row))throw conflict();
  const snap=JSON.parse(String(row.snapshot_json)) as OfferSnapshot;
  const statements=[
    db.prepare("INSERT INTO forge_approval_decision_claims(account_group_id,approval_id,decision,result_id,result_metadata,decided_by,decided_at,created_at,updated_at) VALUES(?,?,?,?,'{}',?,?,?,?)").bind(scope.accountGroupId,input.approvalId,input.decision,input.approvalId,scope.actorUsername,time,time,time),
    db.prepare("UPDATE forge_approvals SET status=?,comment=?,decided_at=?,updated_at=? WHERE account_group_id=? AND id=? AND status='pending' AND approver_username=?").bind(input.decision,comment,time,time,scope.accountGroupId,input.approvalId,scope.actorUsername),
    db.prepare("UPDATE recruitment_offer_approval_links SET version=version+1,retired_at=?,decision_request_key=?,decision_request_hash=?,updated_at=? WHERE account_group_id=? AND approval_id=? AND version=? AND retired_at='' AND approver_user_id=?").bind(input.decision==='approved'?'':time,key,hash,time,scope.accountGroupId,input.approvalId,input.expectedVersion,scope.actorUserId),
    db.prepare("UPDATE forge_action_items SET status='completed',version=version+1,updated_at=? WHERE account_group_id=? AND source_type='approval' AND source_id=? AND item_type='approval' AND status<>'completed' AND deleted_at=''").bind(time,scope.accountGroupId,input.approvalId),
    audit(db,scope,input.approvalId,`offer_${input.decision}`,time),notice(db,scope,input.approvalId,String(row.requester_username),time),
  ];
  try{await runTenantTransaction(db,scope,[...statements,prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[scope.actorUsername,String(row.requester_username)]})],{requiredChanges:statements.map((_,i)=>i),checks:[recruitmentAuthorizationCheck(db,scope,auth),...snapshotChecks(db,scope,snap)]});}
  catch(error){
    const current=await rowFor(db,scope,input.approvalId);
    if(current.status!==input.decision||current.decision_request_hash!==hash)throw error instanceof Error&&/UNIQUE constraint failed/.test(error.message)?conflict():error;
    if(current.approver_user_id!==scope.actorUserId)throw expectedHttpError('access_denied');
  }
  return getOfferApproval(db,scope,input.approvalId);
}
export async function revokeOfferApproval(db:D1Database,scope:TenantScope,input:RevokeInput,now=new Date()):Promise<OfferApprovalView>{
  const auth=await recruitmentAuthorizationSnapshot(db,scope),row=await rowFor(db,scope,input.approvalId);await application(db,scope,String(row.application_id));
  const reason=text(input.reason,2000),key=text(input.requestKey),hash=await digest(JSON.stringify({reason,actor:scope.actorUserId}));
  if(row.status==='revoked'&&row.decision_request_key===key&&row.decision_request_hash===hash)return getOfferApproval(db,scope,input.approvalId);
  if(!['pending','approved'].includes(String(row.status))||row.consumed_at||row.version!==input.expectedVersion)throw conflict();
  const time=now.toISOString(),statements=[db.prepare("UPDATE recruitment_offer_approval_links SET retired_at=?,version=version+1,decision_request_key=?,decision_request_hash=?,updated_at=? WHERE account_group_id=? AND approval_id=? AND version=? AND consumed_at='' AND retired_at=''").bind(time,key,hash,time,scope.accountGroupId,input.approvalId,input.expectedVersion),db.prepare("UPDATE forge_approvals SET status='revoked',comment=?,updated_at=? WHERE account_group_id=? AND id=? AND status IN ('pending','approved')").bind(reason,time,scope.accountGroupId,input.approvalId),db.prepare("UPDATE forge_action_items SET status='completed',version=version+1,updated_at=? WHERE account_group_id=? AND source_type='approval' AND source_id=? AND item_type='approval' AND deleted_at=''").bind(time,scope.accountGroupId,input.approvalId),audit(db,scope,input.approvalId,'revoke_offer_approval',time)];
  await runTenantTransaction(db,scope,[...statements,prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[String(row.approver_username)]})],{requiredChanges:statements.map((_,i)=>i),checks:[recruitmentAuthorizationCheck(db,scope,auth)]});return getOfferApproval(db,scope,input.approvalId);
}
export async function prepareOfferSendGuard(db:D1Database,scope:TenantScope,input:{applicationId:string;approvalId:string;expectedApprovalVersion:number;expectedApplicationVersion:number},now:string){
  const auth=await recruitmentAuthorizationSnapshot(db,scope),app=await application(db,scope,input.applicationId),row=await rowFor(db,scope,input.approvalId);
  const assigned=await approver(db,scope,String(row.approver_user_id),String(app.requisition_id));
  if(row.application_id!==input.applicationId||Number(row.version)!==input.expectedApprovalVersion||Number(app.version)!==input.expectedApplicationVersion||row.retired_at||!canConsumeApproval({status:row.status as OfferApprovalStatus,consumedAt:String(row.consumed_at),expiresAt:String(row.expires_at),now,snapshotMatches:await matches(db,scope,app,row)}))throw conflict();
  return {checks:[recruitmentAuthorizationCheck(db,scope,auth),scopeCheck(db,assigned.scope),...snapshotChecks(db,scope,JSON.parse(String(row.snapshot_json))),check(db,scope,"EXISTS(SELECT 1 FROM forge_approvals WHERE account_group_id=? AND id=? AND status='approved' AND approver_username=?)",input.approvalId,assigned.scope.actorUsername)],consume:db.prepare("UPDATE recruitment_offer_approval_links SET consumed_at=?,retired_at=?,version=version+1,updated_at=? WHERE account_group_id=? AND approval_id=? AND application_id=? AND version=? AND consumed_at='' AND retired_at=''").bind(now,now,now,scope.accountGroupId,input.approvalId,input.applicationId,input.expectedApprovalVersion)};
}
export async function offerTransitionGuard(db:D1Database,scope:TenantScope,input:{applicationId:string;approvalId?:string;expectedApprovalVersion?:number;expectedApplicationVersion:number;sentAt?:string;evidence?:string},now:string){
  const policy=await getOfferApprovalPolicy(db,scope);if(!policy.enforcementEnabledAt)return {checks:[check(db,scope,"NOT EXISTS(SELECT 1 FROM recruitment_offer_approval_policy WHERE account_group_id=? AND enforcement_enabled_at<>'')")],consume:null};
  if(!input.approvalId||!input.sentAt||!Number.isFinite(Date.parse(input.sentAt))||Date.parse(input.sentAt)>Date.parse(now)||!input.evidence?.trim())throw conflict();
  return prepareOfferSendGuard(db,scope,{...input,approvalId:input.approvalId,expectedApprovalVersion:Number(input.expectedApprovalVersion)},now);
}
