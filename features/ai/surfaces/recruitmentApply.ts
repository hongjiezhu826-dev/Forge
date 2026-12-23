import { env } from "cloudflare:workers";
import { prepareRecruitmentDocumentGuard } from "../../../db/recruitment/repository/documentGuards";
import { runTenantTransaction, tenantTransactionCheck } from "../../../db/tenantTransactions";
import { AiApplyVersionConflictError } from "../errors";
import { readAiInput } from "../inputSnapshotStorage";
import { recruitmentAiWriteCheck, recruitmentDocumentSourceGuard } from "../recruitmentRunAccess";
import { toRecruitmentAiRunView } from "../runAdapters";
import { getAiApplyReceiptContext, getAiRunExecutionScope } from "../runRepository";
import type { AiApplyReceipt, AiRunView } from "../runTypes";
import { isRecord, json, providerInput, type AiApplyResult } from "./shared";

function recruitmentEnvelope(run: AiRunView) {
  return providerInput(run.inputSnapshot);
}

export function recruitmentPayload(run: AiRunView) {
  const payload = recruitmentEnvelope(run).payload;
  if (!isRecord(payload)) throw new AiApplyVersionConflictError("Recruitment AI input changed");
  return payload;
}

export function recruitmentOutput(run: AiRunView) {
  if (!isRecord(run.outputSnapshot)) throw new AiApplyVersionConflictError("Recruitment AI output is incomplete");
  return run.outputSnapshot;
}

export async function recruitmentReceiptRun(receipt: AiApplyReceipt) {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) throw new Error("AI_APPLY_DATABASE_UNAVAILABLE");
  const context = await getAiApplyReceiptContext(database, receipt);
  receipt = context.receipt;
  const run = context.run;
  const ref = run.ref;
  if (!run || run.runKey !== receipt.runKey || run.surface !== "recruitment" || ref.store !== "recruitment") {
    throw new AiApplyVersionConflictError("Recruitment AI apply run changed");
  }
  return { database, run, scope: context.scope, receipt: context.receipt };
}

