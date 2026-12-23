import { env } from "cloudflare:workers";

import {
  claimRun as claimPersistedRun,
  getAuthorizedApplyReceipt,
  retireUnauthorizedAiWork,
  completeApplyReceipt as completePersistedApplyReceipt,
  failApplyReceipt as failPersistedApplyReceipt,
  finishRun as finishPersistedRun,
  isRunCancellationRequested,
  listPendingApplyReceipts as listPersistedPendingApplyReceipts,
  listRecoverableRunRefs as listPersistedRecoverableRunRefs,
  updateRunProgress as updatePersistedRunProgress,
  type CompleteApplyReceiptInput,
  type FinishAiRunInput,
} from "./runRepository";
import {
  AI_SURFACE_HANDLERS,
  AiApplyVersionConflictError,
  AiProviderExecutionError,
  AiSurfaceHandlerUnavailableError,
  isExecutableAiSurface,
  type AiApplyResult,
  type AiSurfaceHandlerRegistry,
} from "./surfaceHandlers";
import type {
  AiApplyReceipt,
  AiApplyReceiptRef,
  AiRunError,
  AiRunRef,
  AiRunView,
} from "./runTypes";

export type AiExecutionContext = Readonly<{
  defer(promise: Promise<unknown>): void;
  now(): Date;
}>;

export function createCloudflareAiExecutionContext(
  context: Pick<ExecutionContext, "waitUntil">,
  now: () => Date = () => new Date(),
): AiExecutionContext {
  return {
    defer: (promise) => { context.waitUntil(promise); },
    now,
  };
}

export type AiExecutionStore = Readonly<{
  retireUnauthorizedWork?(kind: "runs" | "receipts", limit: number, observedAt: string): Promise<void>;
  getApplyReceipt(ref: AiApplyReceiptRef): Promise<AiApplyReceipt>;
  claimRun(ref: AiRunRef, leaseToken: string, claimedAt: string, leaseExpiresAt: string): Promise<AiRunView | null>;
  completeApplyReceipt(receiptId: AiApplyReceiptRef, result: CompleteApplyReceiptInput, completedAt: string): Promise<AiApplyReceipt | null>;
  failApplyReceipt(receiptId: AiApplyReceiptRef, errorCode: string, failedAt: string): Promise<AiApplyReceipt | null>;
  finishRun(ref: AiRunRef, input: FinishAiRunInput): Promise<AiRunView>;
  isCancellationRequested(ref: AiRunRef, leaseToken: string): Promise<boolean>;
  listPendingApplyReceipts(limit: number): Promise<AiApplyReceipt[]>;
  listRecoverableRunRefs(before: string, limit: number): Promise<AiRunRef[]>;
  updateRunProgress(ref: AiRunRef, leaseToken: string, phase: string, percent: number, heartbeatAt: string): Promise<AiRunView | null>;
}>;

export type AiExecutionOptions = Readonly<{
  database?: D1Database;
  handlers?: AiSurfaceHandlerRegistry;
  leaseDurationMs?: number;
  now?: () => Date;
  store?: AiExecutionStore;
  token?: () => string;
}>;

type ExecutionRuntime = Readonly<{
  handlers: AiSurfaceHandlerRegistry;
  leaseDurationMs: number;
  now: () => Date;
  store: AiExecutionStore;
  token: () => string;
}>;

export type ExecutionOutcome = Readonly<{
  claimed: boolean;
  status: "canceled" | "failed" | "not-claimed" | "succeeded";
}>;

const EXECUTION_CANCELED = Symbol("ai-execution-canceled");
const DEFAULT_LEASE_DURATION_MS = 120_000;
const CANCELLATION_POLL_INTERVAL_MS = 1_000;
const RECOVERY_CONCURRENCY = 3;

function iso(date: Date) {
  const time = date.getTime();
  if (!Number.isFinite(time)) throw new Error("AI_EXECUTION_TIME_INVALID");
  return date.toISOString();
}

