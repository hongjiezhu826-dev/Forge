import { interviewerAliasCheck } from "../interviewDirectory";
import { requireApplicationWorkflowFact } from '../applicationWorkflowFacts';
import type { TenantScope } from "../../accountGroupTypes";
import { tenantTransactionCheck } from "../../tenantTransactions";
import { recruitmentAuthorizationCheck } from "../tenancy";
import type { RecruitmentPersistenceCommand } from "../repository";
import type { OfferRecycleSnapshot } from "./recycle";
import { directoryInterviewerCheck } from "../interviewDirectory";
import { identicalApplicationArgs, identicalResumeApplication } from "../identicalResumeApplication";

const ROOTS: Record<string, string> = {
  position: "recruitment_positions", requisition: "recruitment_requisitions", candidate: "recruitment_candidates",
  application: "recruitment_applications", interview: "recruitment_interviews", feedback: "recruitment_interview_feedback",
  decision: "recruitment_decisions", document: "recruitment_documents", analysis: "recruitment_ai_analysis_runs",
  membership: "recruitment_memberships", assignment: "recruitment_assignments", participant: "recruitment_participants",
  offer: "recruitment_offer_deliveries",
};

export function recruitmentMutationChecks(database: D1Database, scope: TenantScope, command: RecruitmentPersistenceCommand,
  entityType: string, entityId: string) {
  const input = command.input;
  const checks = [recruitmentAuthorizationCheck(database, scope, command.authorizationSnapshot || "")];
  const check = (predicate: string, ...bindings: unknown[]) => checks.push(tenantTransactionCheck(database, predicate, ...bindings));
  const group = scope.accountGroupId;
  if (command.action==="create_application") {
    check(`NOT EXISTS(${identicalResumeApplication})`,
      ...identicalApplicationArgs(group,String(input.candidateId),String(input.positionId || ""),String(input.requisitionId)));
  }
  const recycleAction = ["restore_recycle_item", "purge_recycle_item"].includes(command.action);
  if (recycleAction) {
    check("EXISTS(SELECT 1 FROM recruitment_recycle_items WHERE account_group_id=? AND id=? AND entity_type=? AND entity_id=? AND status='active' AND deleted_at=?)",
      group, input.recycleId, entityType, entityId, input.recycleDeletedAt);
    for (const application of Array.isArray(input.applications) ? input.applications : []) {
      const row = application as Record<string, unknown>;
      check("EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND candidate_id=? AND deleted_at<>'')", group, row.id, entityId);
    }
  }
  // Permanent purge cascades: live requisitions and applications are deleted with their
  // entity instead of blocking the purge (user decision 2026-09-28). Infrastructure guards
  // (in-flight AI runs, active file IO) stay in the purge preparation layer.
  const createdType = command.action.startsWith("create_") ? command.action.slice(7)
    : command.action === "schedule_interview" ? "interview" : command.action === "submit_feedback" ? "feedback" : "";
  const refs = { positionId: "position", requisitionId: "requisition", candidateId: "candidate", applicationId: "application",
    interviewId: "interview", documentId: "document", analysisId: "analysis" };
  for (const [field, type] of Object.entries(refs)) {
    const id = typeof input[field] === "string" ? input[field] as string : "";
    if (!id || type === createdType || command.action==='create_application'&&input.positionId&&type==='requisition') continue;
    const active = ["position", "requisition", "candidate", "application", "document"].includes(type)
      && !(recycleAction && type === entityType) ? " AND deleted_at=''" : "";
    check(`EXISTS(SELECT 1 FROM ${ROOTS[type]} WHERE account_group_id=? AND id=?${active})`, group, id);
  }
  if (command.action === "delete_offer_delivery") {
    const snapshot = input.snapshotPayload as OfferRecycleSnapshot;
    check("EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=? AND id=? AND version=? AND status<>'sending')",
      group, entityId, snapshot.entity.version);
    check(`EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND requisition_id=?
      AND version=? AND deleted_at='' AND current_stage<>'hired')`, group, snapshot.applicationId,
    input.requisitionId, snapshot.applicationVersionBeforeDelete);
    // The Offer delete cascades to background checks, so the snapshot must still match the live rows.
    check("(SELECT count(*) FROM recruitment_background_checks WHERE account_group_id=? AND offer_id=?)=?",
      group, entityId, snapshot.backgroundChecks.length);
    for (const row of snapshot.backgroundChecks) {
      check(`EXISTS(SELECT 1 FROM recruitment_background_checks WHERE account_group_id=? AND offer_id=? AND id=? AND version=? AND status<>'sending')`,
        group, entityId, row.id, row.version);
    }
    if (snapshot.revertedApplicationStage) {
      check(`NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? AND id<>? AND status='accepted')`,
        group, snapshot.applicationId, entityId);
    }
  } else if (ROOTS[entityType] && !(entityType === "offer" && recycleAction) && createdType !== entityType && !["grant_role", "assign", "add_participant"].includes(command.action)) {
    check(`EXISTS(SELECT 1 FROM ${ROOTS[entityType]} WHERE account_group_id=? AND id=?)`, group, entityId);
    const before = input.beforeSnapshot && typeof input.beforeSnapshot === "object" ? input.beforeSnapshot as Record<string, unknown> : {};
    if (Number.isInteger(Number(before.version)) && Number(before.version) > 0) {
      check(`EXISTS(SELECT 1 FROM ${ROOTS[entityType]} WHERE account_group_id=? AND id=? AND version=?)`, group, entityId, before.version);
    }
  }
  const applicationId = createdType === "application" ? "" : String(input.applicationId || (entityType === "application" ? entityId : ""));
  const targetStage = command.action === 'transition_application' || command.action === 'create_decision' ? input.toStage : '';
  if (targetStage==='accepted') checks.push(requireApplicationWorkflowFact(database,group,applicationId,'legacyOffer',String(input.legacyOfferEventId || '')));
  if (input.recordSource === 'offline' && input.fromStage === 'offer' && targetStage === 'hired') {
    check(`COALESCE((SELECT idempotency_key FROM recruitment_stage_events WHERE account_group_id=? AND application_id=? AND to_stage='offer'
      ORDER BY created_at DESC,rowid DESC LIMIT 1),'') NOT LIKE 'native-offer:%'`,group,applicationId);
  }
  if (command.action==='schedule_interview' && input.afterInterviewId) checks.push(requireApplicationWorkflowFact(database,group,applicationId,'nextInterview',String(input.afterInterviewId)));
  if (input.recordSource === 'offline' || targetStage === 'offer' || targetStage === 'accepted' || targetStage === 'hired') {
    // Native sending and replies advance through their own transaction. Only actual arrival is manual.
    check(`NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries o WHERE o.account_group_id=? AND o.application_id=?
      AND o.status NOT IN ('revoked','rejected','declined') AND (? <> 'hired' OR o.status <> 'accepted'))`,group,applicationId,targetStage);
  }
  if(command.action==='create_application'&&input.positionId){
    check("EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='')",group,input.candidateId,input.expectedCandidateVersion);
    if(input.candidateVisibilityApplicationId)check(`EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
      WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND a.deleted_at='' AND r.deleted_at='' AND r.version=?)`,group,input.candidateVisibilityApplicationId,input.candidateId,input.candidateVisibilityRequisitionVersion);
  }
  if (applicationId) check(`EXISTS(SELECT 1 FROM recruitment_applications a
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
    WHERE a.account_group_id=? AND a.id=?)`, group, applicationId);
  if (command.action === "transition_application" && input.candidateProfilePayload) {
    check(`EXISTS(SELECT 1 FROM recruitment_candidates c JOIN recruitment_applications a ON a.account_group_id=c.account_group_id AND a.candidate_id=c.id
      WHERE c.account_group_id=? AND c.id=? AND c.version=? AND c.status=? AND c.deleted_at='' AND a.id=? AND a.deleted_at='')`,
      group, input.candidateId, input.expectedCandidateVersion, input.candidateStatusBefore, applicationId);
  }
  if (command.action === "transition_application" && input.restorationGuard) {
    const guard = input.restorationGuard as Record<string, unknown>;
    const positions = Array.isArray(guard.positions) ? guard.positions as Record<string, unknown>[] : [];
    const archives = Array.isArray(guard.archives) ? guard.archives as Record<string, unknown>[] : [];
    check(`EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
      WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND a.requisition_id=? AND a.current_stage=? AND a.version=? AND a.deleted_at=''
      AND r.version=? AND r.status=? AND r.deleted_at='')`, group, applicationId, input.candidateId, guard.requisitionId, input.fromStage,
      input.expectedVersion, guard.requisitionVersion, guard.requisitionStatus);
    check("(SELECT count(*) FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=?)=?", group, guard.requisitionId, positions.length);
    for (const position of positions) {
      check(`EXISTS(SELECT 1 FROM recruitment_position_requisitions l JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
        WHERE l.account_group_id=? AND l.id=? AND l.requisition_id=? AND l.position_id=? AND p.version=? AND p.status IN ('active','paused') AND p.deleted_at='')`,
        group, position.link_id, guard.requisitionId, position.position_id, position.version);
      check(`NOT EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
        WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? AND a.id<>? AND a.status='active' AND a.deleted_at='')`,
        group, input.candidateId, position.position_id, applicationId);
    }
    if (!positions.length) check("NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND requisition_id=? AND id<>? AND status='active' AND deleted_at='')",
      group, input.candidateId, guard.requisitionId, applicationId);
    check("(SELECT count(*) FROM recruitment_candidate_archives WHERE account_group_id=? AND application_id=? AND archive_type='resume_recycle' AND status='active')=?", group, applicationId, archives.length);
    for (const archive of archives) {
      check(`EXISTS(SELECT 1 FROM recruitment_candidate_archives WHERE account_group_id=? AND id=? AND application_id=? AND candidate_id=?
        AND archive_type='resume_recycle' AND status='active' AND source_stage=? AND archived_at=? AND updated_at=?)`,
        group, archive.id, applicationId, input.candidateId, archive.source_stage, archive.archived_at, archive.updated_at);
    }
  }
  for (const field of ["username", "hrbpUsername", "recruiterUsername"]) {
    if (!input[field] || typeof input[field] !== "string") continue;
    const username = input[field] as string;
    if (scope.platformRole === "platform_owner" && username.toLowerCase() === scope.actorUsername.toLowerCase()) continue;
    check(`EXISTS(SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id AND u.status='active'
      WHERE m.account_group_id=? AND m.status='active' AND m.role<>'visitor' AND lower(u.username)=lower(?)
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`, group, username);
  }
  const interviewers = typeof input.interviewerUsernames === "string" ? input.interviewerUsernames : JSON.stringify(input.interviewerUsernames || []);
  const directoryInterviewers = Array.isArray(input.directoryInterviewerRefs)
    ? input.directoryInterviewerRefs.filter((value): value is string => typeof value === 'string')
    : [];
  if (command.action === 'update_interview_meeting_link') {
    check(`EXISTS(SELECT 1 FROM recruitment_interviews i
      JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
      JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      WHERE i.account_group_id=? AND i.id=? AND i.application_id=? AND i.version=? AND i.status='scheduled')`,
      group, entityId, applicationId, input.expectedVersion);
  }
  if (command.action === 'complete_interview') {
    check("EXISTS(SELECT 1 FROM recruitment_interviews WHERE account_group_id=? AND id=? AND version=? AND status='scheduled')",
      group, entityId, input.expectedVersion);
  }
  if (command.action === 'submit_feedback') {
    const guard = input.feedbackGuard as { interviewVersion: number; previousVersion: number; roundNumber: number; reviewerNames:string };
    const reviewer = String(input.reviewer || scope.actorUsername);
    if (reviewer.toLowerCase() !== scope.actorUsername.toLowerCase() || reviewer.startsWith("feishu:"))
      checks.push(interviewerAliasCheck(database, group, scope.actorUserId, reviewer));
    check(`EXISTS(SELECT 1 FROM recruitment_interviews i WHERE i.account_group_id=? AND i.id=? AND i.version=? AND i.status='completed'
      AND i.round_number=? AND EXISTS(SELECT 1 FROM json_each(i.interviewer_usernames) j WHERE lower(j.value)=lower(?)))`,
      group,input.interviewId,guard.interviewVersion,guard.roundNumber,reviewer);
    check(`(SELECT COALESCE(max(version),0) FROM recruitment_interview_feedback WHERE account_group_id=? AND interview_id=?
      AND lower(reviewer_username) IN (SELECT value FROM json_each(?)))=?`,group,input.interviewId,guard.reviewerNames,guard.previousVersion);
  }
  if(command.action==='schedule_interview'){
    check("(SELECT COALESCE(max(round_number),0)+1 FROM recruitment_interviews WHERE account_group_id=? AND application_id=? AND status<>'cancelled')=?",group,applicationId,input.roundNumber);
  }
  if (command.action === "schedule_interview") check(`EXISTS(SELECT 1 FROM recruitment_applications a
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
    JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
    WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND a.version=? AND a.current_stage=?
      AND a.status='active' AND a.deleted_at='' AND r.id=? AND r.version=? AND p.id=? AND p.deleted_at='' AND p.status='active')`,
    group, applicationId, input.candidateId, input.applicationVersion, input.eventId ? 'screening' : 'interview',
    input.requisitionId, input.requisitionVersion, input.positionId);
  if (command.action === "schedule_interview") {
    const directoryJson = JSON.stringify(directoryInterviewers);
    check(`NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE CAST(j.value AS TEXT) LIKE 'feishu:%'
      AND NOT EXISTS(SELECT 1 FROM json_each(?) known WHERE CAST(known.value AS TEXT)=CAST(j.value AS TEXT)))`,
      interviewers, directoryJson);
    check(`NOT EXISTS(SELECT 1 FROM json_each(?) known WHERE NOT EXISTS(
      SELECT 1 FROM json_each(?) j WHERE CAST(j.value AS TEXT)=CAST(known.value AS TEXT)))`,
      directoryJson, interviewers);
    for (const ref of directoryInterviewers) checks.push(directoryInterviewerCheck(database, group, ref));
    check(`NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE CAST(j.value AS TEXT) NOT LIKE 'feishu:%' AND NOT EXISTS(
    SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id AND u.status='active'
    WHERE m.account_group_id=? AND m.status='active' AND m.role<>'visitor' AND lower(u.username)=lower(j.value)))`, interviewers, group);
  }
  for (const id of Array.isArray(input.aiRunIds) ? input.aiRunIds : []) {
    check("EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND id=? AND (application_id=? OR subject_type='application' AND subject_id=?))",
      group, id, applicationId, applicationId);
  }
  return checks;
}
