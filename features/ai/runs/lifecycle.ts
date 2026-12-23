import { assistantRequest } from "../feishuAssistantRunAccess";
import { isRemovedModuleAiSurface } from "../removedModuleSurfaces";
import { parseAssistantAnswer } from "../../../lib/feishu/assistantAnswer";
import type { AssistantSourceRef } from "../../../lib/feishu/assistantContracts";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import type { TenantScope } from "../../../db/accountGroupTypes";
import type { AiRunRow } from "../runAdapters";
import { canTransitionAiRun, type AiRunRef, type AiRunStatus, type AiRunView } from "../runTypes";
import type { AiRunActor, FinishAiRunInput } from "./types";
import { AiRunRepositoryError, nowIso, clip, json, changes, rawRun } from "./shared";
import { aiActorScope, scopedRef, getAiRunExecutionScope, canWrite, runAiTransaction } from "./access";
import { latestReceipt } from "./applyReceipts";
import { adapt, statusView } from "./chunks";
import { eventInsertAfterChange } from "./events";

function hasExpiredLease(row: AiRunRow, observedAt: string) {
  const leaseToken = String(row.lease_token || "");
  const leaseExpiresAt = Date.parse(String(row.lease_expires_at || ""));
  const observedTime = Date.parse(observedAt);
  return !leaseToken || !Number.isFinite(leaseExpiresAt) || leaseExpiresAt <= observedTime;
}

export async function claimRun(
  database: D1Database,
  ref: AiRunRef,
  leaseToken: string,
  claimedAt?: string,
  leaseExpiresAt?: string,
): Promise<AiRunView | null> {
  const row = await rawRun(database, ref);
  const scope = row ? await getAiRunExecutionScope(database, ref, row) : null;
  if (!row) return null;
  const current = statusView(row, ref);
  if (!["queued", "running", "canceling"].includes(current.status)) return null;
  const now = nowIso(claimedAt);
  const expiresAt = nowIso(leaseExpiresAt);
  const token = clip(leaseToken, 160);
  if (!token || expiresAt <= now) throw new AiRunRepositoryError("AI_RUN_INVALID", "AI 运行租约无效。");
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status=CASE WHEN status='canceling' THEN 'canceling' ELSE 'running' END,lease_token=?,lease_expires_at=?,
        heartbeat_at=?,started_at=CASE WHEN started_at='' THEN ? ELSE started_at END,
        progress_phase=CASE WHEN progress_phase='queued' THEN 'running' ELSE progress_phase END,
        updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status IN ('queued','running','canceling')
        AND (lease_expires_at='' OR lease_expires_at<?) RETURNING id`).bind(ref.accountGroupId, token, expiresAt, now, now, now, ref.id, now)
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status=CASE WHEN status='canceling' THEN 'canceling' ELSE 'running' END,lease_token=?,lease_expires_at=?,
        heartbeat_at=?,started_at=CASE WHEN started_at='' THEN ? ELSE started_at END,
        progress_phase=CASE WHEN progress_phase='queued' THEN 'running' ELSE progress_phase END,
        updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status IN ('queued','running','canceling')
        AND (lease_expires_at='' OR lease_expires_at<?) RETURNING id`).bind(ref.accountGroupId, token, expiresAt, now, now, now, ref.id, now);
  const results = await runAiTransaction(database, scope!, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername: token,
      createdAt: now,
      eventType: current.status === "canceling" ? "cancellation_lease_claimed" : "lease_claimed",
      fromStatus: current.status,
      payload: { leaseExpiresAt: expiresAt },
      ref,
      toStatus: current.status === "canceling" ? "canceling" : "running",
    }),
  ]);
  if (changes(results[0]) !== 1) return null;
  const claimed = await rawRun(database, ref);
  return claimed ? await adapt(database, claimed, ref) : null;
}

export async function updateRunProgress(
  database: D1Database,
  ref: AiRunRef,
  leaseToken: string,
  phase: string,
  percent: number,
  heartbeatAt?: string,
): Promise<AiRunView | null> {
  const scope = await getAiRunExecutionScope(database, ref);
  const now = nowIso(heartbeatAt);
  const token = clip(leaseToken, 160);
  const nextPhase = clip(phase, 80) || "running";
  const nextPercent = Math.max(0, Math.min(99, Math.trunc(percent)));
  const renewedLeaseExpiresAt = new Date(Date.parse(now) + 120_000).toISOString();
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET progress_phase=?,progress_percent=?,heartbeat_at=?,lease_expires_at=?,updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='running' AND lease_token=? AND cancel_requested_at='' RETURNING id`).bind(ref.accountGroupId, nextPhase, nextPercent, now, renewedLeaseExpiresAt, now, ref.id, token)
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET progress_phase=?,progress_percent=?,heartbeat_at=?,lease_expires_at=?,updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='running' AND lease_token=? AND cancel_requested_at='' RETURNING id`).bind(ref.accountGroupId, nextPhase, nextPercent, now, renewedLeaseExpiresAt, now, ref.id, token);
  const results = await runAiTransaction(database, scope, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername: token,
      createdAt: now,
      eventType: "progress",
      fromStatus: "running",
      payload: { percent: nextPercent, phase: nextPhase },
      ref,
      toStatus: "running",
    }),
  ]);
  if (changes(results[0]) !== 1) return null;
  const row = await rawRun(database, ref);
  return row ? statusView(row, ref) : null;
}

