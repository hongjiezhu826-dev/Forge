import { qualificationCriterionKind, scoreQualificationReview } from "../../app/qualification/reviewScoring";
import type { QualificationPreReviewSnapshot } from "../../app/qualification/reviewWorkflowTypes";
import type { QualificationReview, QualificationStandard } from "../../app/qualification/types";
import type { AiRunView } from "../../features/ai/runTypes";

import { qualificationReviewError } from "./errors";
import { clip, record, parseJson } from "./shared";
import type { CaseRow } from "./types";

function normalizedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizedJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, normalizedJson(item)]));
  }
  return value;
}

function snapshotsEqual(left: unknown, right: unknown) {
  return JSON.stringify(normalizedJson(left)) === JSON.stringify(normalizedJson(right));
}

export function validTimestamp(value: string) {
  return Boolean(value) && Number.isFinite(Date.parse(value));
}

function strictStringArray(value: unknown, label: string) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim())) {
    throw qualificationReviewError(`AI 预评结果缺少完整的${label}。`, 400);
  }
  return value.map((item) => clip(item, 2_000)).slice(0, 30);
}

function validatedReviewItems(value: unknown): QualificationReview["items"] {
  const statuses = new Set(["met", "partial", "gap", "insufficient"]);
  const categories = new Set(["key-difference", "key-capability", "case-contribution", "organization-feedback"]);
  const evidenceStates = new Set(["supported", "partial", "not-found", "unreadable"]);
  if (!Array.isArray(value) || !value.length) {
    throw qualificationReviewError("AI 预评结果缺少逐项判断。", 400);
  }
  return value.slice(0, 80).map((raw) => {
    const item = record(raw);
    const id = clip(item.id, 120);
    const requirementId = clip(item.requirementId, 120);
    const category = clip(item.category, 40);
    const dimension = clip(item.dimension, 200);
    const requirement = clip(item.requirement, 4_000);
    const systemStatus = clip(item.systemStatus, 40);
    const finalStatus = clip(item.finalStatus, 40);
    const evidence = clip(item.evidence, 8_000);
    const note = clip(item.note, 4_000);
    const score = item.score === null ? null : Number(item.score);
    const maxScore = Number(item.maxScore);
    const evidenceState = clip(item.evidenceState, 40);
    if (!id || !dimension || !requirement || !statuses.has(systemStatus) || !statuses.has(finalStatus) || !evidence || !note) {
      throw qualificationReviewError("AI 预评逐项判断不完整，不能锁定为经理参考。", 400);
    }
    return {
      id,
      requirementId: requirementId || undefined,
      category: categories.has(category) ? category as QualificationReview["items"][number]["category"] : undefined,
      dimension,
      requirement,
      systemStatus: systemStatus as QualificationReview["items"][number]["systemStatus"],
      finalStatus: finalStatus as QualificationReview["items"][number]["finalStatus"],
      score: score === null || Number.isFinite(score) ? score : undefined,
      maxScore: Number.isFinite(maxScore) ? maxScore : undefined,
      evidenceState: evidenceStates.has(evidenceState) ? evidenceState as QualificationReview["items"][number]["evidenceState"] : undefined,
      evidence,
      note,
    };
  });
}

export function qualificationReviewRunInput(run: AiRunView, row: CaseRow) {
  if (run.ref.store !== "generic" || run.surface !== "qualification" || run.sourcePath !== "/qualification"
    || run.schemaVersion !== "qualification-v1" || run.sourceId !== `review:${String(row.id)}`) {
    throw qualificationReviewError("所选 AI 运行不属于当前任职资格评审案例。", 400);
  }
  const root = record(run.inputSnapshot);
  const contract = clip(root.contract, 80);
  const payload = record(root.payload);
  const source = clip(payload.source, 40);
  if (clip(payload.action, 40) !== "review"
    || contract === "forge-ai-provider/v1" && clip(root.outputKind, 80) !== "qualification-review"
    || contract !== "forge-ai-provider/v1" && contract !== "qualification-rules/v1"
    || source !== (contract === "qualification-rules/v1" ? "rules-fallback" : "provider")) {
    throw qualificationReviewError("所选 AI 运行不是可锁定的任职资格预评。", 400);
  }
  const input = record(payload.input);
  const boundCaseId = clip(input.caseId ?? input.id, 120);
  if (boundCaseId !== String(row.id)
    || clip(input.targetLevel, 40) !== String(row.target_level)
    || !snapshotsEqual(input.employee, parseJson(row.employee_snapshot, {}))
    || !snapshotsEqual(input.standard, parseJson(row.standard_snapshot, {}))) {
    throw qualificationReviewError("AI 运行的员工、标准或目标等级与当前案例快照不一致。", 400);
  }
  return source as "provider" | "rules-fallback";
}