/** 自动交付只依据已持久化的运行及其原始授权。 */
export async function recruitmentDeliveryContext(database: D1Database, offered: AiRunView, receipt?: AiApplyReceipt) {
  if (offered.ref.store !== "recruitment" || !offered.ref.accountGroupId) throw new AiApplyVersionConflictError("Recruitment enterprise context is missing");
  const row = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND id=?")
    .bind(offered.ref.accountGroupId, offered.ref.id).first<Record<string, unknown>>();
  if (!row) throw new AiApplyVersionConflictError("Recruitment AI run no longer exists");
  const run = toRecruitmentAiRunView({...row,input_snapshot:JSON.stringify(await readAiInput(database,{accountGroupId:offered.ref.accountGroupId,store:offered.ref.store,id:offered.ref.id},row.input_snapshot))});
  if (run.runKey !== offered.runKey || json(run.inputSnapshot) !== json(offered.inputSnapshot) || json(run.outputSnapshot) !== json(offered.outputSnapshot)
    || !["succeeded", "reviewed", "applied", "audited"].includes(run.status) || ["reject", "overturn"].includes(run.review.decision || "")) {
    throw new AiApplyVersionConflictError("Recruitment AI result changed");
  }
  const automatic = !receipt || receipt.id === `auto-delivery:${run.ref.id}:${receipt.targetType}`;
  const context = !automatic && receipt ? await getAiApplyReceiptContext(database, receipt) : null;
  const scope = context?.scope || await getAiRunExecutionScope(database, run.ref, row);
  if (context && (context.run.runKey !== run.runKey || context.receipt.runKey !== receipt?.runKey)) throw new AiApplyVersionConflictError("Recruitment receipt changed");
  const payload = recruitmentPayload(run);
  const captured = isRecord(payload.context) ? payload.context : {};
  if (payload.analysisType !== row.analysis_type || (payload.subjectId && payload.subjectId !== row.subject_id)
    || (payload.subjectType && payload.subjectType !== row.subject_type)
    || (row.analysis_type === "candidate_profile" && (!isRecord(captured.candidate) || captured.candidate.id !== row.subject_id))) {
    throw new AiApplyVersionConflictError("Recruitment source binding changed");
  }
  const checks = [recruitmentAiWriteCheck(database, scope, row), tenantTransactionCheck(database,
    `EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND id=? AND status=?
      AND execution_scope=? AND input_snapshot=? AND output_snapshot=? AND subject_type=? AND subject_id=? AND requisition_id=? AND application_id=?)`,
    scope.accountGroupId, run.ref.id, row.status, row.execution_scope, row.input_snapshot, row.output_snapshot, row.subject_type, row.subject_id, row.requisition_id, row.application_id)];
  if (context) checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_ai_apply_receipts WHERE account_group_id=? AND id=? AND run_store='recruitment'
    AND run_id=? AND status='pending' AND execution_scope=? AND target_type=? AND target_id=? AND target_version_before=?)`,
    scope.accountGroupId, context.receipt.id, run.ref.id, context.row.execution_scope, context.receipt.targetType, context.receipt.targetId, context.receipt.targetVersionBefore));
  const documentId = String(payload.documentId || (isRecord(captured.document) ? captured.document.id || "" : ""));
  if (documentId) {
    const actor = { accountGroup: scope, userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole };
    const { getRecruitmentDocument } = await import("../../../db/recruitmentOperatingSystem");
    const document = await getRecruitmentDocument(actor, documentId);
    if (!document) throw new AiApplyVersionConflictError("Recruitment document is no longer accessible");
    const documentGuard = await prepareRecruitmentDocumentGuard(database, actor, String(document.row.entity_type), String(document.row.entity_id), document.row);
    const binding = recruitmentDocumentSourceGuard(scope, row, documentId);
    const source = await database.prepare(`SELECT ${binding.sql} AS allowed`).bind(...binding.bindings).first<{ allowed: number }>();
    if (!source?.allowed) throw new AiApplyVersionConflictError("Recruitment document source changed");
    checks.push(...documentGuard.checks, tenantTransactionCheck(database, binding.sql, ...binding.bindings));
  }
  return { run, row, scope, checks, receipt: context?.receipt || receipt };
}

function recruitmentDocumentProposal(analysisType: unknown, output: Record<string, unknown>) {
  if (analysisType === "job_extraction") return isRecord(output.proposedFields) ? output.proposedFields : {};
  if (analysisType === "candidate_profile") return { ...(isRecord(output.basicInfo) ? output.basicInfo : {}), summary: String(output.summary ?? "").slice(0, 6_000) };
  return {
    conclusion: String(output.conclusion ?? "").slice(0, 240),
    ...(analysisType === "application_match" ? { matchScore: output.matchScore ?? null } : {}),
    summary: String(output.summary ?? "").slice(0, 6_000),
  };
}

function candidateValue(current: unknown, proposed: unknown, max: number) {
  const existing = String(current ?? "").trim();
  const suggestion = String(proposed ?? "").trim().slice(0, max);
  return existing || suggestion;
}

export async function recruitmentCandidateApply(
  database: D1Database,
  run: AiRunView,
  receipt: AiApplyReceipt,
): Promise<AiApplyResult> {
  const delivery = await recruitmentDeliveryContext(database, run, receipt);
  run = delivery.run;
  receipt = delivery.receipt!;
  const { scope, checks } = delivery;
  const group = scope.accountGroupId;
  const payload = recruitmentPayload(run);
  const context = isRecord(payload.context) ? payload.context : {};
  const captured = isRecord(context.candidate) ? context.candidate : {};
  const candidateId = String(captured.id ?? run.sourceId ?? "");
  const capturedVersion = Number(captured.version ?? -1);
  if (payload.analysisType !== "candidate_profile"
    || receipt.targetType !== "recruitment-candidate-autofill"
    || !candidateId
    || receipt.targetId !== candidateId
    || capturedVersion !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Recruitment candidate apply target changed");
  }
  const before = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='') ")
    .bind(group,candidateId).first<Record<string, unknown>>();
  if (!before || Number(before.version) !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Recruitment candidate version changed");
  }
  const output = recruitmentOutput(run);
  const basic = isRecord(output.basicInfo) ? output.basicInfo : {};
  const currentProfile = (() => {
    try {
      const parsed: unknown = JSON.parse(String(before.profile_payload || "{}"));
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  })();
  const proposedExperience = basic.experienceYears === null || basic.experienceYears === undefined || basic.experienceYears === "" ? NaN : Number(basic.experienceYears);
  const experience = before.experience_years === null || before.experience_years === undefined
    ? Number.isFinite(proposedExperience) ? Math.max(0, Math.min(80, Math.round(proposedExperience * 10) / 10)) : before.experience_years
    : before.experience_years;
  const appliedAt = new Date().toISOString();
  const profile = { ...currentProfile,
    school: candidateValue(currentProfile.school, basic.school, 240),
    major: candidateValue(currentProfile.major, basic.major, 240),
    skills: Array.isArray(currentProfile.skills) && currentProfile.skills.length ? currentProfile.skills
      : Array.isArray(output.skills) ? output.skills.map(value => String(typeof value === "string" ? value : isRecord(value) ? value.skill ?? "" : "").trim().slice(0,240)).filter(Boolean) : [],
    aiAutofillAnalysisId: run.ref.id, aiAutofillAt: appliedAt };
  const statement = database.prepare("UPDATE recruitment_candidates SET name=?2,email=?3,phone=?4,current_title=?5,experience_years=?6,education=?7,location=?8,summary=?9,profile_payload=?10,version=version+1,updated_at=?11 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?12 AND version=?13 AND deleted_at='') ")
    .bind(group,
      candidateValue(before.name, basic.name, 160),
      candidateValue(before.email, basic.email, 320),
      candidateValue(before.phone, basic.phone, 80),
      candidateValue(before.current_title, basic.currentTitle, 240),
      experience,
      candidateValue(before.education, basic.education, 240),
      candidateValue(before.location, basic.location, 240),
      candidateValue(before.summary, output.summary, 6_000),
      json(profile),
      appliedAt,
      candidateId,
      receipt.targetVersionBefore,
    );
  const after = { ...before, name: candidateValue(before.name, basic.name, 160),
    email: candidateValue(before.email, basic.email, 320), phone: candidateValue(before.phone, basic.phone, 80),
    current_title: candidateValue(before.current_title, basic.currentTitle, 240), experience_years: experience,
    education: candidateValue(before.education, basic.education, 240), location: candidateValue(before.location, basic.location, 240),
    summary: candidateValue(before.summary, output.summary, 6_000), profile_payload: json(profile),
    version: receipt.targetVersionBefore + 1, updated_at: appliedAt };
  const auditId = crypto.randomUUID();
  const audit = database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
    .bind(group,auditId, receipt.reviewerUsername, "ai_autofill_candidate", "candidate", candidateId, json(before), json(after), json({ analysisId: run.ref.id, blankFieldsOnly: true, receiptId: receipt.id }), appliedAt);
  await runTenantTransaction(database, scope, [statement, audit], { checks, requiredChanges: [0, 1] });
  return { afterSnapshot: after ?? {}, auditId, targetVersionAfter: receipt.targetVersionBefore + 1 };
}

export async function recruitmentDocumentApply(
  database: D1Database,
  run: AiRunView,
  receipt: AiApplyReceipt,
): Promise<AiApplyResult> {
  const delivery = await recruitmentDeliveryContext(database, run, receipt);
  run = delivery.run;
  receipt = delivery.receipt!;
  const { scope, checks } = delivery;
  const group = scope.accountGroupId;
  const payload = recruitmentPayload(run);
  const documentId = String(payload.documentId ?? "");
  if (receipt.targetType !== "recruitment-document-proposal" || !documentId || receipt.targetId !== documentId) {
    throw new AiApplyVersionConflictError("Recruitment document apply target changed");
  }
  const before = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2 AND deleted_at='') ")
    .bind(group,documentId).first<Record<string, unknown>>();
  if (!before || Number(before.version) !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Recruitment document version changed");
  }
  const output = recruitmentOutput(run);
  const proposedFields = recruitmentDocumentProposal(payload.analysisType, output);
  const appliedAt = new Date().toISOString();
  const statement = database.prepare("UPDATE recruitment_documents SET proposed_fields=?2,extraction_status='needs_review',extraction_error='',version=version+1,updated_at=?3 WHERE recruitment_documents.account_group_id=?1 AND ( id=?4 AND version=?5 AND deleted_at='') ")
    .bind(group,json(proposedFields), appliedAt, documentId, receipt.targetVersionBefore);
  const after = { ...before, proposed_fields: json(proposedFields), extraction_status: "needs_review", extraction_error: "",
    version: receipt.targetVersionBefore + 1, updated_at: appliedAt };
  const auditId = crypto.randomUUID();
  const audit = database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
    .bind(group,auditId, receipt.reviewerUsername, "ai_apply_document_proposal", "document", documentId, json(before), json(after), json({ analysisId: run.ref.id, receiptId: receipt.id }), appliedAt);
  await runTenantTransaction(database, scope, [statement, audit], { checks, requiredChanges: [0, 1] });
  return { afterSnapshot: after ?? {}, auditId, targetVersionAfter: receipt.targetVersionBefore + 1 };
}