export async function requestRunCancel(
  database: D1Database,
  actor: AiRunActor,
  ref: AiRunRef,
  requestedAt?: string,
): Promise<AiRunView> {
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  if (!await canWrite(database, actor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权取消该 AI 运行。");
  }
  const current = statusView(row, ref);
  const now = nowIso(requestedAt);
  const expiredWorker = current.status === "running" && hasExpiredLease(row, now);
  const immediate = current.status === "queued" || expiredWorker;
  const targetStatus: AiRunStatus = immediate ? "canceled" : "canceling";
  if (!canTransitionAiRun(current.status, targetStatus)) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "当前状态不能取消。");
  }
  const storedTarget = ref.store === "recruitment" && targetStatus === "canceled" ? "cancelled" : targetStatus;
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status=?,cancel_requested_at=?,progress_phase=?,
        progress_percent=CASE WHEN ?=1 THEN 100 ELSE progress_percent END,heartbeat_at=?,
        completed_at=CASE WHEN ?=1 THEN ? ELSE completed_at END,
        lease_token=CASE WHEN ?=1 THEN '' ELSE lease_token END,
        lease_expires_at=CASE WHEN ?=1 THEN '' ELSE lease_expires_at END,
        updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=? RETURNING id`)
      .bind(ref.accountGroupId, storedTarget, now, targetStatus, immediate ? 1 : 0, now, immediate ? 1 : 0, now, immediate ? 1 : 0, immediate ? 1 : 0, now, ref.id, String(row.status))
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status=?,cancel_requested_at=?,progress_phase=?,
        progress_percent=CASE WHEN ?=1 THEN 100 ELSE progress_percent END,heartbeat_at=?,
        completed_at=CASE WHEN ?=1 THEN ? ELSE completed_at END,
        lease_token=CASE WHEN ?=1 THEN '' ELSE lease_token END,
        lease_expires_at=CASE WHEN ?=1 THEN '' ELSE lease_expires_at END,
        updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=? RETURNING id`)
      .bind(ref.accountGroupId, storedTarget, now, storedTarget, immediate ? 1 : 0, now, immediate ? 1 : 0, now, immediate ? 1 : 0, immediate ? 1 : 0, now, ref.id, String(row.status));
  const results = await runAiTransaction(database, scope, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername: actor.username,
      createdAt: now,
      eventType: expiredWorker ? "canceled_after_lease_expired" : immediate ? "canceled_before_start" : "cancel_requested",
      fromStatus: current.status,
      ref,
      toStatus: targetStatus,
    }),
  ],{preserveStaleInput:true});
  if (changes(results[0]) !== 1) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行状态已变化。");
  const updated = await rawRun(database, ref);
  if (!updated) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  return await adapt(database, updated, ref);
}

export async function settleExpiredRunCancellation(
  database: D1Database,
  ref: AiRunRef,
  settledAt?: string,
  authorizedScope?: TenantScope,
): Promise<AiRunView | null> {
  const row = await rawRun(database, ref);
  if (!row) return null;
  const current = await adapt(database, row, ref);

  const now = nowIso(settledAt);
  if (current.status !== "canceling" || !hasExpiredLease(row, now)) return current;
  const scope = authorizedScope ?? await getAiRunExecutionScope(database, ref, row);
  const storedTarget = ref.store === "recruitment" ? "cancelled" : "canceled";
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status='canceled',progress_phase='canceled',progress_percent=100,
        heartbeat_at=?,completed_at=CASE WHEN completed_at='' THEN ? ELSE completed_at END,
        lease_token='',lease_expires_at='',updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='canceling' AND lease_token=? AND lease_expires_at=?`)
      .bind(ref.accountGroupId, now, now, now, ref.id, String(row.lease_token || ""), String(row.lease_expires_at || ""))
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status='cancelled',progress_phase='cancelled',progress_percent=100,
        heartbeat_at=?,completed_at=CASE WHEN completed_at='' THEN ? ELSE completed_at END,
        lease_token='',lease_expires_at='',updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='canceling' AND lease_token=? AND lease_expires_at=?`)
      .bind(ref.accountGroupId, now, now, now, ref.id, String(row.lease_token || ""), String(row.lease_expires_at || ""));
  await runAiTransaction(database, scope, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername: "ai-recovery",
      createdAt: now,
      eventType: "canceled_after_lease_expired",
      fromStatus: "canceling",
      ref,
      toStatus: storedTarget === "cancelled" ? "canceled" : storedTarget,
    }),
  ]);
  const settled = await rawRun(database, ref);
  return settled ? await adapt(database, settled, ref) : null;
}