function createD1ExecutionStore(database: D1Database): AiExecutionStore {
  return {
    retireUnauthorizedWork: (kind, limit, observedAt) => retireUnauthorizedAiWork(database, kind, limit, observedAt),
    getApplyReceipt: (ref) => getAuthorizedApplyReceipt(database, ref),
    claimRun: (ref, leaseToken, claimedAt, leaseExpiresAt) =>
      claimPersistedRun(database, ref, leaseToken, claimedAt, leaseExpiresAt),
    completeApplyReceipt: (receiptId, result, completedAt) =>
      completePersistedApplyReceipt(database, receiptId, result, completedAt),
    failApplyReceipt: (receiptId, errorCode, failedAt) =>
      failPersistedApplyReceipt(database, receiptId, errorCode, failedAt),
    finishRun: (ref, input) => finishPersistedRun(database, ref, input),
    isCancellationRequested: (ref, leaseToken) => isRunCancellationRequested(database, ref, leaseToken),
    listPendingApplyReceipts: (limit) => listPersistedPendingApplyReceipts(database, limit),
    listRecoverableRunRefs: (before, limit) => listPersistedRecoverableRunRefs(database, before, limit),
    updateRunProgress: (ref, leaseToken, phase, percent, heartbeatAt) =>
      updatePersistedRunProgress(database, ref, leaseToken, phase, percent, heartbeatAt),
  };
}

function runtime(options: AiExecutionOptions = {}): ExecutionRuntime {
  const database = options.database ?? (env as { DB?: D1Database }).DB;
  const store = options.store ?? (database ? createD1ExecutionStore(database) : null);
  if (!store) throw new Error("AI_EXECUTION_DATABASE_UNAVAILABLE");
  return {
    handlers: options.handlers ?? AI_SURFACE_HANDLERS,
    leaseDurationMs: Math.max(30_000, Math.min(600_000, Math.trunc(options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS))),
    now: options.now ?? (() => new Date()),
    store,
    token: options.token ?? (() => `ai-worker:${crypto.randomUUID()}`),
  };
}

type ProviderExecutionErrorCode = AiProviderExecutionError["code"];

const PROVIDER_ERROR_CODES = new Set<ProviderExecutionErrorCode>([
  "AI_PROVIDER_ACCESS_REVOKED",
  "AI_PROVIDER_INVALID_INPUT",
  "AI_PROVIDER_NOT_CONFIGURED",
  "AI_PROVIDER_RESPONSE_INVALID",
  "AI_PROVIDER_UNAVAILABLE",
]);

function providerExecutionError(error: unknown) {
  const safeDiagnostics = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, item]) => /^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(key)
        && (typeof item === "boolean" || typeof item === "number" || typeof item === "string"))
      .slice(0, 12)
      .map(([key, item]) => [key, typeof item === "string" ? item.slice(0, 200) : item]);
    return entries.length
      ? Object.fromEntries(entries) as Record<string, boolean | number | string>
      : undefined;
  };
  if (error instanceof AiProviderExecutionError) {
    return { code: error.code, diagnostics: safeDiagnostics(error.diagnostics), safeReason: error.safeReason };
  }
  if (!error || typeof error !== "object" || Array.isArray(error)) return null;
  const candidate = error as Record<string, unknown>;
  return candidate.name === "AiProviderExecutionError"
    && typeof candidate.code === "string"
    && PROVIDER_ERROR_CODES.has(candidate.code as ProviderExecutionErrorCode)
    && typeof candidate.safeReason === "string"
    ? {
        code: candidate.code as AiProviderExecutionError["code"],
        diagnostics: safeDiagnostics(candidate.diagnostics),
        safeReason: candidate.safeReason.slice(0, 1_000),
      }
    : null;
}

function executionError(error: unknown, ref: AiRunRef): AiRunError {
  const unavailable = error instanceof AiSurfaceHandlerUnavailableError;
  const provider = providerExecutionError(error);
  return {
    code: unavailable ? "AI_SURFACE_HANDLER_UNAVAILABLE" : provider ? provider.code : "AI_EXECUTION_FAILED",
    correlationId: `ai:${ref.store}:${ref.id}:${crypto.randomUUID()}`,
    dataPreserved: true,
    ...(provider?.diagnostics ? { diagnostics: provider.diagnostics } : {}),
    nextAction: unavailable || provider?.code === "AI_PROVIDER_ACCESS_REVOKED" || provider?.code === "AI_PROVIDER_NOT_CONFIGURED" ? "contact-owner" : "retry",
    reason: unavailable
      ? "当前 AI 能力尚未完成服务端执行器注册。"
      : provider
        ? provider.safeReason
      : "执行环境未能完成本次 AI 运行；原始输入和证据已经保留。",
    title: unavailable || provider?.code === "AI_PROVIDER_NOT_CONFIGURED" ? "AI 能力暂不可用" : "AI 运行未完成",
  };
}

