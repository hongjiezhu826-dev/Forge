import { requireTenantScope } from "../../../app/auth/accountGroupContext";
import { feishuCalendarSyncEnabled, feishuConfig } from "../../../lib/server/feishuClient";
import { readApplicationWorkflowFacts } from "../applicationWorkflowFacts";
import { supersededScreeningCards } from "../identicalResumeApplication";
import { readInterviewCalendarStates } from "../interviewCalendar";
import { readWorkspaceOfferActions } from "../offerDelivery";
import { readCandidateTalentMapFollowups } from "../../talentMap/candidateFollowups";
import { readStoredStandards } from "../../roleStandardStorage";
import type { AvailableRecruitmentRoleStandard } from "../../../lib/recruitment/positionStandardBinding";
import {
  analysisPublic,
  applicationPublic,
  archivePublic,
  assignmentPublic,
  managedIntakeCandidateIds,
  workspaceCandidatePublic,
  decisionPublic,
  documentPublic,
  feedbackPublic,
  hasBusinessUnit,
  hasManagerDepartment,
  interviewPublic,
  legacyRecordPublic,
  object,
  openingPublic,
  parse,
  positionPublic,
  publicRow,
  recycleItemPublic,
  requisitionPublic,
  recruitmentTarget,
  stageEventPublic,
  type RecruitmentScope,
} from "./core";
import type { RecruitmentWorkspaceRows } from "../repository";
import type { RecruitmentActor } from "../types";
import { isActorInterviewer, canAccessRequisition, canExecuteRequisition, canManageRequisition, interviewFeedbackModeForActor } from '../policy';
import { mailInboxReadPredicate } from '../mailTenancy';
import type { TenantScope } from '../../accountGroupTypes';

async function readWorkspaceMailResumeStats(db: D1Database, tenant: TenantScope) {
  const read = mailInboxReadPredicate(tenant);
  const rows = await db.prepare(`SELECT i.id, COALESCE(NULLIF(i.received_at,''), i.created_at) AS received_at, i.status, i.linked_job_ids
    FROM recruitment_mail_inbox i
    JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE ${read.sql} AND i.status<>'deleted'
    ORDER BY COALESCE(NULLIF(i.received_at,''), i.created_at) DESC, i.id LIMIT 5000`)
    .bind(...read.bindings)
    .all<{ id: string; received_at: string; status: string; linked_job_ids: string }>();
  return (rows.results ?? []).map(row => {
    const parsed = parse(row.linked_job_ids, []);
    const linkedJobIds = Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string" && Boolean(value))
      : [];
    return { id: row.id, receivedAt: row.received_at, status: row.status, linkedJobIds };
  });
}

export function applicationPermissions(scope: RecruitmentScope, requisitions: Record<string,unknown>[], positions: Record<string,unknown>[]) {
  const statuses = new Map(positions.map(row => [String(row.id), String(row.status)]));
  return new Map(requisitions.map(row => {
    const target = recruitmentTarget(row);
    return [target.id, {
      canScheduleInterview:canExecuteRequisition(scope,target),
      canDecide:canManageRequisition(scope,target),
      canViewOffer:canAccessRequisition(scope,target),
      interviewPositionStatus:statuses.get(String(row.position_id)) || 'unlinked',
    }] as const;
  }));
}

/**
 * Pure workspace projection. Persistence preparation and scope resolution stay in
 * the repository composition root; this service receives only typed rows/scope.
 */