export async function finishRun(database: D1Database, ref: AiRunRef, input: FinishAiRunInput): Promise<AiRunView> {
  const scope = input.authorizationActor ? await aiActorScope(database, input.authorizationActor) : await getAiRunExecutionScope(database, ref);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  if (isRemovedModuleAiSurface(row.surface)) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "该模块已移除。");
  const current = await adapt(database, row, ref);
  if (current.surface === 'feishu-meeting-actions' && input.status === 'succeeded') throw new AiRunRepositoryError('AI_RUN_INVALID', '纪要草稿必须通过领域校验并原子保存。');
  if (input.status === "canceled" && current.status === "canceled") {
    return await adapt(database, row, ref, await latestReceipt(database, ref));
  }
  if (current.surface === 'feishu-assistant' && input.status === 'succeeded') {
    const request = await assistantRequest(database, scope.accountGroupId, current.sourceId);
    if (!request) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '问答请求不可用。');
    parseAssistantAnswer(input.outputSnapshot, JSON.parse(request.source_refs) as AssistantSourceRef[]);
  }
  if(current.surface==='project-stakeholder-strategy'&&input.status==='succeeded')throw new AiRunRepositoryError('AI_RUN_INVALID','策略结果必须通过领域校验与原子落库。');
  if (!canTransitionAiRun(current.status, input.status)) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行完成状态与当前状态冲突。");
  }
  const completedAt = nowIso(input.completedAt);
  const storedStatus = ref.store === "recruitment" && input.status === "canceled" ? "cancelled" : input.status;
  const error = input.error;
  const output = json(input.outputSnapshot, 500_000);
  const token = clip(input.leaseToken, 160);
  const actorUsername = clip(input.actorUsername, 160) || token;
  if (!token && !input.authorizationActor) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行完成时缺少租约或授权上下文。");
  }
  if (input.authorizationActor && !await canWrite(database, input.authorizationActor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权完成该 AI 运行。");
  }
  const tokenClause = token ? " AND lease_token=?" : "";
  const projectId = ref.store === "generic" ? clip(row.project_id, 160) : "";
  const accessClause = projectId && input.authorizationActor
    ? ` AND EXISTS (SELECT 1 FROM project_hubs p WHERE p.account_group_id=forge_ai_runs.account_group_id AND p.id=forge_ai_runs.project_id AND p.deleted_at='' AND (
        ?=1 OR EXISTS (SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id
          AND lower(m.username)=lower(?) AND m.status='active')))`
    : "";
  const accessBindings = projectId && input.authorizationActor
    ? [hasOwnerPermissions(input.authorizationActor?.role) ? 1 : 0, input.authorizationActor?.username || ""]
    : [];
  const startedAt = Date.parse(String(row.started_at || row.queued_at || ""));
  const durationMs = Number.isFinite(startedAt) ? Math.max(0, Date.parse(completedAt) - startedAt) : 0;
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status=?,output_snapshot=?,error_code=?,error_message=?,
        error_detail=?,progress_phase=?,progress_percent=100,heartbeat_at=?,completed_at=?,duration_ms=?,
        lease_token='',lease_expires_at='',updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=?${tokenClause}${accessClause} RETURNING id`)
      .bind(ref.accountGroupId,
        storedStatus,
        output,
        clip(error?.code, 80),
        clip(error?.reason, 4_000),
        error ? json(error, 20_000) : "",
        input.status,
        completedAt,
        completedAt,
        durationMs,
        completedAt,
        ref.id,
        String(row.status),
        ...(token ? [token] : []),
        ...accessBindings,
      )
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status=?,output_snapshot=?,error_code=?,
        correlation_id=?,error_message=?,progress_phase=?,progress_percent=100,heartbeat_at=?,completed_at=?,
        lease_token='',lease_expires_at='',updated_at=? WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=?${tokenClause} RETURNING id`)
      .bind(ref.accountGroupId,
        storedStatus,
        output,
        clip(error?.code, 80),
        clip(error?.correlationId, 160),
        clip(error?.reason, 4_000),
        storedStatus,
        completedAt,
        completedAt,
        completedAt,
        ref.id,
        String(row.status),
        ...(token ? [token] : []),
      );
  const results = await runAiTransaction(database, scope, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername,
      createdAt: completedAt,
      eventType: `finished_${input.status}`,
      fromStatus: current.status,
      payload: { errorCode: error?.code || "" },
      ref,
      toStatus: input.status,
    }),
  ]);
  if (changes(results[0]) !== 1) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行状态或租约已变化。");
  const updated = await rawRun(database, ref);
  if (!updated) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  return await adapt(database, updated, ref);
}
