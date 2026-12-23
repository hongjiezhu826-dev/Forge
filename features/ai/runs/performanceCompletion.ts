import { tenantRequireChanges, tenantTransactionCheck } from "../../../db/tenantTransactions";
import type { AiRunRow } from "../runAdapters";
import type { AiRunError, AiRunView } from "../runTypes";
import { AiRunRepositoryError, nowIso, clip, json, rawRun } from "./shared";
import { scopedRef, getAiRunExecutionScope, runAiTransaction } from "./access";
import { eventInsertAfterChange } from "./events";

type PerformanceRunBinding = Readonly<{
  draftId: string;
  draftRevision: number;
  feature: string;
  targetVersion: number;
}>;

function performanceRunBinding(run: Pick<AiRunView, "inputSnapshot" | "sourceId" | "surface">): PerformanceRunBinding {
  const root = run.inputSnapshot && typeof run.inputSnapshot === "object" && !Array.isArray(run.inputSnapshot)
    ? run.inputSnapshot as Record<string, unknown>
    : {};
  const envelope = root.data && typeof root.data === "object" && !Array.isArray(root.data)
    ? root.data as Record<string, unknown>
    : root;
  const metadata = envelope.metadata && typeof envelope.metadata === "object" && !Array.isArray(envelope.metadata)
    ? envelope.metadata as Record<string, unknown>
    : {};
  const draftId = clip(metadata.draftId, 512);
  const feature = clip(metadata.feature, 8);
  const draftRevision = Number(metadata.draftRevision);
  const targetVersion = Number(metadata.targetVersion);
  if (run.surface !== "performance"
    || metadata.contract !== "performance-ai-metadata/v1"
    || draftId !== run.sourceId
    || !/^A(?:[1-9]|1[0-4])$/u.test(feature)
    || !Number.isSafeInteger(draftRevision) || draftRevision < 1
    || !Number.isSafeInteger(targetVersion) || targetVersion < 1) {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "绩效 AI 运行缺少可核验的草稿版本。 ");
  }
  return { draftId, draftRevision, feature, targetVersion };
}

function performanceRunDuration(row: AiRunRow, completedAt: string) {
  const startedAt = Date.parse(String(row.started_at || row.queued_at || ""));
  return Number.isFinite(startedAt) ? Math.max(0, Date.parse(completedAt) - startedAt) : 0;
}

/** 候选结果交付与运行终态在同一租户事务中保存。 */
export async function completePerformanceAiDelivery(
  database: D1Database,
  run: AiRunView,
  leaseTokenInput: string,
  completedAtInput: string,
): Promise<void> {
  if (run.ref.store !== "generic" || run.surface !== "performance") {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "绩效 AI 运行引用无效。");
  }
  const binding = performanceRunBinding(run);
  const scope = await getAiRunExecutionScope(database, run.ref);
  const ref = scopedRef(run.ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  const leaseToken = clip(leaseTokenInput, 160);
  const completedAt = nowIso(completedAtInput);
  if (!leaseToken) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行完成时缺少租约。");
  const output = json(run.outputSnapshot, 500_000);
  const durationMs = performanceRunDuration(row, completedAt);
  const draft = await database.prepare(`SELECT feature,target_version,current_revision,run_id,state FROM performance_ai_drafts
    WHERE account_group_id=? AND id=? AND creator_user_id=?`).bind(scope.accountGroupId, binding.draftId, scope.actorUserId).first<{
      current_revision: number;
      feature: string;
      run_id: string | null;
      state: string;
      target_version: number;
    }>();
  if (!draft || draft.feature !== binding.feature || draft.target_version !== binding.targetVersion
    || draft.run_id !== ref.id || draft.state !== "running") {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "绩效 AI 草稿关联已经变化。");
  }
  const historical = draft.current_revision !== binding.draftRevision;
  const draftUpdate = historical
    ? database.prepare(`UPDATE performance_ai_drafts SET state='draft',run_id=NULL,selected_candidate_id=NULL,updated_at=?
        WHERE account_group_id=? AND id=? AND feature=? AND target_version=? AND current_revision=?
          AND current_revision<>? AND run_id=? AND state='running' RETURNING id`).bind(
      completedAt, scope.accountGroupId, binding.draftId, binding.feature, binding.targetVersion,
      draft.current_revision, binding.draftRevision, ref.id,
    )
    : database.prepare(`UPDATE performance_ai_drafts SET state='ready',updated_at=?
        WHERE account_group_id=? AND id=? AND feature=? AND target_version=? AND current_revision=?
          AND run_id=? AND state='running' RETURNING id`).bind(
      completedAt, scope.accountGroupId, binding.draftId, binding.feature, binding.targetVersion,
      binding.draftRevision, ref.id,
    );
  try {
    await runAiTransaction(database, scope, ref, [
      draftUpdate,
      database.prepare(`UPDATE forge_ai_runs SET status='succeeded',output_snapshot=?,error_code='',error_message='',error_detail='',
        progress_phase='succeeded',progress_percent=100,heartbeat_at=?,completed_at=?,duration_ms=?,lease_token='',lease_expires_at='',updated_at=?
        WHERE account_group_id=? AND id=? AND surface='performance' AND source_id=? AND status='running'
          AND lease_token=? AND cancel_requested_at='' AND changes()=1 RETURNING id`).bind(
        output, completedAt, completedAt, durationMs, completedAt, scope.accountGroupId, ref.id,
        binding.draftId, leaseToken,
      ),
      eventInsertAfterChange(database, {
        actorUsername: scope.actorUsername,
        createdAt: completedAt,
        eventType: historical ? "finished_succeeded_historical" : "finished_succeeded",
        fromStatus: "running",
        payload: historical ? { currentRevision: draft.current_revision, draftRevision: binding.draftRevision } : {},
        ref,
        toStatus: "succeeded",
      }),
    ], { requiredChanges: [0, 1, 2] });
  } catch (cause) {
    if (cause instanceof AiRunRepositoryError) throw cause;
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "绩效 AI 草稿版本或运行租约已变化。");
  }
}

