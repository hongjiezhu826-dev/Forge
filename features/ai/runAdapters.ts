import {
  AI_REVIEW_DECISIONS,
  AI_RUN_STATUSES,
  AI_RUN_SURFACES,
  encodeAiRunRef,
  type AiApplyReceipt,
  type AiReviewDecision,
  type AiRunError,
  type AiRunRef,
  type AiRunStatus,
  type AiRunSurface,
  type AiRunView,
} from "./runTypes";
import { aiRunTaskName, recruitmentAiTaskName } from "./runLabels";

export type AiRunRow = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parse(value: unknown, fallback: unknown = {}) {
  if (typeof value !== "string") return value ?? fallback;
  if (!value.trim()) return fallback;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return fallback;
  }
}

function record(value: unknown): Record<string, unknown> {
  const parsed = parse(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : {};
}

function normalizeSurface(value: unknown, store: AiRunRef["store"]): AiRunSurface {
  const surface = text(value).trim().toLowerCase();
  if (AI_RUN_SURFACES.includes(surface as AiRunSurface)) return surface as AiRunSurface;
  if (store === "recruitment" || surface.includes("recruit")) return "recruitment";
  if (surface.includes("qualification")) return "qualification";
  if (surface.includes("project")) return "project-partner";
  if (surface.includes("rookie")) return "rookie";
  if (surface.includes("quick") || surface.includes("thinker")) return "quickstart";
  if (surface.includes("workbench")) return "workbench";
  return "ai-runs";
}

function normalizeStatus(value: unknown, store: AiRunRef["store"]): AiRunStatus {
  const status = text(value).trim().toLowerCase();
  if (store === "recruitment" && status === "cancelled") return "canceled";
  if (["completed", "partial", "needs_review"].includes(status)) return "succeeded";
  return AI_RUN_STATUSES.includes(status as AiRunStatus) ? status as AiRunStatus : "failed";
}

function reviewDecision(value: unknown): AiReviewDecision | "pending" {
  const decision = text(value).trim().toLowerCase();
  if (AI_REVIEW_DECISIONS.includes(decision as AiReviewDecision)) return decision as AiReviewDecision;
  if (["accepted", "approved"].includes(decision)) return "accept";
  if (["rejected", "declined"].includes(decision)) return "reject";
  return "pending";
}

function elapsedMs(row: AiRunRow) {
  const started = Date.parse(text(row.queued_at) || text(row.started_at));
  if (!Number.isFinite(started)) return 0;
  const completed = Date.parse(text(row.completed_at));
  const ended = Number.isFinite(completed) ? completed : Date.now();
  return Math.max(0, ended - started);
}

function errorFrom(row: AiRunRow, store: AiRunRef["store"], status: AiRunStatus): AiRunError | null {
  if (status !== "failed") return null;
  const detail = record(row.error_detail);
  const code = text(detail.code) || text(row.error_code) || "AI_RUN_FAILED";
  const reason = text(detail.reason) || text(row.error_message) || "AI 运行未能完成。";
  const nextAction = text(detail.nextAction);
  const rawDiagnostics = record(detail.diagnostics);
  const diagnostics = Object.fromEntries(Object.entries(rawDiagnostics)
    .filter(([key, item]) => /^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(key)
      && (typeof item === "boolean" || typeof item === "number" || typeof item === "string"))
    .slice(0, 12)
    .map(([key, item]) => [key, typeof item === "string" ? item.slice(0, 200) : item])) as Record<string, boolean | number | string>;
  return {
    code,
    correlationId: text(detail.correlationId) || text(row.correlation_id) || `${store}:${text(row.id)}`,
    dataPreserved: detail.dataPreserved !== false,
    ...(Object.keys(diagnostics).length ? { diagnostics } : {}),
    nextAction: ["retry", "fix-input", "request-access", "contact-owner"].includes(nextAction)
      ? nextAction as AiRunError["nextAction"]
      : "retry",
    reason,
    title: text(detail.title) || "AI 运行失败",
  };
}

export function toAiApplyReceipt(row: AiRunRow | null | undefined): AiApplyReceipt | null {
  if (!row?.id || !row.run_store || !row.run_id) return null;
  const ref = { id: text(row.run_id), store: text(row.run_store) as AiRunRef["store"] };
  if (!ref.id || !["generic", "recruitment"].includes(ref.store)) return null;
  const status = text(row.status);
  return {
    ...(row.account_group_id ? { accountGroupId: text(row.account_group_id) } : {}),
    afterSnapshot: parse(row.after_snapshot),
    auditId: text(row.audit_id),
    beforeSnapshot: parse(row.before_snapshot),
    correctionOfReceiptId: text(row.correction_of_receipt_id),
    createdAt: text(row.created_at),
    errorCode: text(row.error_code),
    id: text(row.id),
    idempotencyKey: text(row.idempotency_key),
    plannedSnapshot: parse(row.planned_snapshot),
    reviewerUsername: text(row.reviewer_username),
    runKey: encodeAiRunRef(ref),
    status: ["pending", "applied", "failed"].includes(status)
      ? status as AiApplyReceipt["status"]
      : "failed",
    surface: normalizeSurface(row.surface, ref.store),
    targetId: text(row.target_id),
    targetType: text(row.target_type),
    targetVersionAfter: number(row.target_version_after),
    targetVersionBefore: number(row.target_version_before),
    updatedAt: text(row.updated_at),
  };
}

function recruitmentSourcePath(row: AiRunRow) {
  const subjectType = text(row.subject_type);
  if (subjectType === "mail-inbox") return "/recruitment?view=inbox";

  const subjectId = encodeURIComponent(text(row.subject_id));
  if (!subjectId) return "/recruitment";

  const applicationId = encodeURIComponent(text(row.application_id));
  const applicationPath = applicationId && `/recruitment?view=applications&applicationId=${applicationId}`;
  switch (subjectType) {
    case "application":
      return `/recruitment?view=applications&applicationId=${subjectId}`;
    case "interview":
      return `/recruitment?view=interviews&interviewId=${subjectId}`;
    case "candidate":
      return applicationPath || `/recruitment?view=talents&candidateId=${subjectId}`;
    case "document":
      return `${applicationPath || "/recruitment?view=dashboard"}&documentId=${subjectId}`;
    case "requisition":
      return `/recruitment?view=requisitions&requisitionId=${subjectId}`;
    case "position":
    case "job":
      return `/recruitment?view=jobs&jobId=${subjectId}`;
    default:
      return "/recruitment";
  }
}

function genericSourcePath(sourcePath: string, projectId: string, surface: AiRunSurface) {
  if (sourcePath !== "/projects" || !projectId) return sourcePath;
  const projectPath = `/projects?id=${encodeURIComponent(projectId)}`;
  return surface === "project-stakeholder-strategy" ? `${projectPath}&stakeholderView=map` : projectPath;
}

function toAiRunView(row: AiRunRow, ref: AiRunRef, receipt?: AiRunRow | null): AiRunView {
  const status = normalizeStatus(row.status, ref.store);
  const runKey = encodeAiRunRef(ref);
  const retryId = text(ref.store === "generic" ? row.retry_of_run_id : row.supersedes_run_id);
  const queuedAt = text(row.queued_at) || text(row.started_at);
  const progressPercent = number(row.progress_percent);
  const completed = ["canceled", "failed", "succeeded", "reviewed", "applied", "rejected", "audited"].includes(status);
  const surface = normalizeSurface(row.surface ?? (ref.store === "recruitment" ? "recruitment" : ""), ref.store);
  const projectId = ref.store === "generic" ? text(row.project_id) : "";
  const taskName = ref.store === "recruitment"
    ? recruitmentAiTaskName(text(row.analysis_type))
    : aiRunTaskName({ surface, taskName: surface === "quickstart" || surface === "rookie" ? text(row.source_id) : undefined });
  return {
    completedAt: text(row.completed_at),
    error: errorFrom(row, ref.store, status),
    inputSnapshot: parse(row.input_snapshot),
    model: text(row.model),
    outputSnapshot: parse(row.output_snapshot),
    progress: {
      elapsedMs: elapsedMs(row),
      heartbeatAt: text(row.heartbeat_at),
      percent: completed ? Math.max(progressPercent, 100) : Math.max(0, Math.min(99, progressPercent)),
      phase: text(row.progress_phase) || status,
      queuedAt,
    },
    projectId,
    promptVersion: text(row.prompt_version),
    receipt: toAiApplyReceipt(receipt),
    ref,
    retryOfRunKey: retryId ? encodeAiRunRef({ id: retryId, store: ref.store }) : null,
    review: {
      decision: reviewDecision(row.review_status),
      note: text(row.review_note),
      reviewedAt: text(row.reviewed_at) || (text(row.reviewed_by) ? text(row.updated_at) : ""),
      reviewerUsername: text(row.reviewed_by),
    },
    runKey,
    schemaVersion: text(row.schema_version),
    sourceId: ref.store === "generic" ? text(row.source_id) : text(row.subject_id),
    sourcePath: ref.store === "generic" ? genericSourcePath(text(row.source_path), projectId, surface) : recruitmentSourcePath(row),
    startedAt: text(row.started_at),
    status,
    surface,
    taskName,
    updatedAt: text(row.updated_at) || text(row.completed_at) || text(row.heartbeat_at) || text(row.started_at) || queuedAt,
    username: ref.store === "generic" ? text(row.username) : text(row.created_by),
  };
}

export function toGenericAiRunView(row: AiRunRow, receipt?: AiRunRow | null) {
  return toAiRunView(row, { ...(row.account_group_id ? { accountGroupId: text(row.account_group_id) } : {}), id: text(row.id), store: "generic" }, receipt);
}

export function toRecruitmentAiRunView(row: AiRunRow, receipt?: AiRunRow | null) {
  return toAiRunView(row, { ...(row.account_group_id ? { accountGroupId: text(row.account_group_id) } : {}), id: text(row.id), store: "recruitment" }, receipt);
}
