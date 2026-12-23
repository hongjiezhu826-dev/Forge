import { workspaceCandidatePublic } from "./core";
import { recruitmentTenant } from "../tenancy";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import {
  claimRun,
  createQueuedRun,
  finishRun,
  requestRunCancel,
  updateRunProgress,
  getUnifiedRun,
} from "../../../features/ai/runRepository";
import { recruitmentDocumentSourceGuard } from "../../../features/ai/recruitmentRunAccess";
import { RECRUITMENT_COMPANY_CONTEXT_POLICY, selectSharedCompanyBackgroundForRecruitment } from "../../knowledgeLibrary";
import { recordKnowledgeUsage } from "../../knowledgeFlywheel";
import type { RecruitmentActor } from "../types";
import { recruitmentRoleStandard } from "../roleStandard";

type Row = Record<string, unknown>;

export type RecruitmentAnalysisType =
  | "job_extraction"
  | "candidate_profile"
  | "application_match"
  | "interview_transcript";

type AnalysisDependencies = {
  ready: () => Promise<D1Database>;
  text: (value: unknown, max?: number) => string;
  integer: (value: unknown, fallback?: number, min?: number, max?: number) => number;
  decimal: (value: unknown, fallback?: number, min?: number, max?: number, precision?: number) => number;
  object: (value: unknown) => Row;
  parse: (value: unknown, fallback?: unknown) => unknown;
  json: (value: unknown, max?: number) => string;
  now: () => string;
  id: (prefix: string) => string;
  audit: (database: D1Database, actor: RecruitmentActor, action: string, entityType: string, entityId: string, before: unknown, after: unknown, metadata?: unknown) => Promise<void>;
  canAccessAnalysis: (database: D1Database, actor: RecruitmentActor, row: Row) => Promise<boolean>;
  canWriteAnalysis: (database: D1Database, actor: RecruitmentActor, row: Row) => Promise<boolean>;
  getRecruitmentDocument: (actor: RecruitmentActor, documentId: string) => Promise<{ row: Row; public: Row } | null>;
  applicationFor: (database: D1Database, applicationId: string, actor?: RecruitmentActor) => Promise<Row | null>;
  requisitionFor: (database: D1Database, requisitionId: string, actor?: RecruitmentActor) => Promise<Row | null>;
  requisitionPublic: (row: Row) => Row;
  candidatePublic: (row: Row) => Row;
  applicationPublic: (row: Row) => Row;
  interviewPublic: (row: Row, transcriptText?: string) => Row;
  feedbackPublic: (row: Row) => Row;
  analysisPublic: (row: Row) => Row;
  hasOwnerPermissions: (role: RecruitmentActor["role"]) => boolean;
};