async function executeAiRun(ref: AiRunRef, current: ExecutionRuntime): Promise<ExecutionOutcome> {
  const claimedAt = current.now();
  const leaseToken = current.token();
  let run: AiRunView | null;
  try {
    run = await current.store.claimRun(
      ref,
      leaseToken,
      iso(claimedAt),
      iso(new Date(claimedAt.getTime() + current.leaseDurationMs)),
    );
  } catch {
    return { claimed: false, status: "failed" };
  }
  if (!run) return { claimed: false, status: "not-claimed" };

  const controller = new AbortController();
  let cancellationCheckInFlight = false;
  let cancellationObserved = false;
  let executionStopped = false;
  let heartbeatPhase = run.progress.phase || "running";
  let heartbeatPercent = run.progress.percent;
  const heartbeatIntervalMs = Math.max(5_000, Math.min(30_000, Math.trunc(current.leaseDurationMs / 3)));
  const heartbeatTimer = setInterval(() => {
    void current.store.updateRunProgress(
      ref,
      leaseToken,
      heartbeatPhase,
      heartbeatPercent,
      iso(current.now()),
    ).catch(() => null);
  }, heartbeatIntervalMs);
  const observeCancellation = async () => {
    if (executionStopped || cancellationCheckInFlight || controller.signal.aborted) return;
    cancellationCheckInFlight = true;
    try {
      if (!await current.store.isCancellationRequested(ref, leaseToken) || executionStopped) return;
      cancellationObserved = true;
      controller.abort(EXECUTION_CANCELED);
    } catch {
      // A transient status-read failure must not interrupt the provider; the next poll retries.
    } finally {
      cancellationCheckInFlight = false;
    }
  };
  const cancellationTimer = setInterval(() => {
    void observeCancellation();
  }, CANCELLATION_POLL_INTERVAL_MS);
  const cancelIfRequested = async () => {
    if (!cancellationObserved && !await current.store.isCancellationRequested(ref, leaseToken)) return;
    cancellationObserved = true;
    controller.abort(EXECUTION_CANCELED);
    throw EXECUTION_CANCELED;
  };
  const progress = async (phase: string, percent: number) => {
    await cancelIfRequested();
    const updated = await current.store.updateRunProgress(
      ref,
      leaseToken,
      phase,
      percent,
      iso(current.now()),
    );
    if (updated) {
      heartbeatPhase = phase;
      heartbeatPercent = percent;
      return;
    }
    await cancelIfRequested();
    throw new Error("AI_PROGRESS_REJECTED");
  };

  try {
    await cancelIfRequested();
    if (!isExecutableAiSurface(run.surface)) throw new AiSurfaceHandlerUnavailableError(run.surface);
    const handler = current.handlers[run.surface];
    const output = await handler.execute(run, controller.signal, progress);
    await cancelIfRequested();
    if (handler.complete) {
      await progress("delivering-business-result", 98);
      const deliveredAt = iso(current.now());
      await handler.complete({
        ...run,
        completedAt: deliveredAt,
        outputSnapshot: output,
        progress: {
          ...run.progress,
          heartbeatAt: deliveredAt,
          percent: 98,
          phase: "delivering-business-result",
        },
        status: "succeeded",
        updatedAt: deliveredAt,
      }, leaseToken, deliveredAt);
      return { claimed: true, status: "succeeded" };
    }
    const finished = await current.store.finishRun(ref, {
      actorUsername: leaseToken,
      completedAt: iso(current.now()),
      leaseToken,
      outputSnapshot: output,
      status: "succeeded",
    });
    if (handler.deliver) {
      try {
        await handler.deliver(finished);
      } catch {
        console.error("AI_TOOL_DELIVERY_FAILED", { ref, surface: run.surface });
      }
    }
    return { claimed: true, status: "succeeded" };
  } catch (error) {
    const canceled = cancellationObserved
      || error === EXECUTION_CANCELED
      || await current.store.isCancellationRequested(ref, leaseToken).catch(() => false);
    if (canceled) {
      controller.abort();
      const completedAt = iso(current.now());
      const terminate = isExecutableAiSurface(run.surface) ? current.handlers[run.surface].terminate : undefined;
      if (terminate) {
        const status = await terminate({
          ...run,
          completedAt,
          error: null,
          status: "canceled",
          updatedAt: completedAt,
        }, "canceled", leaseToken, completedAt, null);
        return { claimed: true, status };
      }
      await current.store.finishRun(ref, {
        actorUsername: leaseToken,
        completedAt,
        leaseToken,
        outputSnapshot: {},
        status: "canceled",
      });
      return { claimed: true, status: "canceled" };
    }
    const failure = executionError(error, ref);
    if (ref.store === "recruitment" && failure.diagnostics) {
      console.error("AI_RUN_VALIDATION_FAILED", {
        code: failure.code,
        diagnostics: failure.diagnostics,
        ref,
      });
    }
    const failedAt = iso(current.now());
    const terminate = isExecutableAiSurface(run.surface) ? current.handlers[run.surface].terminate : undefined;
    if (terminate) {
      const status = await terminate({
        ...run,
        completedAt: failedAt,
        error: failure,
        status: "failed",
        updatedAt: failedAt,
      }, "failed", leaseToken, failedAt, failure);
      return { claimed: true, status };
    }
    await current.store.finishRun(ref, {
      actorUsername: leaseToken,
      completedAt: failedAt,
      error: failure,
      leaseToken,
      outputSnapshot: {},
      status: "failed",
    });
    return { claimed: true, status: "failed" };
  } finally {
    executionStopped = true;
    clearInterval(cancellationTimer);
    clearInterval(heartbeatTimer);
  }
}

