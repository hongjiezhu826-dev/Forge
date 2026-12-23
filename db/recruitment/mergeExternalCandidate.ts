import type { TenantScope } from '../accountGroupTypes';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { intakeIdentityEvidence, matchIntakeIdentity, readIntakeCandidateProfile, type IntakeIdentityCandidate } from './intakeIdentity';
import { recruitmentWorkbenchAccessGuard } from './policy';
import { readIntakeIdentityMatches, refreshCandidateIdentityKeys } from './candidateIdentityKeys';

type Row=IntakeIdentityCandidate & {legacy_id:string;created_at:string};
type Application={id:string;version:number;requisition_id:string;current_stage:string;status:string;legacy_id:string};
// These predicates are repeated in the commit batch so a concurrently created
// downstream record cannot be orphaned by the merge.
const SAFE=`NOT EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=?1 AND id=?2 AND legacy_id<>'')
 AND NOT EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=?1 AND source_candidate_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=?1 AND candidate_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_background_checks WHERE account_group_id=?1 AND candidate_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_recommendations WHERE account_group_id=?1 AND candidate_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives WHERE account_group_id=?1 AND candidate_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_legacy_id_map WHERE account_group_id=?1 AND target_id=?2 AND target_type='candidate')
 AND NOT EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=?1 AND subject_type='candidate' AND subject_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_extraction_runs e JOIN recruitment_documents d ON d.account_group_id=e.account_group_id AND d.id=e.document_id WHERE d.account_group_id=?1 AND d.entity_type='candidate' AND d.entity_id=?2)
 AND NOT EXISTS(SELECT 1 FROM recruitment_applications a WHERE a.account_group_id=?1 AND a.candidate_id=?2 AND (a.deleted_at<>'' OR a.legacy_id<>'' OR a.status<>'active' OR a.current_stage<>'screening'
 OR EXISTS(SELECT 1 FROM recruitment_interviews i WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_decisions d WHERE d.account_group_id=a.account_group_id AND d.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_offer_deliveries o WHERE o.account_group_id=a.account_group_id AND o.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_background_checks b WHERE b.account_group_id=a.account_group_id AND b.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_recommendations r WHERE r.account_group_id=a.account_group_id AND r.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_documents d WHERE d.account_group_id=a.account_group_id AND d.entity_type='application' AND d.entity_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs z WHERE z.account_group_id=a.account_group_id AND z.application_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_legacy_id_map m WHERE m.account_group_id=a.account_group_id AND m.target_type='application' AND m.target_id=a.id)
 OR EXISTS(SELECT 1 FROM recruitment_stage_events e WHERE e.account_group_id=a.account_group_id AND e.application_id=a.id AND (e.from_stage<>'' OR e.to_stage<>'screening'))))
 AND (SELECT count(*) FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2)<=1`;

export async function hasSafeMergeHistory(db:D1Database,group:string,sourceId:string) {
 const row=await db.prepare(`SELECT (${SAFE}) AS safe`).bind(group,sourceId).first<{safe:number}>();
 return Boolean(row?.safe);
}