export function buildRecruitmentWorkspace(
  actor: RecruitmentActor,
  scope: RecruitmentScope,
  workspaceRows: RecruitmentWorkspaceRows,
  generatedAt: string,
) {
  const membershipRows = workspaceRows.memberships;
  const reqRows = workspaceRows.requisitions;
  const positionRows = workspaceRows.positions;
  const assignmentRows = workspaceRows.assignments;
  const profileRows = workspaceRows.jobProfiles;
  const openingRows = workspaceRows.openings;
  const participantRows = workspaceRows.participants;
  const candidateRows = workspaceRows.candidates;
  const applicationRows = workspaceRows.applications;
  const stageRows = workspaceRows.stageEvents;
  const interviewRows = workspaceRows.interviews;
  const feedbackRows = workspaceRows.feedback;
  const decisionRows = workspaceRows.decisions;
  const documentRows = workspaceRows.documents;
  const analysisRows = workspaceRows.analyses;
  const archiveRows = workspaceRows.candidateArchives;
  const recycleRows = workspaceRows.recycleItems;
  const legacyRows = workspaceRows.legacyRecords;
  const peopleRows = workspaceRows.people;
  const broadlyVisibleRequisitionIds = new Set(reqRows.filter((row) => canAccessRequisition(scope,recruitmentTarget(row))).map((row) => String(row.id)));
  const assignedPositions = new Set(reqRows.filter(row => scope.assignedRequisitionIds.has(String(row.id)) || scope.participantRequisitionIds.has(String(row.id))).map(row=>String(row.position_id)));
  const positions = positionRows.filter(row => scope.elevated || assignedPositions.has(String(row.id)) || hasManagerDepartment(scope,String(row.business_unit),String(row.department)));
  const requisitions = reqRows.filter((row) => broadlyVisibleRequisitionIds.has(String(row.id)) || scope.interviewRequisitionIds.has(String(row.id)));
  const requisitionIds = new Set(requisitions.map((row) => String(row.id)));
  const applications = applicationRows.filter((row) => (!workspaceRows.talentMapHandoffOnly || requisitionIds.has(String(row.requisition_id)))
    && (broadlyVisibleRequisitionIds.has(String(row.requisition_id)) || scope.interviewApplicationIds.has(String(row.id))));
  const applicationIds = new Set(applications.map((row) => String(row.id)));
  const broadlyVisibleApplicationIds = new Set(applicationRows
    .filter((row) => broadlyVisibleRequisitionIds.has(String(row.requisition_id)))
    .map((row) => String(row.id)));
  const candidateIds = new Set(applications.map((row) => String(row.candidate_id)));
  const candidates = candidateRows.filter(row => scope.elevated || candidateIds.has(String(row.id)));
  for (const candidate of candidates) candidateIds.add(String(candidate.id));
  const recycleItems = recycleRows.filter((row) => {
    if (scope.readOnly) return false;
    if (scope.elevated || String(row.deleted_by).toLowerCase() === actor.username.toLowerCase()) return true;
    const snapshot = object(parse(row.snapshot_payload));
    const entity = object(snapshot.entity);
    if (row.entity_type === "candidate") return String(entity.owner_username || "").toLowerCase() === actor.username.toLowerCase();
    if (row.entity_type === "offer") return broadlyVisibleApplicationIds.has(String(entity.application_id || ""));
    return row.entity_type === "position" && hasBusinessUnit(scope, String(entity.business_unit || ""), ["hrbp", "recruitment_lead"]);
  });
  const interviews = interviewRows.filter((row) => applicationIds.has(String(row.application_id)) && (broadlyVisibleApplicationIds.has(String(row.application_id))
    || row.status !== 'cancelled' && Array.isArray(parse(row.interviewer_usernames, [])) && (parse(row.interviewer_usernames, []) as unknown[]).some(name => isActorInterviewer(scope,name))));
  const interviewById = new Map(interviews.map((row) => [String(row.id), row]));
  const broadlyVisibleInterviewIds = new Set(interviewRows
    .filter((row) => broadlyVisibleApplicationIds.has(String(row.application_id)))
    .map((row) => String(row.id)));
  const directlyAssignedInterviewIds = new Set(interviews
    .filter((row) => String(row.status) !== "cancelled" && Array.isArray(parse(row.interviewer_usernames, []))
      && (parse(row.interviewer_usernames, []) as unknown[]).some((username) => isActorInterviewer(scope,username)))
    .map((row) => String(row.id)));
  const visibleOpenings = openingRows.filter((row) => requisitionIds.has(String(row.requisition_id)));

  const broadlyVisibleOpeningIds = new Set(openingRows
    .filter((row) => broadlyVisibleRequisitionIds.has(String(row.requisition_id)))
    .map((row) => String(row.id)));
  const broadlyVisibleCandidateIds = new Set(applicationRows
    .filter((row) => broadlyVisibleRequisitionIds.has(String(row.requisition_id)))
    .map((row) => String(row.candidate_id)));
  const actorOwnedCandidateIds = new Set(candidateRows
    .filter((row) => scope.elevated || actor.role !== 'department_manager' && String(row.owner_username).toLowerCase() === actor.username.toLowerCase())
    .map((row) => String(row.id)));
  const openingIdByRequisition = new Map<string, string>();
  for (const opening of visibleOpenings) {
    const requisitionId = String(opening.requisition_id);
    if (!openingIdByRequisition.has(requisitionId)) openingIdByRequisition.set(requisitionId, String(opening.id));
  }
  const requisitionById = new Map(requisitions.map((row) => [String(row.id), row]));
  const applicationRequisition = new Map(applications.map((row) => [String(row.id), String(row.requisition_id)]));
  const permissions = applicationPermissions(scope, requisitions, positionRows);
  const leadRequisitionIds = new Set<string>();
  if (scope.elevated) for (const requisitionId of requisitionIds) leadRequisitionIds.add(requisitionId);
  for (const requisition of requisitions) if (hasBusinessUnit(scope, String(requisition.business_unit), ["recruitment_lead"])) leadRequisitionIds.add(String(requisition.id));
  for (const assignment of assignmentRows) if (actor.role !== 'department_manager' && String(assignment.assignment_role) === "recruitment_lead" && String(assignment.username).toLowerCase() === actor.username.toLowerCase()) leadRequisitionIds.add(String(assignment.requisition_id));
  const stageEvents = stageRows.filter((row) => applicationIds.has(String(row.application_id)));
  const latestStageAt = new Map<string, string>();
  for (const event of stageEvents) if (!latestStageAt.has(String(event.application_id))) latestStageAt.set(String(event.application_id), String(event.created_at));
  const documentEntityVisible = (row: Record<string, unknown>) => {
    const type = String(row.entity_type);
    const entityId = String(row.entity_id);
    return (type === "requisition" && broadlyVisibleRequisitionIds.has(entityId))
      || (type === "job" && broadlyVisibleOpeningIds.has(entityId))
      || (type === "candidate" && (broadlyVisibleCandidateIds.has(entityId) || actorOwnedCandidateIds.has(entityId) || actor.role === 'department_manager' && candidateIds.has(entityId)))
      || (type === "application" && (broadlyVisibleApplicationIds.has(entityId) || actor.role === 'department_manager' && scope.interviewApplicationIds.has(entityId)))
      || (type === "interview" && (broadlyVisibleInterviewIds.has(entityId) || directlyAssignedInterviewIds.has(entityId)));
  };
  const analyses = analysisRows.filter((row) => {
    const type = String(row.subject_type); const subjectId = String(row.subject_id);
    return (type === "requisition" && broadlyVisibleRequisitionIds.has(subjectId)) || (type === "job" && broadlyVisibleOpeningIds.has(subjectId)) || (type === "candidate" && candidateIds.has(subjectId)) ||
      (type === "application" && applicationIds.has(subjectId)) || (type === "interview" && interviewById.has(subjectId));
  });
  const managedCandidates = managedIntakeCandidateIds(scope, candidates, applicationRows, reqRows);
  const visibleDocuments = documentRows.filter(documentEntityVisible).filter(row => row.entity_type !== "candidate" || row.document_type !== "photo" || managedCandidates.has(String(row.entity_id)));
  const documentText = new Map(visibleDocuments.map((row) => [String(row.id), String(row.extracted_text || "")]));
  const allFeedback = feedbackRows.filter((row) => interviewById.has(String(row.interview_id)));
  const submittedInterviews = new Set(allFeedback.filter(row => row.status==='submitted' && isActorInterviewer(scope,row.reviewer_username)).map(row=>String(row.interview_id)));
  const visibleInterviews = interviews.map(row => {
    const applicationId = String(row.application_id);
    const item = interviewPublic(row, documentText.get(String(row.transcript_document_id)) ?? '');
    const canManage = permissions.get(applicationRequisition.get(applicationId) ?? '')?.canScheduleInterview ?? false;
    const feedbackMode = interviewFeedbackModeForActor(scope,{
      applicationId, interviewerUsernames: item.interviewers as string[], interviewStatus: String(row.status),
      roundNumber: Number(row.round_number),
    });
    return { ...item, id:String(row.id), canManage, feedbackMode, feedbackSubmitted:row.feedback_submitted===1,
      feedbackComplete:row.feedback_complete===1 };
  });
  const visibleFeedback = allFeedback.filter((row) => {
    const interviewId = String(row.interview_id);
    const interview = interviewById.get(interviewId);
    const requisitionId = interview ? applicationRequisition.get(String(interview.application_id)) ?? "" : "";
    return isActorInterviewer(scope,row.reviewer_username) || submittedInterviews.has(interviewId) || leadRequisitionIds.has(requisitionId) || (actor.role === "department_manager" && broadlyVisibleRequisitionIds.has(requisitionId));
  });
  return {
    interviewerAliases: scope.interviewerAliases ?? [],
    currentUser: { username: actor.username, displayName: actor.displayName ?? actor.username, systemRole: actor.role },
    username: actor.username,
    accountRole: actor.role,
    readOnly: scope.readOnly, canManageInbox:scope.elevated,
    people: peopleRows.map(publicRow),
    recruitmentRoles: [...new Set(scope.memberships.map((item) => item.role))],
    recruitmentMemberships: membershipRows.filter((membership) => scope.elevated || String(membership.username).toLowerCase() === actor.username.toLowerCase() || scope.memberships.some((own) => own.role === "recruitment_lead" && (own.businessUnit === "*" || String(membership.business_unit) === "*" || own.businessUnit === String(membership.business_unit)))).map(publicRow),
    requisitions: requisitions.map(row => ({ ...requisitionPublic(row), talentMapHandoff: Boolean(row.talent_map_handoff) })), positions: positions.map(positionPublic), assignments: assignmentRows.filter((row) => broadlyVisibleRequisitionIds.has(String(row.requisition_id))).map(assignmentPublic), jobProfiles: profileRows.filter((row) => requisitionIds.has(String(row.requisition_id))).map(publicRow), participants: participantRows.filter((row) => broadlyVisibleRequisitionIds.has(String(row.requisition_id))).map(publicRow), jobs: visibleOpenings.map((row) => openingPublic(row, requisitionById.get(String(row.requisition_id)))),
    candidates: candidates.map(row => workspaceCandidatePublic(row, managedCandidates.has(String(row.id)), scope.elevated)),
    applications: applications.map(row => ({
      ...applicationPublic(row, latestStageAt.get(String(row.id)) ?? String(row.created_at), openingIdByRequisition.get(String(row.requisition_id)) ?? ""),
      ...permissions.get(String(row.requisition_id)),
    })), stageEvents: stageEvents.map(stageEventPublic), interviews: visibleInterviews, feedback: visibleFeedback.map(feedbackPublic), decisions: decisionRows.filter((row) => applicationIds.has(String(row.application_id))).map(decisionPublic), documents: visibleDocuments.map(documentPublic), analyses: analyses.map(analysisPublic), candidateArchives: archiveRows.filter((row) => applicationIds.has(String(row.application_id))).map(archivePublic), recycleItems: recycleItems.map((row) => recycleItemPublic(row, requisitionById)), legacyRecords: (scope.readOnly ? [] : legacyRows).map(legacyRecordPublic), generatedAt,
  };
}

