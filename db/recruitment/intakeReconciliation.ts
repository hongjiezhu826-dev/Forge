import type { TenantScope } from '../accountGroupTypes';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { hasRecruitmentWorkbenchAccessWithDb, recruitmentWorkbenchAccessGuard } from './policy';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { prepareDirectPositionBridge, noActivePositionApplication } from './directPosition';
import { intakeIdentityEvidence, matchIntakeIdentity, normalizeIntakePositionTitle, readIntakeCandidateProfile, type IntakeRegistration } from './intakeIdentity';
import { backfillCandidateIdentityKeys, readIntakeIdentityMatches } from './candidateIdentityKeys';
import { hasSafeMergeHistory, mergeExternalCandidate } from './mergeExternalCandidate';

type Candidate = {id:string;name:string;phone:string;email:string;current_title:string;profile_payload:string;version:number;status:string};
type Position = {id:string;title:string;department:string};
function profile(row:Candidate) { return readIntakeCandidateProfile(row.profile_payload) ?? {}; }
function registration(row:Candidate):IntakeRegistration { return profile(row).externalRegistration ?? {}; }
function positionTask(c:Candidate) { const tasks=profile(c).intakePositionTasks; return Array.isArray(tasks)?tasks.find(t=>t?.status==='pending'):undefined; }
function reasons(a:Candidate,b:Candidate) {
 const reg=registration(a), e=intakeIdentityEvidence({name:a.name,phone:a.phone,email:a.email,birthDate:reg.birthDate,idNumber:reg.idNumber},b);
 if(!e.related) return [];
 return [[e.sameName,'姓名相同'],[e.samePhone,'电话相同'],[e.sameEmail,'邮箱相同'],[e.sameId,'证件号码相同'],[e.sameBirthDate,'出生日期相同'],[e.conflict,'身份信息冲突']].filter(([yes])=>yes).map(([,label])=>label as string);
}
async function authorize(db:D1Database,scope:TenantScope) {
 const live=await revalidateTenantScope(db,scope);
 if(!await hasRecruitmentWorkbenchAccessWithDb(db,live)) throw expectedHttpError('access_denied');
 return live;
}
function workbenchCheck(db:D1Database,scope:TenantScope) { const guard=recruitmentWorkbenchAccessGuard(scope); return tenantTransactionCheck(db,guard.sql,...guard.bindings); }
async function rows(db:D1Database,scope:TenantScope) {
 const [c,p]=await Promise.all([
  db.prepare("SELECT id,name,phone,email,current_title,profile_payload,version,status FROM recruitment_candidates WHERE account_group_id=? AND deleted_at='' ORDER BY id").bind(scope.accountGroupId).all<Candidate>(),
  db.prepare("SELECT id,title,department FROM recruitment_positions WHERE account_group_id=? AND deleted_at='' AND status='active' ORDER BY id").bind(scope.accountGroupId).all<Position>(),
 ]);
 return {candidates:c.results || [],positions:p.results || []};
}
function item(c:Candidate,all:Candidate[],positions:Position[]) {
 const reg=registration(c), task=positionTask(c), title=task?.positionTitle || (typeof reg.positionTitle==='string'?reg.positionTitle:'');
 const matches=task || identityDistinct(c)?[]:all.filter(x=>x.id!==c.id).map(x=>{const e=intakeIdentityEvidence({name:c.name,phone:c.phone,email:c.email,birthDate:reg.birthDate,idNumber:reg.idNumber},x);return {candidateId:x.id,name:x.name,currentTitle:x.current_title,source:profile(x).source || '',canMerge:!e.conflict && x.status==='active',reasons:reasons(c,x)};}).filter(x=>x.reasons.length);
 const positionStatus=profile(c).intakeReview?.positionStatus || profile(c).intakeReview?.status;
 return {candidateId:c.id,name:c.name,version:c.version,positionTitle:title,currentTitle:c.current_title,canSelectPosition:!!task || !['chosen','reserved','linked'].includes(positionStatus ?? ''),matches,positions:positions.filter(x=>normalizeIntakePositionTitle(x.title)===normalizeIntakePositionTitle(title) && !!title),issue: matches.length?'存在可能重复的人才记录，需要核对身份。':undefined};
}
function identityDistinct(c:Candidate) { const review=profile(c).intakeReview; return review?.identityStatus==='distinct' || review?.status==='distinct'; }
function eligible(c:Candidate,all:Candidate[]) {
 const p=profile(c), review=p.intakeReview;
 if(positionTask(c)) return true;
 if(!p.externalRegistration || p.libraryEntrySource!=='external_registration') return false;
 const identityPending=!identityDistinct(c) && all.some(x=>x.id!==c.id && reasons(c,x).length>0);
 return identityPending || !['reserved','linked'].includes(review?.positionStatus || review?.status || '');
}
export async function reviewIntake(db:D1Database,scope:TenantScope,cursor='') {
 await authorize(db,scope); const {candidates,positions}=await rows(db,scope);
 const sources=candidates.filter(c=>eligible(c,candidates)&&c.id>cursor).slice(0,51), page=sources.slice(0,50);
 const items=await Promise.all(page.map(async c=>{
  const finding=item(c,candidates,positions);
  if(finding.matches.length && !await hasSafeMergeHistory(db,scope.accountGroupId,c.id)) { finding.issue='历史记录涉及招聘流程或其他关联，请人工核对，暂不能自动合并。'; finding.matches=finding.matches.map(m=>({...m,canMerge:false})); }
  else if(finding.positionTitle && finding.positions.length!==1) finding.issue='登记岗位无法唯一匹配，请先核对岗位。';
  if(finding.positions.length===1) {
   const ended=await db.prepare("SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? AND (a.status<>'active' OR a.deleted_at<>'') LIMIT 1").bind(scope.accountGroupId,c.id,finding.positions[0].id).first();
   if(ended) finding.issue='该岗位已有结束的申请，请人工核对。';
  }
  return finding;
 }));
 return {items,nextCursor:sources.length>50?page[page.length-1].id:null};
}
async function link(db:D1Database,scope:TenantScope,c:Candidate,positionId:string,automatic=false,keepReview=false,matchedTargetId='',ensureUnique=false) {
 const authorization=await recruitmentAuthorizationSnapshot(db,scope), time=new Date().toISOString();
 const positionsSql="SELECT json_group_array(json_array(id,title,status,version,deleted_at)) snapshot FROM (SELECT id,title,status,version,deleted_at FROM recruitment_positions WHERE account_group_id=?1 ORDER BY id)";
 const positionsSnapshot=await db.prepare(positionsSql).bind(scope.accountGroupId).first<{snapshot:string}>();
 if(automatic || ensureUnique) {
  const title=positionTask(c)?.positionTitle || registration(c).positionTitle, reviewed=profile(c).intakeReview?.positionId;
  const requested=positionTask(c)?.requestedPositionId;
  if(!reviewed || positionTask(c)) { const current=await rows(db,scope);const choices=current.positions.filter(p=>requested?p.id===requested:title && normalizeIntakePositionTitle(p.title)===normalizeIntakePositionTitle(title));if(choices.length!==1 || choices[0].id!==positionId) throw expectedHttpError('state_conflict'); }
 }
 const reg=registration(c);
 const identity={name:c.name,phone:c.phone,email:c.email,birthDate:reg.birthDate,idNumber:reg.idNumber};
 const matches=automatic && !identityDistinct(c) ? await readIntakeIdentityMatches(db,scope.accountGroupId,identity,c.id) : null;
 if(matches) {
   const match=matchIntakeIdentity(identity,matches.candidates);
   if(matchedTargetId ? match.kind!=='match' || match.candidateId!==matchedTargetId : match.kind!=='new') throw expectedHttpError('state_conflict');
 }
 const actor={userId:scope.actorUserId,username:scope.actorUsername,role:scope.effectiveRole,accountGroup:scope};
 const bridge=await prepareDirectPositionBridge(db,actor,positionId,undefined,time);
 if(bridge.position.status!=='active') throw expectedHttpError('state_conflict');
 const roleChecks=[tenantTransactionCheck(db,`(${positionsSql})=?2`,scope.accountGroupId,positionsSnapshot?.snapshot),tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? AND (a.status<>'active' OR a.deleted_at<>''))",scope.accountGroupId,c.id,positionId)];
 const ended=await db.prepare("SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? AND (a.status<>'active' OR a.deleted_at<>'') LIMIT 1").bind(scope.accountGroupId,c.id,positionId).first();
 if(ended) throw expectedHttpError('state_conflict');
 const p=profile(c), task=positionTask(c), id=crypto.randomUUID(), next=JSON.stringify(task?{...p,intakePositionTasks:p.intakePositionTasks!.map(t=>t.sourceCandidateId===task.sourceCandidateId && t.status==='pending'?{...t,status:'linked',positionId}:t)}:{...p,intakeReview:{...p.intakeReview,identityStatus:identityDistinct(c)?'distinct':p.intakeReview?.identityStatus,positionStatus:'linked',status:keepReview||p.intakeReview?.status==='pending_review'?'pending_review':'linked',positionId}});
 const existing=await db.prepare("SELECT a.id FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? AND a.status='active' AND a.deleted_at='' LIMIT 1").bind(scope.accountGroupId,c.id,positionId).first<{id:string}>();
 if(existing) {
  await runTenantTransaction(db,scope,[db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(next,time,scope.accountGroupId,c.id,c.version),db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'intake_link_position','candidate',?,'{}','{}',?,?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,c.id,JSON.stringify({positionId,applicationId:existing.id}),time)],{requiredChanges:[0,1],checks:[workbenchCheck(db,scope),recruitmentAuthorizationCheck(db,scope,authorization),...bridge.checks,...roleChecks,tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND l.position_id=? AND a.status='active' AND a.deleted_at='')",scope.accountGroupId,existing.id,c.id,positionId),...(matches?[matches.check]:[])]});
  return;
 }
 const statements=[...bridge.statements,
  db.prepare("INSERT INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at) VALUES(?,?,'',?,?,'screening','active','external_registration',?,1,'',?,?,?)").bind(scope.accountGroupId,id,c.id,bridge.requisitionId,scope.actorUsername,scope.actorUsername,time,time),
  db.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?,?,?,'','screening','历史外部登记关联岗位','',?,'',?)").bind(scope.accountGroupId,crypto.randomUUID(),id,scope.actorUsername,time),
  db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(next,time,scope.accountGroupId,c.id,c.version),
  db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'intake_link_position','candidate',?,'{}','{}',?,?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,c.id,JSON.stringify({positionId,applicationId:id}),time),
 ];
 await runTenantTransaction(db,scope,statements,{requiredChanges:[3,4,5,6],checks:[workbenchCheck(db,scope),recruitmentAuthorizationCheck(db,scope,authorization),...bridge.checks,...roleChecks,noActivePositionApplication(db,scope.accountGroupId,positionId,c.id),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')",scope.accountGroupId,c.id,c.version),...(matches?[matches.check]:[])]});
}
export async function actOnIntake(db:D1Database,scope:TenantScope,body:unknown) {
 await authorize(db,scope);
 if(!body || typeof body!=='object' || Array.isArray(body)) throw expectedHttpError('invalid_request');
 const input=body as Record<string,unknown>;
 if(input.action==='reconcile') {
  await backfillCandidateIdentityKeys(db,scope,new Date().toISOString());
  const {candidates,positions}=await rows(db,scope); const cursor=typeof input.cursor==='string'?input.cursor:'';
  const batch=candidates.filter(c=>eligible(c,candidates)&&c.id>cursor).slice(0,51), page=batch.slice(0,50); let linked=0,merged=0;
  for(const c of page) {
   try {
   const task=positionTask(c);
   if(task) { const choices=positions.filter(p=>task.requestedPositionId?p.id===task.requestedPositionId:normalizeIntakePositionTitle(p.title)===normalizeIntakePositionTitle(task.positionTitle)); if(choices.length===1) {await link(db,scope,c,choices[0].id,false,false,'',true);linked++;} continue; }
   const reg=registration(c), others=candidates.filter(x=>x.id!==c.id);
   const match=identityDistinct(c)?{kind:'new' as const}:matchIntakeIdentity({name:c.name,phone:c.phone,email:c.email,birthDate:reg.birthDate,idNumber:reg.idNumber},others);
   const reviewedPosition=profile(c).intakeReview?.positionId;
   const choices=positions.filter(p=>reviewedPosition?p.id===reviewedPosition:reg.positionTitle && normalizeIntakePositionTitle(p.title)===normalizeIntakePositionTitle(reg.positionTitle));
   if(match.kind==='match') {
    let version=c.version;
    // An unlinked registration must retain its actual intended role before its
    // duplicate candidate is hidden. Unresolved or complex history stays reviewable.
    let pendingPosition='';
    if(reg.positionTitle && profile(c).intakeReview?.positionStatus!=='reserved') {
     if(!await hasSafeMergeHistory(db,scope.accountGroupId,c.id)) continue;
     const application=await db.prepare("SELECT a.id,l.position_id FROM recruitment_applications a LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND a.deleted_at='' LIMIT 1").bind(scope.accountGroupId,c.id).first<{id:string;position_id:string|null}>();
     if(choices.length!==1 || application && application.position_id!==choices[0].id) pendingPosition=reg.positionTitle;
     else if(!application) { await link(db,scope,c,choices[0].id,true,true,match.candidateId); version++; linked++; }
    }
    if(await mergeExternalCandidate(db,scope,c.id,match.candidateId,version,pendingPosition)) merged++;
    continue;
   }
   if(match.kind==='new' && choices.length===1) { await link(db,scope,c,choices[0].id,true); linked++; }
   } catch(error) {
    if(typeof error==='object' && error!==null && 'status' in error && error.status===409) continue;
    throw error;
   }
  }
  const result=await reviewIntake(db,scope,cursor);
  const ids=new Set(page.map(c=>c.id)),items=result.items.filter(i=>ids.has(i.candidateId));
  return {merged,linked,review:items.length,items,nextCursor:batch.length>50?page[page.length-1].id:null};
 }
 if(typeof input.candidateId!=='string' || !Number.isInteger(input.version)) throw expectedHttpError('invalid_request');
 const {candidates,positions}=await rows(db,scope), c=candidates.find(x=>x.id===input.candidateId);
 if(!c || !eligible(c,candidates)) throw expectedHttpError('resource_not_found');
 if(c.version!==input.version) throw expectedHttpError('state_conflict');
 const task=positionTask(c);
 if(task && input.action==='reserve') {
  const authorization=await recruitmentAuthorizationSnapshot(db,scope),time=new Date().toISOString(),p=profile(c);
  const next=JSON.stringify({...p,intakePositionTasks:p.intakePositionTasks!.map(t=>t.sourceCandidateId===task.sourceCandidateId && t.status==='pending'?{...t,status:'reserved'}:t)});
  await runTenantTransaction(db,scope,[db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(next,time,scope.accountGroupId,c.id,c.version),db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'intake_reserve','candidate',?,'{}','{}','{}',?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,c.id,time)],{requiredChanges:[0,1],checks:[recruitmentAuthorizationCheck(db,scope,authorization)]});
  return {candidateId:c.id};
 }
 if(input.action==='link_position') {
  if(typeof input.positionId!=='string') throw expectedHttpError('invalid_request');
  const reg=registration(c),pending=!task && !identityDistinct(c) && matchIntakeIdentity({name:c.name,phone:c.phone,email:c.email,birthDate:reg.birthDate,idNumber:reg.idNumber},candidates.filter(x=>x.id!==c.id)).kind!=='new';
  if(pending) {
   if(!positions.some(p=>p.id===input.positionId)) throw expectedHttpError('state_conflict');
   const authorization=await recruitmentAuthorizationSnapshot(db,scope),time=new Date().toISOString(),p=profile(c);
   const next=JSON.stringify({...p,intakeReview:{...p.intakeReview,status:'pending_review',positionStatus:'chosen',positionId:input.positionId}});
   await runTenantTransaction(db,scope,[db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(next,time,scope.accountGroupId,c.id,c.version),db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'intake_choose_position','candidate',?,'{}','{}',?,?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,c.id,JSON.stringify({positionId:input.positionId}),time)],{requiredChanges:[0,1],checks:[workbenchCheck(db,scope),recruitmentAuthorizationCheck(db,scope,authorization),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND status='active' AND deleted_at='')",scope.accountGroupId,input.positionId)]});
  } else await link(db,scope,c,input.positionId);
  return {candidateId:c.id};
 }
 if(input.action==='merge') {
  if(typeof input.targetCandidateId!=='string') throw expectedHttpError('invalid_request');
  const reg=registration(c), target=candidates.find(x=>x.id===input.targetCandidateId);
  const evidence=target && intakeIdentityEvidence({name:c.name,phone:c.phone,email:c.email,birthDate:reg.birthDate,idNumber:reg.idNumber},target);
  if(!evidence?.related || evidence.conflict || !await hasSafeMergeHistory(db,scope.accountGroupId,c.id)) throw expectedHttpError('state_conflict');
  let version=c.version,pendingPosition='';
  if(reg.positionTitle && profile(c).intakeReview?.positionStatus!=='reserved') {
   const reviewedPosition=profile(c).intakeReview?.positionId;
   const choices=positions.filter(p=>reviewedPosition?p.id===reviewedPosition:normalizeIntakePositionTitle(p.title)===normalizeIntakePositionTitle(reg.positionTitle));
   const application=await db.prepare("SELECT a.id,l.position_id FROM recruitment_applications a LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND a.deleted_at='' LIMIT 1").bind(scope.accountGroupId,c.id).first<{id:string;position_id:string|null}>();
   if(choices.length!==1 || application && application.position_id!==choices[0].id) pendingPosition=reg.positionTitle;
   else if(!application) {await link(db,scope,c,choices[0].id,false,true);version++;}
  }
  if(!await mergeExternalCandidate(db,scope,c.id,input.targetCandidateId,version,pendingPosition,true)) throw expectedHttpError('state_conflict');
  return {candidateId:input.targetCandidateId};
 }
 if(input.action!=='reserve' && input.action!=='distinct') throw expectedHttpError('invalid_request');
 const authorization=await recruitmentAuthorizationSnapshot(db,scope),time=new Date().toISOString();
 const p=profile(c), identityPending=!identityDistinct(c) && candidates.some(x=>x.id!==c.id && reasons(c,x).length>0);
 const next=JSON.stringify({...p,intakeReview:{...p.intakeReview,...(input.action==='reserve'?{positionStatus:'reserved'}:{identityStatus:'distinct'}),status:input.action==='reserve' && identityPending?'pending_review':input.action==='reserve'?'reserved':'distinct'}});
 await runTenantTransaction(db,scope,[db.prepare("UPDATE recruitment_candidates SET profile_payload=?,status=CASE WHEN ?='distinct' THEN 'active' ELSE status END,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(next,input.action,time,scope.accountGroupId,c.id,c.version),db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,'candidate',?,'{}','{}','{}',?)").bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,`intake_${input.action}`,c.id,time)],{requiredChanges:[0,1],checks:[recruitmentAuthorizationCheck(db,scope,authorization)]});
 return {candidateId:c.id};
}