/** D1-owned analysis persistence; public analysis services receive named methods only. */
export function createRecruitmentAnalysisRepository(dependencies: AnalysisDependencies) {
  return {
    async startRecruitmentAnalysis(actor: RecruitmentActor, input: {
      analysisType: RecruitmentAnalysisType; subjectType: string; subjectId: string; requisitionId?: string; applicationId?: string;
      model: string; promptVersion: string; schemaVersion: string; inputSnapshot: unknown; supersedesRunId?: string;
    }) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
      if (!await dependencies.canWriteAnalysis(database, actor, { subject_type: input.subjectType, subject_id: input.subjectId })) throw expectedHttpError("access_denied");
      const queuedAt = dependencies.now();
      const capturedSnapshot = { capturedAt: queuedAt, data: input.inputSnapshot };
      const created = await createQueuedRun(database, {
        accountGroup: actor.accountGroup,
        analysisType: input.analysisType,
        applicationId: dependencies.text(input.applicationId, 100),
        inputSnapshot: capturedSnapshot,
        model: dependencies.text(input.model, 120),
        now: queuedAt,
        promptVersion: dependencies.text(input.promptVersion, 80),
        requisitionId: dependencies.text(input.requisitionId, 100),
        retryOf: input.supersedesRunId ? { id: dependencies.text(input.supersedesRunId, 100), store: "recruitment" } : undefined,
        schemaVersion: dependencies.text(input.schemaVersion, 80),
        sourceId: input.subjectId,
        sourcePath: "/recruitment",
        store: "recruitment",
        subjectId: input.subjectId,
        subjectType: input.subjectType,
        surface: "recruitment",
        username: actor.username,
        version: 1,
      });
      const item = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,created.ref.id).first<Row>();
      if (!item) throw expectedHttpError("state_conflict");
      return { ...dependencies.analysisPublic(item), id: created.ref.id, version:Number(item.version), status: "queued", queuedAt, run: created };
    },

    async updateRecruitmentAnalysisProgress(actor: RecruitmentActor, runId: string, phase: string, percent: number) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
      const current = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,runId).first<Row>();
      if (!current || !await dependencies.canWriteAnalysis(database, actor, current)) throw expectedHttpError("access_denied");
      if (current.status === "cancelled" || current.cancel_requested_at) return false;
      if (phase === "queued" && current.status === "queued") return true;
      const heartbeatAt = dependencies.now();
      let leaseToken = dependencies.text(current.lease_token, 160);
      if (String(current.status) === "queued" || !leaseToken) {
        leaseToken = `legacy-recruitment:${runId}`;
        const claimed = await claimRun(
          database,
          { accountGroupId: actor.accountGroup?.accountGroupId, id: runId, store: "recruitment" },
          leaseToken,
          heartbeatAt,
          new Date(Date.parse(heartbeatAt) + 120_000).toISOString(),
        );
        if (!claimed) return false;
      }
      return Boolean(await updateRunProgress(
        database,
        { accountGroupId: actor.accountGroup?.accountGroupId, id: runId, store: "recruitment" },
        leaseToken,
        dependencies.text(phase, 40),
        dependencies.integer(percent, 0, 0, 99),
        heartbeatAt,
      ));
    },

    async cancelRecruitmentAnalysis(actor: RecruitmentActor, runId: string) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
      const before = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,runId).first<Row>();
      if (!before) throw expectedHttpError("resource_not_found");
      if (!await dependencies.canWriteAnalysis(database, actor, before)) throw expectedHttpError("access_denied");
      if (!["queued", "running"].includes(String(before.status))) throw expectedHttpError("state_conflict");
      const cancelledAt = dependencies.now();
      const requested = await requestRunCancel(database, actor, { accountGroupId: actor.accountGroup?.accountGroupId, id: runId, store: "recruitment" }, cancelledAt);
      if (requested.status === "canceling") {
        await finishRun(database, { accountGroupId: actor.accountGroup?.accountGroupId, id: runId, store: "recruitment" }, {
          actorUsername: actor.username,
          authorizationActor: actor,
          completedAt: cancelledAt,
          leaseToken: dependencies.text(before.lease_token, 160) || undefined,
          outputSnapshot: dependencies.parse(before.output_snapshot),
          status: "canceled",
        });
      }
      const item = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,runId).first<Row>();
      await dependencies.audit(database, actor, "analysis_cancelled", "analysis", runId, before, item);
      return item ? dependencies.analysisPublic(item) : null;
    },

    async finishRecruitmentAnalysis(actor: RecruitmentActor, runId: string, status: "succeeded" | "failed", output: unknown, errorMessage = "") {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId; const before = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,runId).first<Row>();
      if (!before || !await dependencies.canWriteAnalysis(database, actor, before)) throw expectedHttpError("access_denied");
      const completedAt = dependencies.now();
      if (String(before.status) === "cancelled" || String(before.cancel_requested_at || "")) return dependencies.analysisPublic(before);
      await finishRun(database, { accountGroupId: actor.accountGroup?.accountGroupId, id: runId, store: "recruitment" }, {
        actorUsername: actor.username,
        completedAt,
        error: status === "failed" ? {
          code: "RECRUITMENT_AI_FAILED",
          correlationId: `recruitment:${runId}:${completedAt}`,
          dataPreserved: true,
          nextAction: "retry",
          reason: dependencies.text(errorMessage, 4_000) || "招聘 AI 分析未能完成。",
          title: "招聘 AI 分析失败",
        } : null,
        leaseToken: dependencies.text(before.lease_token, 160) || undefined,
        outputSnapshot: output,
        status,
      });
      const item = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group,runId).first<Row>();
      await dependencies.audit(database, actor, `analysis_${status}`, "analysis", runId, before, item);
      return item ? dependencies.analysisPublic(item) : null;
    },

    async applyCandidateAiAutofill(actor: RecruitmentActor, candidateId: string, _fields: Row, analysisId: string, expectedVersion: number) {
      const database = await dependencies.ready();
      const scope = await recruitmentTenant(database, actor);
      const run = await getUnifiedRun(database, actor, { accountGroupId: scope.accountGroupId, store: "recruitment", id: analysisId });
      if (!run || run.sourceId !== candidateId) throw expectedHttpError("resource_not_found");
      const { applyRecruitmentCandidateResult } = await import("../../../features/ai/surfaceHandlers");
      const result = await applyRecruitmentCandidateResult(database, run, candidateId, expectedVersion);
      return dependencies.candidatePublic(dependencies.object(result.afterSnapshot));
    },

    async getRecruitmentAnalysisContext(actor: RecruitmentActor, input: Row) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId; const subjectType = dependencies.text(input.subjectType, 40); const subjectId = dependencies.text(input.subjectId, 100);
      if (!await dependencies.canAccessAnalysis(database, actor, { subject_type: subjectType, subject_id: subjectId })) throw expectedHttpError("access_denied");
      const interview = subjectType === "interview" ? await database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group,subjectId).first<Row>() : null;
      const documentId = dependencies.text(input.documentId, 100) || String(interview?.transcript_document_id || "");
      const document = documentId ? await dependencies.getRecruitmentDocument(actor, documentId) : null;
      if (documentId && !document) throw expectedHttpError("resource_not_found");
      const applicationId = subjectType === "interview" ? String(interview?.application_id || "")
        : subjectType === "application" ? subjectId : dependencies.text(input.applicationId, 100);
      if (input.applicationId && input.applicationId !== applicationId) throw expectedHttpError("resource_not_found");
      const application = applicationId ? await dependencies.applicationFor(database, applicationId, actor) : null;
      if (applicationId && (!application || !await dependencies.canAccessAnalysis(database, actor, { subject_type: "application", subject_id: applicationId })
        || (subjectType === "candidate" && application.candidate_id !== subjectId))) throw expectedHttpError("resource_not_found");
      const requisitionId = String(application?.requisition_id || (subjectType === "requisition" ? subjectId : ""));
      if (input.requisitionId && input.requisitionId !== requisitionId) throw expectedHttpError("resource_not_found");
      const requisition = requisitionId ? await dependencies.requisitionFor(database, requisitionId, actor) : null;
      if (requisitionId && !requisition) throw expectedHttpError("resource_not_found");
      if (documentId) {
        const scope = await recruitmentTenant(database, actor);
        const binding = recruitmentDocumentSourceGuard(scope, { id: "source-context", subject_type: subjectType, subject_id: subjectId }, documentId);
        if (!(await database.prepare(`SELECT ${binding.sql} AS allowed`).bind(...binding.bindings).first<{ allowed: number }>())?.allowed) throw expectedHttpError("resource_not_found");
      }
      const candidateId = String(application?.candidate_id || (subjectType === "candidate" ? subjectId : ""));
      const candidate = candidateId ? await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group,candidateId).first<Row>() : null;
      const analysisCandidate = candidate ? workspaceCandidatePublic(candidate, false) : null;
      const analysisType = dependencies.text(input.analysisType, 60);
      const feedback = interview && analysisType !== "interview_transcript" ? await database.prepare("SELECT * FROM recruitment_interview_feedback WHERE recruitment_interview_feedback.account_group_id=?1 AND ( interview_id=?2 ) ORDER BY submitted_at").bind(group,subjectId).all<Row>() : null;
      if (analysisType === "interview_transcript") {
        if (!interview) throw expectedHttpError("resource_not_found");
        if (String(interview.status) !== "completed") throw expectedHttpError("state_conflict");
        if (!document || !String(document.row.extracted_text || "").trim()) throw expectedHttpError("invalid_request");
      }
      const priorAnalyses = applicationId ? analysisType === "interview_transcript"
        ? await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( application_id=?2 AND status='succeeded' AND analysis_type<>'interview_transcript' ) ORDER BY started_at DESC LIMIT 10").bind(group,applicationId).all<Row>()
        : await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( application_id=?2 AND status='succeeded' ) ORDER BY started_at DESC LIMIT 10").bind(group,applicationId).all<Row>() : null;
      const roleStandard = requisition && (analysisType === "application_match" || analysisType === "interview_transcript")
        ? await recruitmentRoleStandard(database,group,requisitionId) : null;
      const companyBackground = analysisType === "application_match" ? await selectSharedCompanyBackgroundForRecruitment({
        accountGroup: actor.accountGroup,
        role: actor.role, username: actor.username,
        input: { requisition: requisition ? dependencies.requisitionPublic(requisition) : null, candidate: analysisCandidate, application: application ? dependencies.applicationPublic(application) : null },
      }) : [];
      for (let index = 0; index < companyBackground.length; index += 40) {
        await recordKnowledgeUsage({ accountGroup: actor.accountGroup, username: actor.username, role: actor.role, surface: "recruitment", phase: "recruitment-match-company-context", route: "B", projectId: applicationId || requisitionId || subjectId, knowledgeIds: companyBackground.slice(index, index + 40).map((item) => item.id) });
      }
      return {
        subjectType, subjectId, document: document ? { ...document.public, extractedText: document.row.extracted_text } : null,
        requisition: requisition ? dependencies.requisitionPublic(requisition) : null, candidate: analysisCandidate,
        application: application ? dependencies.applicationPublic(application) : null, interview: interview ? dependencies.interviewPublic(interview, document ? String(document.row.extracted_text || "") : "") : null,
        ...(roleStandard ? {roleStandard} : {}),
        feedback: (feedback?.results ?? []).map(dependencies.feedbackPublic), priorAnalyses: (priorAnalyses?.results ?? []).map(dependencies.analysisPublic),
        companyContext: { scope: "enabled_accessible_background", policy: RECRUITMENT_COMPANY_CONTEXT_POLICY, items: companyBackground },
        userInput: dependencies.object(input.input),
      };
    },
  };
}
