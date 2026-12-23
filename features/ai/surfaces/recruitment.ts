import { env } from "cloudflare:workers";
import { applyRecruitmentMailAnalysisRun } from "../../../db/recruitmentMail";
import { runTenantTransaction } from "../../../db/tenantTransactions";
import { AiApplyVersionConflictError } from "../errors";
import { getAiRunExecutionScope } from "../runRepository";
import type { AiApplyReceipt, AiRunView } from "../runTypes";
import {
  recruitmentCandidateApply,
  recruitmentDeliveryContext,
  recruitmentDocumentApply,
  recruitmentOutput,
  recruitmentPayload,
  recruitmentReceiptRun,
} from "./recruitmentApply";
import { isRecord, json, type AiApplyInspection, type AiApplyResult, type AiExecutor, type AiSurfaceHandler } from "./shared";

function automaticRecruitmentReceipt(
  run: AiRunView,
  targetType: "recruitment-candidate-autofill" | "recruitment-document-proposal",
  targetId: string,
  targetVersionBefore: number,
): AiApplyReceipt {
  const id = `auto-delivery:${run.ref.id}:${targetType}`;
  return {
    accountGroupId: run.ref.accountGroupId,
    afterSnapshot: {},
    auditId: "",
    beforeSnapshot: {},
    correctionOfReceiptId: "",
    createdAt: run.completedAt || run.updatedAt,
    errorCode: "",
    id,
    idempotencyKey: id,
    plannedSnapshot: run.outputSnapshot,
    reviewerUsername: run.username,
    runKey: run.runKey,
    status: "pending",
    surface: "recruitment",
    targetId,
    targetType,
    targetVersionAfter: 0,
    targetVersionBefore,
    updatedAt: run.completedAt || run.updatedAt,
  };
}

export async function applyRecruitmentCandidateResult(database: D1Database, run: AiRunView, candidateId: string, expectedVersion: number) {
  return recruitmentCandidateApply(database, run, automaticRecruitmentReceipt(run, "recruitment-candidate-autofill", candidateId, expectedVersion));
}

export async function deliverRecruitmentResult(database: D1Database, run: AiRunView): Promise<void> {
  const delivery = await recruitmentDeliveryContext(database, run);
  run = delivery.run;
  const group = delivery.scope.accountGroupId;
  const payload = recruitmentPayload(run);
  const context = isRecord(payload.context) ? payload.context : {};
  const candidate = isRecord(context.candidate) ? context.candidate : {};
  const candidateId = String(candidate.id ?? "");
  const candidateVersion = Number(candidate.version ?? -1);
  const document = isRecord(context.document) ? context.document : {};
  const documentId = String(payload.documentId ?? document.id ?? "");
  const documentVersion = Number(document.version ?? -1);
  const failures: unknown[] = [];

  if (payload.analysisType === "candidate_profile" && candidateId && candidateVersion >= 0) {
    const current = await database.prepare("SELECT profile_payload FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='') ")
      .bind(group,candidateId).first<{ profile_payload: string }>();
    let profile: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(String(current?.profile_payload || "{}"));
      if (isRecord(parsed)) profile = parsed;
    } catch { /* 下方的版本检查处理无效的已保存数据。 */ }
    const audit = await database.prepare("SELECT id FROM recruitment_audit_events WHERE account_group_id=? AND entity_type='candidate' AND entity_id=? AND action='ai_autofill_candidate' AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.analysisId')=? LIMIT 1")
      .bind(group, candidateId, run.ref.id).first<{ id: string }>();
    if (profile.aiAutofillAnalysisId !== run.ref.id || !audit) {
      try {
        await recruitmentCandidateApply(database, run, automaticRecruitmentReceipt(
          run,
          "recruitment-candidate-autofill",
          candidateId,
          candidateVersion,
        ));
      } catch (error) {
        failures.push(error);
      }
    }
  }

  if (documentId && documentVersion >= 0) {
    const delivered = await database.prepare("SELECT id FROM recruitment_audit_events WHERE recruitment_audit_events.account_group_id=?1 AND ( entity_type='document' AND entity_id=?2 AND action='ai_apply_document_proposal' AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.analysisId')=?3 ) ORDER BY created_at DESC LIMIT 1")
      .bind(group,documentId, run.ref.id).first<{ id: string }>();
    if (!delivered) {
      try {
        await recruitmentDocumentApply(database, run, automaticRecruitmentReceipt(
          run,
          "recruitment-document-proposal",
          documentId,
          documentVersion,
        ));
      } catch (error) {
        failures.push(error);
      }
    }
  }

  if (failures.length) throw failures[0];
}

async function applyRecruitmentSurface(receipt: AiApplyReceipt): Promise<AiApplyResult> {
  const context = await recruitmentReceiptRun(receipt);
  receipt = context.receipt;
  const { database, run, scope } = context;
  const group = scope.accountGroupId;
  if (receipt.targetType === "recruitment-candidate-autofill") {
    return recruitmentCandidateApply(database, run, receipt);
  }
  if (receipt.targetType === "recruitment-document-proposal") {
    return recruitmentDocumentApply(database, run, receipt);
  }
  if (receipt.targetType !== "recruitment-analysis-review"
    || receipt.targetId !== run.ref.id) {
    throw new AiApplyVersionConflictError("Recruitment analysis apply target changed");
  }
  const analysis = await database.prepare("SELECT version FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ")
    .bind(group,run.ref.id).first<{ version: number }>();
  if (!analysis || Number(analysis.version) !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Recruitment analysis version changed");
  }
  const delivery = await recruitmentDeliveryContext(database, run, receipt);
  const auditId = crypto.randomUUID();
  const changedAt = new Date().toISOString();
  const after = recruitmentOutput(run);
  await runTenantTransaction(database, scope, [
    database.prepare("UPDATE recruitment_ai_analysis_runs SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
      .bind(changedAt, group, run.ref.id, receipt.targetVersionBefore),
    database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'ai_apply_analysis_review','analysis',?,?,?,?,?)")
      .bind(group, auditId, scope.actorUsername, run.ref.id, json(receipt.beforeSnapshot), json(after),
        json({ receiptId: receipt.id, analysisId: run.ref.id, versionAfter: receipt.targetVersionBefore + 1 }), changedAt),
  ], { checks: delivery.checks, requiredChanges: [0, 1] });
  return {
    afterSnapshot: after,
    auditId,
    targetVersionAfter: receipt.targetVersionBefore + 1,
  };
}