/** Returns false when protected history requires review; no records are changed. */
export async function mergeExternalCandidate(db:D1Database,scope:TenantScope,sourceId:string,targetId:string,sourceVersion:number,pendingPositionTitle='',manualVerified=false):Promise<boolean> {
 if(sourceId===targetId) return false;
 const group=scope.accountGroupId;
 const source=await db.prepare("SELECT id,name,email,phone,version,profile_payload,legacy_id,created_at FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='' AND version=?").bind(group,sourceId,sourceVersion).first<Row>();
 const target=await db.prepare("SELECT id,name,email,phone,version,profile_payload,legacy_id,created_at FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='' AND status='active'").bind(group,targetId).first<Row>();
 if(!source || !target || source.legacy_id) return false;
 const original=readIntakeCandidateProfile(source.profile_payload);
 const destination=readIntakeCandidateProfile(target.profile_payload) ?? {};
 const reg=original?.externalRegistration;
 if(!reg || original.libraryEntrySource!=='external_registration' || original.intakeReview?.identityStatus==='distinct' || original.intakeReview?.status==='distinct') return false;
 if(!manualVerified && destination.libraryEntrySource==='external_registration' && targetId>sourceId) return false;
 const identity={name:source.name,phone:source.phone,email:source.email,birthDate:reg.birthDate,idNumber:reg.idNumber};
 const matches=manualVerified ? null : await readIntakeIdentityMatches(db,group,identity,sourceId);
 if(matches) {
  const match=matchIntakeIdentity(identity,matches.candidates);
  if(match.kind!=='match' || match.candidateId!==targetId) return false;
 } else {
  const evidence=intakeIdentityEvidence(identity,target);
  if(!evidence.related || evidence.conflict) return false;
 }
 if(!await hasSafeMergeHistory(db,group,sourceId)) return false;
 const app=await db.prepare("SELECT id,version,requisition_id,current_stage,status,legacy_id FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND deleted_at='' ").bind(group,sourceId).first<Application>();
 const position=app ? await db.prepare("SELECT position_id FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=?").bind(group,app.requisition_id).first<{position_id:string}>() : null;
 const rolePredicate=position?"SELECT json_group_array(json_array(a.id,a.status,a.deleted_at,a.version)) FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=?1 AND a.candidate_id=?2 AND l.position_id=?3":"SELECT json_group_array(json_array(id,status,deleted_at,version)) FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2 AND requisition_id=?3";
 const roleKey=position?.position_id || app?.requisition_id || '';
 const roleSnapshot=app?await db.prepare(rolePredicate).bind(group,targetId,roleKey).first<Record<string,string>>():null;
 const targetApps=app ? position ? await db.prepare("SELECT a.id,a.status,a.deleted_at,a.requisition_id FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=?").bind(group,targetId,position.position_id).all<{id:string;status:string;deleted_at:string;requisition_id:string}>() : await db.prepare("SELECT id,status,deleted_at,requisition_id FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND requisition_id=?").bind(group,targetId,app.requisition_id).all<{id:string;status:string;deleted_at:string;requisition_id:string}>() : {results:[]};
 if(targetApps.results.some(a=>a.status!=='active' || a.deleted_at!=='')) return false;
 const existing=targetApps.results[0] || null;
 const now=new Date().toISOString();
 const invite=await db.prepare("SELECT id,submitted_at FROM recruitment_intake_invites WHERE account_group_id=? AND candidate_id=? AND submitted_at<>'' ORDER BY submitted_at,id LIMIT 1").bind(group,sourceId).first<{id:string;submitted_at:string}>();
 const history=Array.isArray(destination.externalRegistrationHistory)?destination.externalRegistrationHistory:[];
 const incoming=[{sourceCandidateId:sourceId,...invite?{inviteId:invite.id}:{},submittedAt:invite?.submitted_at || source.created_at || reg.filledAt || '',registration:reg},...(Array.isArray(original.externalRegistrationHistory)?original.externalRegistrationHistory:[])];
 const positionTasks=Array.isArray(destination.intakePositionTasks)?destination.intakePositionTasks:[];
 const targetProfile=JSON.stringify({...destination,externalRegistrationHistory:[...history,...incoming],...(pendingPositionTitle?{intakePositionTasks:[...positionTasks,{sourceCandidateId:sourceId,positionTitle:pendingPositionTitle,status:'pending'}]}:{})});
 const sourceProfile=JSON.stringify({...original,intakeMergedInto:targetId});
 const authorization=await recruitmentAuthorizationSnapshot(db,scope);
 const statements:D1PreparedStatement[]=[
  db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(targetProfile,now,group,targetId,target.version),
  db.prepare("UPDATE recruitment_documents SET entity_id=?,updated_at=? WHERE account_group_id=? AND entity_type='candidate' AND entity_id=?").bind(targetId,now,group,sourceId),
  db.prepare("UPDATE recruitment_intake_invites SET candidate_id=? WHERE account_group_id=? AND candidate_id=?").bind(targetId,group,sourceId),
 ];
 if(app) statements.push(existing
  ? db.prepare("UPDATE recruitment_applications SET deleted_at=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(now,now,group,app.id,app.version)
  : db.prepare("UPDATE recruitment_applications SET candidate_id=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(targetId,now,group,app.id,app.version));
 statements.push(db.prepare("UPDATE recruitment_candidates SET status='archived',deleted_at=?,profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(now,sourceProfile,now,group,sourceId,sourceVersion));
 statements.push(db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'merge_external_registration','candidate',?,?,?, ?,?)").bind(group,crypto.randomUUID(),scope.actorUsername,sourceId,source.profile_payload,sourceProfile,JSON.stringify({targetCandidateId:targetId,applicationId:app?.id || '',reusedApplicationId:existing?.id || ''}),now));
 const guard=recruitmentWorkbenchAccessGuard(scope);
 const checks=[recruitmentAuthorizationCheck(db,scope,authorization),tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,SAFE,group,sourceId),...(matches?[matches.check]:[]),tenantTransactionCheck(db,app?"EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND id=? AND version=? AND deleted_at='')":"NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=?)",...app?[group,sourceId,app.id,app.version]:[group,sourceId]),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND profile_payload=? AND deleted_at='')",group,targetId,target.version,target.profile_payload),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND profile_payload=? AND deleted_at='')",group,sourceId,sourceVersion,source.profile_payload)];
 if(app) {
  checks.push(tenantTransactionCheck(db,position?"EXISTS(SELECT 1 FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=? AND position_id=?)":"NOT EXISTS(SELECT 1 FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=?)",...position?[group,app.requisition_id,position.position_id]:[group,app.requisition_id]));
  const snapshotValue=roleSnapshot && Object.values(roleSnapshot)[0];
  checks.push(tenantTransactionCheck(db,`(${rolePredicate})=?4`,group,targetId,roleKey,snapshotValue));
  if(existing) checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND id=? AND status='active' AND deleted_at='')",group,targetId,existing.id));
  else checks.push(tenantTransactionCheck(db,position?"NOT EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=?)":"NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND requisition_id=?)",group,targetId,roleKey));
 }
 const identityWrites=await refreshCandidateIdentityKeys(db,group,{...target,profile_payload:targetProfile},now);
 await runTenantTransaction(db,scope,[...statements,...identityWrites],{requiredChanges:[0,...app?[3]:[],statements.length-2,statements.length-1],checks});
 return true;
}