/** 运行失败或取消时保留人工草稿，跳过模型候选结果落库。 */
export async function completePerformanceAiTerminal(
  database: D1Database,
  run: AiRunView,
  requestedStatus: "canceled" | "failed",
  leaseTokenInput: string,
  completedAtInput: string,
  error: AiRunError | null,
): Promise<"canceled" | "failed"> {
  if (run.ref.store !== "generic" || run.surface !== "performance") {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "绩效 AI 运行引用无效。");
  }
  const binding = performanceRunBinding(run);
  const ref = run.ref;
  if (!ref.accountGroupId) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "绩效 AI 运行缺少企业上下文。");
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  const leaseToken = clip(leaseTokenInput, 160);
  const completedAt = nowIso(completedAtInput);
  if (!leaseToken) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行完成时缺少租约。");
  const currentStatus = String(row.status);
  if (row.surface !== "performance" || row.source_id !== binding.draftId || !["running", "canceling"].includes(currentStatus)
    || row.lease_token !== leaseToken) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "绩效 AI 运行租约已经变化。");
  const status = currentStatus === "canceling" || Boolean(row.cancel_requested_at) ? "canceled" as const : requestedStatus;
  const draftState = status === "canceled" ? "cancelled" : "failed";
  const durationMs = performanceRunDuration(row, completedAt);
  try {
    await database.batch([
      tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=?
        AND surface='performance' AND source_id=? AND status=? AND lease_token=?)`,
      ref.accountGroupId, ref.id, binding.draftId, currentStatus, leaseToken),
      database.prepare(`UPDATE performance_ai_drafts SET
          state=CASE WHEN current_revision=? THEN ? ELSE 'draft' END,
          run_id=CASE WHEN current_revision=? THEN run_id ELSE NULL END,
          selected_candidate_id=CASE WHEN current_revision=? THEN selected_candidate_id ELSE NULL END,
          updated_at=?
        WHERE account_group_id=? AND id=? AND feature=? AND target_version=? AND run_id=? AND state='running'`).bind(
        binding.draftRevision, draftState, binding.draftRevision, binding.draftRevision, completedAt,
        ref.accountGroupId, binding.draftId, binding.feature, binding.targetVersion, ref.id,
      ),
      database.prepare(`UPDATE forge_ai_runs SET status=?,output_snapshot='{}',error_code=?,error_message=?,error_detail=?,
        progress_phase=?,progress_percent=100,heartbeat_at=?,completed_at=?,duration_ms=?,lease_token='',lease_expires_at='',updated_at=?
        WHERE account_group_id=? AND id=? AND surface='performance' AND source_id=? AND status=? AND lease_token=? RETURNING id`).bind(
        status,
        status === "failed" ? clip(error?.code, 80) : "",
        status === "failed" ? clip(error?.reason, 4_000) : "",
        status === "failed" && error ? json(error, 20_000) : "",
        status, completedAt, completedAt, durationMs, completedAt,
        ref.accountGroupId, ref.id, binding.draftId, currentStatus, leaseToken,
      ),
      tenantRequireChanges(database),
      eventInsertAfterChange(database, {
        actorUsername: "system:ai-worker",
        createdAt: completedAt,
        eventType: `finished_${status}`,
        fromStatus: currentStatus,
        payload: { errorCode: status === "failed" ? error?.code || "" : "" },
        ref,
        toStatus: status,
      }),
    ]);
  } catch (cause) {
    if (cause instanceof AiRunRepositoryError) throw cause;
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "绩效 AI 草稿版本或运行租约已变化。");
  }
  return status;
}