async function inspectRecruitmentApply(receipt: AiApplyReceipt): Promise<AiApplyInspection> {
  const context = await recruitmentReceiptRun(receipt);
  receipt = context.receipt;
  const { database, run, scope } = context;
  const group = scope.accountGroupId;
  if (receipt.targetType === "recruitment-candidate-autofill") {
    const candidate = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='') ")
      .bind(group,receipt.targetId).first<Record<string, unknown>>();
    if (!candidate) return { state: "diverged" };
    let profile: Record<string, unknown> = {};
    try { const parsed = JSON.parse(String(candidate.profile_payload || "{}")); if (isRecord(parsed)) profile = parsed; } catch { /* 数据损坏的目标视为已偏离原快照。 */ }
    const audit = await database.prepare("SELECT id FROM recruitment_audit_events WHERE account_group_id=? AND entity_type='candidate' AND entity_id=? AND action='ai_autofill_candidate' AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.receiptId')=? LIMIT 1")
      .bind(group, receipt.targetId, receipt.id).first<{ id: string }>();
    if (profile.aiAutofillAnalysisId === run.ref.id && audit) {
      return { state: "applied", afterSnapshot: candidate, auditId: audit.id, targetVersionAfter: Number(candidate.version) };
    }
    return Number(candidate.version) === receipt.targetVersionBefore ? { state: "before" } : { state: "diverged" };
  }
  if (receipt.targetType === "recruitment-document-proposal") {
    const document = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2 AND deleted_at='') ")
      .bind(group,receipt.targetId).first<Record<string, unknown>>();
    if (!document) return { state: "diverged" };
    const audit = await database.prepare("SELECT id FROM recruitment_audit_events WHERE recruitment_audit_events.account_group_id=?1 AND ( entity_type='document' AND entity_id=?2 AND action='ai_apply_document_proposal' AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.receiptId')=?3 ) ORDER BY created_at DESC LIMIT 1")
      .bind(group,receipt.targetId, receipt.id).first<{ id: string }>();
    if (audit) return { state: "applied", afterSnapshot: document, auditId: audit.id, targetVersionAfter: Number(document.version) };
    return Number(document.version) === receipt.targetVersionBefore ? { state: "before" } : { state: "diverged" };
  }
  if (receipt.targetType === "recruitment-analysis-review" && receipt.targetId === run.ref.id) {
    const analysis = await database.prepare("SELECT version FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND id=?")
      .bind(group, run.ref.id).first<{ version: number }>();
    const audit = await database.prepare("SELECT id,after_snapshot,metadata FROM recruitment_audit_events WHERE account_group_id=? AND entity_type='analysis' AND entity_id=? AND action='ai_apply_analysis_review' AND json_extract(metadata,'$.receiptId')=?")
      .bind(group, run.ref.id, receipt.id).first<{ id: string; after_snapshot: string; metadata: string }>();
    if (audit) return { state: "applied", afterSnapshot: JSON.parse(audit.after_snapshot), auditId: audit.id, targetVersionAfter: Number(JSON.parse(audit.metadata).versionAfter) };
    return analysis?.version === receipt.targetVersionBefore ? { state: "before" } : { state: "diverged" };
  }
  return { state: "diverged" };
}

export function recruitmentProviderHandler(executeProvider: AiExecutor): AiSurfaceHandler {
  return {
    apply: applyRecruitmentSurface,
    deliver: async (run) => {
      const database = (env as unknown as { DB?: D1Database }).DB;
      if (!database) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
      await deliverRecruitmentResult(database, run);
    },
    execute: executeProvider,
    inspectApply: inspectRecruitmentApply,
  };
}

// 简历收件箱分析：运行完成后写回收件箱分析与候选人字段，人工确认后才进入人才库。
async function deliverRecruitmentMailResult(run: AiRunView): Promise<void> {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
  const output = isRecord(run.outputSnapshot) ? run.outputSnapshot : null;
  if (!output) throw new AiApplyVersionConflictError("Recruitment mail AI output is incomplete");
  const snapshot = isRecord(run.inputSnapshot) ? run.inputSnapshot : {};
  const data = isRecord(snapshot.data) ? snapshot.data : {};
  const payload = isRecord(data.payload) ? data.payload : {};
  const inboxId = typeof payload.inboxId === "string" ? payload.inboxId : "";
  if (!inboxId) throw new AiApplyVersionConflictError("Recruitment mail AI input changed");
  const scope = await getAiRunExecutionScope(database, run.ref);
  await applyRecruitmentMailAnalysisRun(scope, {
    runId: run.ref.id,
    inboxId,
    jobId: typeof payload.jobId === "string" ? payload.jobId : "",
    jobTitle: typeof payload.jobTitle === "string" ? payload.jobTitle : "",
    model: run.model,
    output,
  });
}

export function recruitmentMailProviderHandler(executeProvider: AiExecutor): AiSurfaceHandler {
  return { deliver: deliverRecruitmentMailResult, execute: executeProvider };
}