export function validatedPreReviewSnapshot(run: AiRunView, row: CaseRow): QualificationPreReviewSnapshot {
  const mode = qualificationReviewRunInput(run, row);
  if (run.status !== "succeeded" || !validTimestamp(run.completedAt)) {
    throw qualificationReviewError("AI 预评尚未成功完成，不能进入分发阶段。", 409);
  }
  const output = record(run.outputSnapshot);
  const result = record(output.result);
  const conclusion = clip(result.conclusion, 40);
  if (clip(output.action, 40) !== "review" || clip(output.source, 40) !== mode
    || clip(result.employeeId, 120) !== String(row.qualification_employee_id)
    || clip(result.standardId, 120) !== String(row.standard_id)
    || clip(result.targetLevel, 40) !== String(row.target_level)
    || !["pending", "pass", "conditional", "not-pass"].includes(conclusion)) {
    throw qualificationReviewError("AI 预评结果与当前案例不匹配。", 400);
  }
  const reviewId = clip(result.id, 120);
  const calibrationNote = clip(result.calibrationNote, 4_000);
  if (!reviewId || !calibrationNote) {
    throw qualificationReviewError("AI 预评结果缺少评审编号或校准说明。", 400);
  }
  const standard = parseJson<QualificationStandard>(row.standard_snapshot, {} as QualificationStandard);
  const requirements = standard.levels?.find((level) => level.level === String(row.target_level))?.requirements ?? [];
  const rawItems = validatedReviewItems(result.items);
  const incoming = new Map(rawItems.map((item) => [item.requirementId, item]));
  if (!requirements.length || requirements.some((requirement) => !incoming.has(requirement.id))) {
    throw qualificationReviewError("AI 预评没有覆盖锁定标准的全部条目，不能分发给经理。", 400);
  }
  const items = requirements.map((requirement) => {
    const item = incoming.get(requirement.id)!;
    const category = qualificationCriterionKind(requirement);
    const maxScore = category === "key-capability" ? 3 : category === "case-contribution" ? 2 : category === "organization-feedback" ? 0.5 : 0;
    return {
      ...item,
      requirementId: requirement.id,
      category,
      dimension: requirement.dimension,
      requirement: requirement.description,
      score: category === "key-difference" ? null : item.score,
      maxScore,
    };
  });
  const scoreSummary = scoreQualificationReview(items.map((item) => ({
    requirementId: item.requirementId,
    score: item.score,
    rating: item.finalStatus,
  })), requirements);
  if (!scoreSummary.complete) {
    throw qualificationReviewError("AI 预评缺少有效的逐项分数，不能分发给经理。", 400);
  }
  const derivedConclusion: QualificationReview["conclusion"] = scoreSummary.recommendation === "not_pass"
    ? "not-pass"
    : scoreSummary.recommendation;
  return {
    mode,
    runKey: run.runKey,
    reviewId,
    items,
    strengths: strictStringArray(result.strengths, "优势"),
    gaps: strictStringArray(result.gaps, "差距"),
    conclusion: derivedConclusion,
    calibrationNote,
    scoreSummary,
    completedAt: run.completedAt,
    overrideReason: "",
    overriddenBy: "",
  };
}

export function storedPreReviewSnapshot(row: CaseRow): QualificationPreReviewSnapshot | null {
  const value = parseJson<QualificationPreReviewSnapshot | null>(row.ai_pre_review_snapshot, null);
  if (!value || typeof value !== "object" || !["provider", "rules-fallback", "audited-override"].includes(value.mode)
    || !validTimestamp(value.completedAt) || value.completedAt !== String(row.ai_completed_at || "")) return null;
  if (value.mode === "audited-override") {
    return value.overrideReason && value.overrideReason === String(row.ai_override_reason || "") && value.overriddenBy
      && value.runKey === String(row.ai_run_key || "") && value.calibrationNote && value.conclusion === "pending"
      && Array.isArray(value.items) && value.items.length === 0 ? value : null;
  }
  try {
    const validConclusion = ["pending", "pass", "conditional", "not-pass"].includes(value.conclusion);
    return !row.ai_override_reason && value.runKey && value.runKey === String(row.ai_run_key || "")
      && value.reviewId && value.calibrationNote && validConclusion
      && validatedReviewItems(value.items).length > 0
      && Array.isArray(value.strengths) && Array.isArray(value.gaps) ? value : null;
  } catch {
    return null;
  }
}