export function enqueueAiRun(
  context: AiExecutionContext,
  ref: AiRunRef,
  options: AiExecutionOptions = {},
): void {
  const current = runtime({ ...options, now: options.now ?? context.now });
  context.defer(executeAiRun(ref, current));
}

export function runAiRunNow(
  ref: AiRunRef,
  options: AiExecutionOptions = {},
): Promise<ExecutionOutcome> {
  return executeAiRun(ref, runtime(options));
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await operation(values[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function recoverExpiredAiRuns(
  limit = 25,
  options: AiExecutionOptions = {},
): Promise<Readonly<{ candidates: number; claimed: number; completed: number; failed: number }>> {
  const current = runtime(options);
  await current.store.retireUnauthorizedWork?.("runs", limit, iso(current.now()));
  const refs = await current.store.listRecoverableRunRefs(iso(current.now()), Math.max(1, Math.min(100, limit)));
  const outcomes = await mapWithConcurrency(refs, RECOVERY_CONCURRENCY, (ref) => executeAiRun(ref, current)
    .catch((): ExecutionOutcome => ({ claimed: false, status: "failed" })));
  return {
    candidates: refs.length,
    claimed: outcomes.filter(({ claimed }) => claimed).length,
    completed: outcomes.filter(({ status }) => status === "succeeded" || status === "canceled").length,
    failed: outcomes.filter(({ status }) => status === "failed").length,
  };
}

export async function applyPendingAiReceipt(
  receipt: AiApplyReceipt,
  options: AiExecutionOptions = {},
): Promise<AiApplyReceipt> {
  const current = runtime(options);
  receipt = await current.store.getApplyReceipt(receipt);
  if (!isExecutableAiSurface(receipt.surface)) {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_HANDLER_UNAVAILABLE", iso(current.now()));
    throw new AiSurfaceHandlerUnavailableError(receipt.surface);
  }
  const apply = current.handlers[receipt.surface].apply;
  if (!apply) {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_HANDLER_UNAVAILABLE", iso(current.now()));
    throw new AiSurfaceHandlerUnavailableError(receipt.surface);
  }
  const inspectApply = current.handlers[receipt.surface].inspectApply;
  const inspection = inspectApply ? await inspectApply(receipt) : null;
  if (inspection?.state === "applied") {
    const completed = await current.store.completeApplyReceipt(receipt, inspection, iso(current.now()));
    if (!completed) throw new Error("AI_APPLY_RECEIPT_FINALIZATION_DEFERRED");
    return completed;
  }
  if (inspection?.state === "diverged") {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_TARGET_DIVERGED", iso(current.now()));
    throw new AiApplyVersionConflictError("AI apply target diverged");
  }
  let applied: AiApplyResult;
  try {
    applied = await apply(receipt);
  } catch (error) {
    if (error instanceof AiApplyVersionConflictError) {
      await current.store.failApplyReceipt(receipt, "AI_APPLY_VERSION_CONFLICT", iso(current.now()));
    }
    throw error;
  }
  const completed = await current.store.completeApplyReceipt(receipt, applied, iso(current.now()));
  if (!completed) throw new Error("AI_APPLY_RECEIPT_FINALIZATION_DEFERRED");
  return completed;
}

export async function correctPendingAiReceipt(
  receipt: AiApplyReceipt,
  correction: unknown,
  options: AiExecutionOptions = {},
): Promise<AiApplyReceipt> {
  const current = runtime(options);
  receipt = await current.store.getApplyReceipt(receipt);
  if (!isExecutableAiSurface(receipt.surface)) {
    await current.store.failApplyReceipt(receipt, "AI_CORRECTION_HANDLER_UNAVAILABLE", iso(current.now()));
    throw new AiSurfaceHandlerUnavailableError(receipt.surface);
  }
  const correct = current.handlers[receipt.surface].correct;
  if (!correct) {
    await current.store.failApplyReceipt(receipt, "AI_CORRECTION_HANDLER_UNAVAILABLE", iso(current.now()));
    throw new AiSurfaceHandlerUnavailableError(receipt.surface);
  }
  const inspectApply = current.handlers[receipt.surface].inspectApply;
  const inspection = inspectApply ? await inspectApply(receipt) : null;
  if (inspection?.state === "applied") {
    const completed = await current.store.completeApplyReceipt(receipt, inspection, iso(current.now()));
    if (!completed) throw new Error("AI_CORRECTION_RECEIPT_FINALIZATION_DEFERRED");
    return completed;
  }
  if (inspection?.state === "diverged") {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_TARGET_DIVERGED", iso(current.now()));
    throw new AiApplyVersionConflictError("AI correction target diverged");
  }
  let applied: AiApplyResult;
  try {
    applied = await correct(receipt, correction);
  } catch (error) {
    if (error instanceof AiApplyVersionConflictError) {
      await current.store.failApplyReceipt(receipt, "AI_APPLY_VERSION_CONFLICT", iso(current.now()));
    }
    throw error;
  }
  const completed = await current.store.completeApplyReceipt(receipt, applied, iso(current.now()));
  if (!completed) throw new Error("AI_CORRECTION_RECEIPT_FINALIZATION_DEFERRED");
  return completed;
}

async function recoverApplyReceipt(
  receipt: AiApplyReceipt,
  current: ExecutionRuntime,
): Promise<"applied" | "deferred" | "failed" | "retried"> {
  receipt = await current.store.getApplyReceipt(receipt);
  const surface = receipt.surface;
  if (!isExecutableAiSurface(surface)) {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_HANDLER_UNAVAILABLE", iso(current.now()));
    return "failed";
  }
  const handler = current.handlers[surface];
  if (!handler.inspectApply) {
    await current.store.failApplyReceipt(receipt, "AI_APPLY_INSPECTOR_UNAVAILABLE", iso(current.now()));
    return "failed";
  }
  const inspection = await handler.inspectApply(receipt).catch(() => null);
  if (!inspection) return "deferred";
  if (inspection.state === "applied") {
    const completed = await current.store.completeApplyReceipt(receipt, inspection, iso(current.now())).catch(() => null);
    return completed ? "applied" : "deferred";
  }
  if (inspection.state === "diverged") {
    const failed = await current.store.failApplyReceipt(receipt, "AI_APPLY_TARGET_DIVERGED", iso(current.now())).catch(() => null);
    return failed ? "failed" : "deferred";
  }
  if (!handler.apply) {
    const failed = await current.store.failApplyReceipt(receipt, "AI_APPLY_HANDLER_UNAVAILABLE", iso(current.now())).catch(() => null);
    return failed ? "failed" : "deferred";
  }
  const applied: AiApplyResult | null = await handler.apply(receipt).catch(() => null);
  if (!applied) return "deferred";
  const completed = await current.store.completeApplyReceipt(receipt, applied, iso(current.now())).catch(() => null);
  return completed ? "retried" : "deferred";
}

export async function recoverPendingApplyReceipts(
  limit = 25,
  options: AiExecutionOptions = {},
): Promise<Readonly<{ applied: number; candidates: number; deferred: number; failed: number; retried: number }>> {
  const current = runtime(options);
  await current.store.retireUnauthorizedWork?.("receipts", limit, iso(current.now()));
  const receipts = await current.store.listPendingApplyReceipts(Math.max(1, Math.min(100, limit)));
  const outcomes: Array<"applied" | "deferred" | "failed" | "retried"> = [];
  for (const receipt of receipts) outcomes.push(await recoverApplyReceipt(receipt, current).catch(() => "deferred" as const));
  return {
    applied: outcomes.filter((outcome) => outcome === "applied" || outcome === "retried").length,
    candidates: receipts.length,
    deferred: outcomes.filter((outcome) => outcome === "deferred").length,
    failed: outcomes.filter((outcome) => outcome === "failed").length,
    retried: outcomes.filter((outcome) => outcome === "retried").length,
  };
}
