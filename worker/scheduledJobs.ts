import type { SafeLogInput } from "../lib/server/safeLogger";

export type ScheduledJobName =
  | "weekly-reports"
  | "probation-bot-notifications"
  | "administration-deliveries"
  | "feishu-notifications"
  | "recruitment-recommendations"
  | "recommendation-reply-notifications"
  | "feishu-task-cards"
  | "feishu-group-events"
  | "feishu-calendar"
  | "feishu-review-meetings"
  | "feishu-recruitment-interviews"
  | "feishu-integrations"
  | "feishu-integration-retention"
  | "feishu-task-center"
  | "recruitment-offer-expiry"
  | "recruitment-maintenance"
  | "feishu-directory-sync"
  | "automation-materialization"
  | "domain-event-publication"
  | "global-status-projection"
  | "stakeholder-alerts"
  | "project-collaboration"
  | "operations-cycle-purge"
  | "recruitment-mail-sync"
  | "file-compensation"
  | "enterprise-deletion"
  | "ai-run-retention"
  | "ai-run-recovery";

export type ScheduledJob = Readonly<{
  name: ScheduledJobName;
  run: () => Promise<unknown>;
}>;

export function selectScheduledJobs(cron: string, groups: {regular: readonly ScheduledJob[]; recovery: readonly ScheduledJob[]; stakeholders: readonly ScheduledJob[]}): readonly ScheduledJob[] {
  if (cron === '0 * * * *') return groups.stakeholders;
  if (cron === '* * * * *') return groups.recovery;
  return groups.regular;
}

type ScheduledJobStatus = "succeeded" | "failed";
type ScheduledJobCategory = "success" | "synchronous_failure" | "rejection" | "timeout";

export type ScheduledJobResult = Readonly<{
  name: ScheduledJobName;
  status: ScheduledJobStatus;
  category: ScheduledJobCategory;
  durationMs: number;
}>;

export type ScheduledRunSummary = Readonly<{
  status: "succeeded" | "partial_failure";
  durationMs: number;
  results: readonly ScheduledJobResult[];
}>;

export type ScheduledJobLogRecord =
  | Readonly<{
    event: "scheduled-job";
    name: ScheduledJobName;
    status: ScheduledJobStatus;
    category: ScheduledJobCategory;
    durationMs: number;
  }>
  | Readonly<{
    event: "scheduled-run";
    status: "succeeded" | "partial_failure";
    durationMs: number;
  }>;

type ScheduledEventLogger = (
  level: "info" | "warn" | "error",
  input: SafeLogInput,
) => void;

const SYNCHRONOUS_FAILURE = Symbol("scheduled-synchronous-failure");
const ASYNC_REJECTION = Symbol("scheduled-async-rejection");
const TIMEOUT_REJECTION = Symbol("scheduled-timeout-rejection");
const MAX_DURATION_MS = 3_600_000;

function monotonicNow(): number {
  const value = performance.now();
  return Number.isFinite(value) ? value : 0;
}

function boundedDuration(start: number, end: number): number {
  const elapsed = end - start;
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  return Math.min(MAX_DURATION_MS, Math.trunc(elapsed));
}

function isTimeoutReason(reason: unknown): boolean {
  if ((typeof reason !== "object" && typeof reason !== "function") || reason === null) return false;

  try {
    if (typeof DOMException !== "undefined") {
      const nativeNameGetter = Object.getOwnPropertyDescriptor(DOMException.prototype, "name")?.get;
      if (nativeNameGetter?.call(reason) === "TimeoutError") return true;
    }
  } catch {
    // Non-DOMException values fail the native brand check without exposing their fields.
  }

  try {
    const descriptor = Object.getOwnPropertyDescriptor(reason, "name");
    return descriptor !== undefined && "value" in descriptor && descriptor.value === "TimeoutError";
  } catch {
    return false;
  }
}

export function createScheduledLogAdapter(
  requestId: string,
  logger: ScheduledEventLogger,
): (record: ScheduledJobLogRecord) => void {
  return (record) => {
    const succeeded = record.status === "succeeded";
    const reasonCode = record.event === "scheduled-job"
      ? `${record.name}.${record.category}`
      : succeeded ? "all_succeeded" : "partial_failure";
    logger(succeeded ? "info" : "warn", {
      event: record.event === "scheduled-job" ? "worker.scheduled.job" : "worker.scheduled.summary",
      requestId,
      route: "/api/internal/scheduled",
      outcome: succeeded ? "succeeded" : "failed",
      reasonCode,
      ...(!succeeded ? { errorName: "UnknownError" as const } : {}),
    });
  };
}

export async function runScheduledJobs(
  jobs: readonly ScheduledJob[],
  logger: (record: ScheduledJobLogRecord) => void,
): Promise<ScheduledRunSummary> {
  const runStartedAt = monotonicNow();
  const starts: number[] = [];
  const ends: number[] = [];
  const pending = jobs.map((job, index) => Promise.resolve()
    .then(() => {
      starts[index] = monotonicNow();
      try {
        return job.run();
      } catch {
        throw SYNCHRONOUS_FAILURE;
      }
    })
    .then(
      () => undefined,
      (reason: unknown) => {
        if (reason === SYNCHRONOUS_FAILURE) throw SYNCHRONOUS_FAILURE;
        throw isTimeoutReason(reason) ? TIMEOUT_REJECTION : ASYNC_REJECTION;
      },
    )
    .finally(() => {
      ends[index] = monotonicNow();
    }));

  const settled = await Promise.allSettled(pending);
  const results: ScheduledJobResult[] = settled.map((result, index) => {
    const category: ScheduledJobCategory = result.status === "fulfilled"
      ? "success"
      : result.reason === SYNCHRONOUS_FAILURE
        ? "synchronous_failure"
        : result.reason === TIMEOUT_REJECTION
          ? "timeout"
          : "rejection";
    return {
      name: jobs[index].name,
      status: category === "success" ? "succeeded" : "failed",
      category,
      durationMs: boundedDuration(starts[index] ?? runStartedAt, ends[index] ?? monotonicNow()),
    };
  });
  const status: ScheduledRunSummary["status"] = results.every((result) => result.status === "succeeded")
    ? "succeeded"
    : "partial_failure";
  const summary: ScheduledRunSummary = {
    status,
    durationMs: boundedDuration(runStartedAt, monotonicNow()),
    results,
  };

  for (const result of results) logger({ event: "scheduled-job", ...result });
  logger({ event: "scheduled-run", status: summary.status, durationMs: summary.durationMs });
  return summary;
}