export async function projectRecruitmentWorkspace(
  db: D1Database,
  actor: RecruitmentActor,
  scope: RecruitmentScope,
  rows: RecruitmentWorkspaceRows,
  at: string,
) {
  const workspace = buildRecruitmentWorkspace(actor, scope, rows, at);
  const tenant = requireTenantScope(actor);
  const offerAccess = new Map(workspace.applications.filter(a => a.canViewOffer).map(a => [a.id, Boolean(a.canScheduleInterview)]));
  const [calendar, offers, workflow, duplicateCards, followups, standards, mailResumes] = await Promise.all([
    workspace.interviews.length ? readInterviewCalendarStates(db, tenant.accountGroupId, workspace.interviews.map(i => i.id), feishuConfig(), feishuCalendarSyncEnabled()) : new Map(),
    readWorkspaceOfferActions(db, tenant, offerAccess, at),
    readApplicationWorkflowFacts(db, tenant.accountGroupId, workspace.applications),
    supersededScreeningCards(db, tenant.accountGroupId, workspace.applications.map(a => a.id)),
    readCandidateTalentMapFollowups(db, tenant, workspace.candidates.map(candidate => String(candidate.id))),
    scope.elevated
      ? readStoredStandards(db, tenant.accountGroupId, { status: "published" }) : [],
    scope.elevated ? readWorkspaceMailResumeStats(db, tenant) : Promise.resolve(undefined),
  ]);
  return {
    ...workspace,
    ...(mailResumes ? { mailResumes } : {}),
    availableRoleStandards: standards.map<AvailableRecruitmentRoleStandard>(standard => ({
      id: standard.id, version: standard.version, position: standard.position, jobFamily: standard.jobFamily,
      orgPositionId: standard.positionId ?? "", centerId: standard.centerId ?? "", centerName: standard.centerName ?? "",
      departmentId: standard.departmentId ?? "", departmentName: standard.departmentName ?? "",
      levels: standard.levels.map(level => ({
        level: level.level, summary: level.summary, requirementCount: level.requirements.length,
        dimensions: [...new Set(level.requirements.map(requirement => requirement.dimension))],
      })),
    })),
    candidates: workspace.candidates.map(candidate => ({ ...candidate, id: String(candidate.id), talentMapFollowups: followups.get(String(candidate.id)) ?? [] })),
    applications: workspace.applications.map(a => ({ ...a, offer: offers.get(a.id), ...workflow.get(a.id),
      ...(duplicateCards.has(a.id) ? { duplicateScreeningCard: true } : {}) })),
    interviews: workspace.interviews.map(i => ({ ...i, feishuCalendar: calendar.get(i.id) })),
  };
}

export type RecruitmentWorkspace = Awaited<ReturnType<typeof projectRecruitmentWorkspace>>;
