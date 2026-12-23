import { recruitmentTenant } from "../tenancy";
import { assertTalentContactAllowed } from "../../talentContactPolicies";
import { parseInterviewFeedback, feedbackRecommendation } from '../../../lib/recruitment/interviewEvaluation';
import { normalizeInterviewMeetingUrl } from '../../../lib/recruitment/interviewMeeting';
import { canRecordEmployerHire } from '../../../lib/recruitment/offlineResult';
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import {
  APPLICATION_TRANSITIONS,
  applicationFor,
  applicationPublic,
  array,
  canAccessApplication,
  canExecuteApplication,
  canManageRequisition,
  decisionPublic,
  feedbackPublic,
  id,
  integer,
  interviewPublic,
  json,
  actualArrivalDate,
  normalizeDate,
  normalizeTimestamp,
  object,
  parse,
  text,
} from "./core";
import type { RecruitmentActionContext } from "./actionContext";
import {
  interviewFeedbackModeForActor,
  interviewActorRefs,
  isActorInterviewer,
  resolveRecruitmentScope,
} from "../policy";
import { assertActiveRecruitmentUser } from "./actionContext";
import { directoryInterviewerNames, isDirectoryInterviewer } from '../interviewDirectory';

export async function runInterviewAction(
  context: RecruitmentActionContext,
  action: "schedule_interview" | "update_interview_meeting_link" | "complete_interview" | "submit_feedback" | "create_decision",
  input: Record<string, unknown>,
) {
  const { actor, createdAt, database, persist, repository } = context;
  const tenant = await recruitmentTenant(database, actor);
  const group = tenant.accountGroupId;
  if (action === "schedule_interview") {
    const meetingUrl = normalizeInterviewMeetingUrl(input.meetingUrl);
    if (meetingUrl === null) throw expectedHttpError('invalid_request');
    const applicationId = text(input.applicationId, 100);
    const target = await database.prepare(`SELECT a.current_stage AS stage,a.status,a.version,a.candidate_id AS candidateId,
      r.id AS requisitionId,r.version AS requisitionVersion,p.id AS positionId FROM recruitment_applications a
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
      JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
      WHERE a.account_group_id=? AND a.id=? AND a.deleted_at='' AND p.deleted_at='' AND p.status='active' LIMIT 1`)
      .bind(group, applicationId).first<{
        stage: string; status: string; version: number; candidateId: string;
        requisitionId: string; requisitionVersion: number; positionId: string;
      }>();
    if (!await canExecuteApplication(database, actor, applicationId)) throw expectedHttpError("access_denied");
    if (!target) throw new DomainError({code: "POSITION_NOT_ENABLED", status: 409,
      publicMessage: "请先在岗位库启用该岗位，再安排面试。", reasonCode: "recruitment_position_not_enabled"});
    await assertTalentContactAllowed(database, tenant, { candidateId: target.candidateId });
    const draftVersion = input.applicationVersion;
    if (draftVersion !== undefined && (typeof draftVersion !== 'number' || !Number.isSafeInteger(draftVersion) || draftVersion < 1)) {
      throw expectedHttpError('invalid_request');
    }
    const fromScreening = target.stage === 'screening';
    if (target.status !== 'active' || (!fromScreening && target.stage !== 'interview') ||
        (draftVersion !== undefined && draftVersion !== target.version)) throw expectedHttpError('state_conflict');
    const interviewId = id("INT");
    const interviewers = [...new Set(array(input.interviewers ?? input.interviewerUsernames)
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      .map((item) => item.trim()).slice(0, 30))];
    if (!interviewers.length) throw expectedHttpError("invalid_request");
    const directoryRefs = interviewers.filter(isDirectoryInterviewer);
    await Promise.all(interviewers.filter(ref => !isDirectoryInterviewer(ref))
      .map((username) => assertActiveRecruitmentUser(database, username, actor)));
    const directoryNames = await directoryInterviewerNames(database, group, directoryRefs);
    const rubric: Record<string,unknown> = typeof input.scorecard === "string" ? { text: text(input.scorecard, 8_000) } : {...object(input.rubricSnapshot ?? input.scorecard)};
    delete rubric.directoryInterviewers;
    if (directoryNames.size) rubric.directoryInterviewers = Object.fromEntries(directoryNames);
    const latestRound = await database.prepare("SELECT max(round_number) AS round_number FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id=?2 AND status<>'cancelled') ").bind(group, applicationId).first<{ round_number: number | null }>();
    const roundNumber = Number(latestRound?.round_number ?? 0) + 1;
    if (roundNumber > 99 || (input.roundNumber !== undefined && input.roundNumber !== roundNumber) ||
        (fromScreening && roundNumber !== 1)) throw expectedHttpError('state_conflict');
    const duplicateRound = await database.prepare("SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id=?2 AND round_number=?3 AND status<>'cancelled' ) LIMIT 1")
      .bind(group, applicationId, roundNumber).first<{ id: string }>();
    if (duplicateRound) throw expectedHttpError("state_conflict");
    const scheduledAt = normalizeTimestamp(input.scheduledAt);
    if (!scheduledAt) throw expectedHttpError("invalid_request");
    const persisted = await persist("schedule_interview", {
      entityId: interviewId, interviewId, applicationId, roundNumber, interviewType: text(input.interviewType, 80) || "structured",
      applicationVersion: target.version, candidateId: target.candidateId, requisitionId: target.requisitionId,
      requisitionVersion: target.requisitionVersion, positionId: target.positionId, eventId: fromScreening ? id('ASE') : '',
      title: text(input.title ?? input.roundName, 240) || `第 ${roundNumber} 轮面试`, interviewerUsernames: json(interviewers),
      directoryInterviewerRefs: directoryRefs,
      durationMinutes: integer(input.durationMinutes, 60, 5, 1_440), scheduledAt, meetingUrl, rubricSnapshot: json(rubric), beforeSnapshot: {}, metadata: {},
      afterInterviewId:text(input.afterInterviewId,100),
    });
    return { item: persisted.item ? interviewPublic(object(persisted.item)) : null };
  }

  if (action === 'update_interview_meeting_link') {
    if (typeof input.meetingUrl !== 'string') throw expectedHttpError('invalid_request');
    const meetingUrl = normalizeInterviewMeetingUrl(input.meetingUrl);
    const expectedVersion = input.version;
    if (meetingUrl === null || typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw expectedHttpError('invalid_request');
    }
    const interviewId = text(input.id, 100);
    const before = await database.prepare('SELECT * FROM recruitment_interviews WHERE account_group_id=? AND id=?')
      .bind(group, interviewId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError('resource_not_found');
    const applicationId = String(before.application_id);
    if (!await canExecuteApplication(database, actor, applicationId)) throw expectedHttpError('access_denied');
    if (before.status !== 'scheduled' || Number(before.version) !== expectedVersion) throw expectedHttpError('state_conflict');
    const persisted = await persist('update_interview_meeting_link', {
      entityId: interviewId, interviewId, applicationId, expectedVersion, meetingUrl, beforeSnapshot: before,
      afterSnapshot: { ...interviewPublic(before), meetingUrl, version: expectedVersion + 1, updatedAt: createdAt }, metadata: {},
    });
    return { item: persisted.item ? interviewPublic(object(persisted.item)) : null };
  }

  if (action === "complete_interview") {
    const interviewId = text(input.id, 100); const before = await database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group, interviewId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    if (actor.role === "department_manager" || actor.role === "visitor"
      || !await canExecuteApplication(database, actor, String(before.application_id))) throw expectedHttpError("access_denied");
    if (String(before.status) !== "scheduled") throw expectedHttpError("state_conflict");
    const transcriptDocumentId = text(input.transcriptDocumentId, 100) || String(before.transcript_document_id || "");
    const persisted = await persist("complete_interview", {
      entityId: interviewId, interviewId, completedAt: normalizeTimestamp(input.completedAt, createdAt), transcriptDocumentId,
      expectedVersion: integer(input.version, Number(before.version), 1), beforeSnapshot: before, metadata: {},
    });
    return { item: persisted.item ? interviewPublic(object(persisted.item)) : null };
  }

  if (action === "submit_feedback") {
    const interviewId = text(input.interviewId, 100); const interview = await database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group, interviewId).first<Record<string, unknown>>();
    if (!interview) throw expectedHttpError("resource_not_found");
    const interviewers = array(parse(interview.interviewer_usernames, [])).filter((item): item is string => typeof item === "string");
    const applicationId = String(interview.application_id);
    if (!await canAccessApplication(database, actor, applicationId)) throw expectedHttpError("access_denied");
    if (String(interview.status) !== "completed") throw expectedHttpError("state_conflict");
    const scope = await resolveRecruitmentScope(database, actor);
    const interviewerRefs = interviewers.filter(name => isActorInterviewer(scope,name));
    const directoryAssignment = interviewerRefs.find(isDirectoryInterviewer);
    const roundNumber = Number(interview.round_number);
    const mode = interviewFeedbackModeForActor(scope, {
      applicationId, interviewerUsernames: interviewers, interviewStatus: String(interview.status), roundNumber,
    });
    if (!mode) throw expectedHttpError("access_denied");
    const evidencePayload: Record<string, unknown> = input.evidencePayload !== undefined
      ? { ...object(input.evidencePayload) }
      : { evidence: text(input.evidence, 8_000) };
    const evaluation = parseInterviewFeedback(input.evaluation ?? evidencePayload.evaluation,mode);
    if (!evaluation) throw new DomainError({
      code: 'INTERVIEW_EVALUATION_INVALID',
      status: 400,
      publicMessage: mode === 'decision' ? '请选择通过、待定或不通过，并填写理由。' : '请为本次分配的每个维度打 1 至 5 分，并填写理由。',
      reasonCode: 'interview_evaluation_invalid',
    });
    delete evidencePayload.hrAssessment;
    if (evaluation.mode !== 'decision' && !text(evidencePayload.risks, 8_000)) evidencePayload.risks = evaluation.summary || text(input.risks, 8_000);
    const evidence = evaluation.mode === 'decision'
      ? { evaluation, interviewerRefs, evidence:'', risks:'' } : { ...evidencePayload, evaluation, interviewerRefs };

    const reviewer = directoryAssignment ?? actor.username;
    const reviewerNames = JSON.stringify(interviewActorRefs(actor.username,scope.interviewerAliases));
    const latest = await database.prepare(`SELECT max(version) AS version FROM recruitment_interview_feedback
      WHERE account_group_id=? AND interview_id=? AND lower(reviewer_username) IN (SELECT value FROM json_each(?))`)
      .bind(group,interviewId,reviewerNames).first<{ version: number | null }>();
    const previousVersion = Number(latest?.version ?? 0);
    const feedbackId = id("FB");
    const persisted = await persist("submit_feedback", {
      entityId: feedbackId, feedbackId, interviewId, reviewer, recommendation: feedbackRecommendation(evaluation),
      evidencePayload: json(evidence), version: previousVersion + 1, beforeSnapshot: {}, metadata: {},
      feedbackGuard: { interviewVersion: interview.version, previousVersion, roundNumber, reviewerNames },
    });
    return { item: persisted.item ? feedbackPublic(object(persisted.item)) : null };
  }

  if (action === "create_decision") {
    const applicationId = text(input.applicationId, 100); const application = await applicationFor(database, applicationId, actor);
    if (!application) throw expectedHttpError("resource_not_found");
    if (!await canManageRequisition(database, actor, String(application.requisition_id))) throw expectedHttpError("access_denied");
    const decision = text(input.decision ?? input.outcome, 40); if (!new Set(["employer_hire", "recommend_hire", "advance", "offer", "hire", "onboard", "reject", "hold", "talent_pool"]).has(decision)) throw expectedHttpError("invalid_request");
    if (input.expectedVersion !== undefined && (!Number.isInteger(input.expectedVersion) || input.expectedVersion !== Number(application.version))) throw expectedHttpError("state_conflict");
    if (decision === "recommend_hire" && application.current_stage !== "interview") throw expectedHttpError("state_conflict");
    if (decision === "employer_hire" && !canRecordEmployerHire(String(application.current_stage))) throw expectedHttpError("state_conflict");
    const rationale = text(input.rationale, 8_000); if (!rationale) throw expectedHttpError("invalid_request");
    const evidenceText = text(input.evidence, 8_000);
    const latest = await database.prepare("SELECT max(version) AS version FROM recruitment_decisions WHERE recruitment_decisions.account_group_id=?1 AND ( application_id=?2) ").bind(group, applicationId).first<{ version: number | null }>();
    const decisionId = id("DEC"); const version = Number(latest?.version ?? 0) + 1;
    const from = String(application.current_stage);
    const nextByDecision: Record<string, string> = { offer: "offer", hire: "accepted", onboard: "hired", reject: "rejected", talent_pool: "talent_pool" };
    if (decision === "advance") {
      const forward: Record<string, string> = { new: "screening", screening: "interview", interview: "offer", offer: "accepted", accepted: "hired" };
      nextByDecision.advance = forward[from] || "";
    }
    const to = nextByDecision[decision] || "";
    if (to==='offer' && !evidenceText && input.evidencePayload===undefined) throw expectedHttpError('invalid_request');
    if (to==='accepted' && !(evidenceText || text(object(input.evidencePayload).evidence,8000))) throw expectedHttpError('invalid_request');
    const hireDate = to === "hired" ? actualArrivalDate(input.hireDate ?? input.employmentStartDate, createdAt) : "";
    if (to === "hired" && !hireDate) throw expectedHttpError("invalid_request");
    if (to && !APPLICATION_TRANSITIONS[from]?.includes(to)) throw expectedHttpError("state_conflict");
    const submittedDate=input.followUpOn ?? object(input.evidencePayload).followUpOn;
    const followUpOn=decision==='hold' && submittedDate ? normalizeDate(submittedDate) : '';
    if (decision==='hold' && submittedDate!=null && submittedDate!=='' && (!followUpOn || followUpOn!==submittedDate)) throw expectedHttpError('invalid_request');
    const decisionEvidence = {
      ...(decision !== "recommend_hire" && input.evidencePayload !== undefined ? object(input.evidencePayload) : {}),
      ...(evidenceText ? {evidence:evidenceText} : {}),
      ...(to === "hired" ? { hireDate } : {}),
      ...(to === 'offer' ? { sentAt: normalizeTimestamp(input.sentAt), evidence: evidenceText } : {}),
      ...(followUpOn ? {followUpOn}:{}),
    };
    let eventId = "";
    if (to) {
      eventId = id("ASE");
    }
    const applicationStatus = ["hired", "rejected", "withdrawn"].includes(to) ? "closed" : "active";
    let persisted;
    try {
      persisted = await repository.executeDecisionMutation({
        auditId: id("RAE"), authorizationSnapshot: context.authorizationSnapshot,
        approvalId: text(input.approvalId, 200), expectedApprovalVersion: Number(input.expectedApprovalVersion), sentAt: normalizeTimestamp(input.sentAt),
        decisionId, applicationId, decision, rationale, evidencePayload: decisionEvidence, legacyOfferEventId:text(input.legacyOfferEventId,100),
        aiRunIds: array(input.aiRunIds).filter((item) => typeof item === "string").slice(0, 20),
        actorUsername: actor.username, version, expectedVersion: Number(application.version),
        applicationFrom: from, applicationTo: to, applicationStatus, eventId,
        acknowledgeIncompleteBgCheck: input.acknowledgeIncompleteBgCheck === true, bgCheckOverrideReason: input.bgCheckOverrideReason ?? input.overrideReason,
        eventReason: `人工决策：${decision}`, occurredAt: createdAt,
      });
    } catch (error) {
      if (error instanceof Error && error.message === "数据版本冲突，请刷新后重试") throw expectedHttpError("state_conflict");
      throw error;
    }
    const updatedApplication = persisted.application;
    return { item: persisted.decision ? { ...decisionPublic(persisted.decision), application: updatedApplication ? applicationPublic(updatedApplication, createdAt) : null } : null };
  }

  throw expectedHttpError("invalid_request");
}
