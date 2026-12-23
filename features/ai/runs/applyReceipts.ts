import { tenantTransactionCheck } from "../../../db/tenantTransactions";
import { toAiApplyReceipt, type AiRunRow } from "../runAdapters";
import type { AiApplyReceipt, AiApplyReceiptRef, AiRunRef } from "../runTypes";
import type { AiRunActor, CreateApplyReceiptInput, CompleteApplyReceiptInput } from "./types";
import { AiRunRepositoryError, nowIso, clip, json, changes, assertRef, rawRun } from "./shared";
import { aiActorScope, scopedRef, parseExecutionScope, canWrite, runAiTransaction } from "./access";
import { adapt } from "./chunks";
import { eventInsertAfterChange } from "./events";

export async function latestReceipt(database: D1Database, ref: AiRunRef) {
  return database.prepare(`SELECT * FROM forge_ai_apply_receipts
    WHERE account_group_id=? AND run_store=? AND run_id=? ORDER BY created_at DESC,id DESC LIMIT 1`)
    .bind(ref.accountGroupId, ref.store, ref.id).first<AiRunRow>();
}

export async function recordApplyReceipt(
  database: D1Database,
  actor: AiRunActor,
  ref: AiRunRef,
  input: CreateApplyReceiptInput,
  createdAt?: string,
): Promise<AiApplyReceipt> {
  const key = clip(input.idempotencyKey, 240);
  if (!key) throw new AiRunRepositoryError("AI_RUN_INVALID", "应用回执幂等键不能为空。");
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  const existing = await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND idempotency_key=?")
    .bind(scope.accountGroupId, key).first<AiRunRow>();
  if (!await canWrite(database, actor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权应用该 AI 运行结果。");
  }
  if(row.surface==='feishu-meeting-actions')throw new AiRunRepositoryError('AI_RUN_INVALID','请在项目纪要中重新提取或确认行动项。');
  if(row.surface==='feishu-assistant')throw new AiRunRepositoryError('AI_RUN_INVALID','请重新发送问 FORGE 发起新的查询。');
  if(['project-deliverable-lens','project-stakeholder-strategy'].includes(String(row.surface)))throw new AiRunRepositoryError('AI_RUN_INVALID',row.surface==='project-stakeholder-strategy'?'请在干系人策略中处理这次运行。':'请在交付物核对中人工确认。');
  if (existing) {
    if (String(existing.run_store) !== ref.store || String(existing.run_id) !== ref.id) {
      throw new AiRunRepositoryError("AI_RUN_CONFLICT", "应用回执幂等键已用于其他运行。");
    }
    const receipt = toAiApplyReceipt(existing);
    if (!receipt) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "应用回执无法读取。");
    return receipt;
  }
  const view = await adapt(database, row, ref);
  const correctionOfReceiptId = clip(input.correctionOfReceiptId, 512);
  if (correctionOfReceiptId) {
    if (view.status !== "applied") {
      throw new AiRunRepositoryError("AI_RUN_CONFLICT", "只有已应用的 AI 结果可以创建前向更正。");
    }
    const original = await database.prepare(`SELECT * FROM forge_ai_apply_receipts
      WHERE account_group_id=? AND id=? AND run_store=? AND run_id=? AND status='applied'`).bind(
      scope.accountGroupId,
      correctionOfReceiptId,
      ref.store,
      ref.id,
    ).first<AiRunRow>();
    if (!original
      || String(original.target_type) !== clip(input.targetType, 120)
      || String(original.target_id) !== clip(input.targetId, 512)) {
      throw new AiRunRepositoryError("AI_RUN_CONFLICT", "前向更正必须关联同一运行和业务目标的已应用回执。");
    }
  } else if (view.status !== "reviewed") {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 结果必须复核后才能应用。");
  }
  const now = nowIso(createdAt);
  const receiptId = crypto.randomUUID();
  try {
    const insert = database.prepare(`INSERT INTO forge_ai_apply_receipts(
      account_group_id,execution_scope,id,idempotency_key,run_store,run_id,surface,status,reviewer_username,target_type,target_id,
      target_version_before,target_version_after,before_snapshot,planned_snapshot,after_snapshot,audit_id,
      correction_of_receipt_id,error_code,created_at,updated_at
    ) VALUES(?,?,?,?,?,?,?,'pending',?,?,?,?,0,?,?,'{}','',?,'',?,?)`).bind(
      scope.accountGroupId,
      JSON.stringify(scope),
      receiptId,
      key,
      ref.store,
      ref.id,
      view.surface,
      scope.actorUsername,
      clip(input.targetType, 120),
      clip(input.targetId, 512),
      Math.max(0, Math.trunc(input.targetVersionBefore)),
      json(input.beforeSnapshot),
      json(input.plannedSnapshot),
      correctionOfReceiptId,
      now,
      now,
    );
    const table = ref.store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
    const checks = [tenantTransactionCheck(database,
      `EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND id=? AND status=?)`,
      scope.accountGroupId, ref.id, correctionOfReceiptId ? "applied" : "reviewed")];
    if (correctionOfReceiptId) checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_ai_apply_receipts
      WHERE account_group_id=? AND id=? AND run_store=? AND run_id=? AND status='applied' AND target_type=? AND target_id=?)`,
    scope.accountGroupId, correctionOfReceiptId, ref.store, ref.id, clip(input.targetType, 120), clip(input.targetId, 512)));
    await runAiTransaction(database, scope, ref, [insert], { requiredChanges: [0], checks });
  } catch (error) {
    await aiActorScope(database, actor);
    const replay = await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND idempotency_key=?")
      .bind(scope.accountGroupId, key).first<AiRunRow>();
    const current = await rawRun(database, ref);
    if (!current || !await canWrite(database, actor, ref, current)) throw error;
    const receipt = toAiApplyReceipt(replay);
    if (receipt && replay?.run_store === ref.store && replay.run_id === ref.id) return receipt;
    throw error;
  }
  const receipt = await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND id=?")
    .bind(scope.accountGroupId, receiptId).first<AiRunRow>();
  const normalized = toAiApplyReceipt(receipt);
  if (!normalized) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "应用回执创建后无法读取。");
  return normalized;
}

export async function listPendingApplyReceipts(database: D1Database, limit = 25): Promise<AiApplyReceipt[]> {
  const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  const rows = await database.prepare(`SELECT * FROM forge_ai_apply_receipts
    WHERE account_group_id IS NOT NULL AND execution_scope<>'' AND status='pending'
    ORDER BY created_at,id LIMIT ?`).bind(boundedLimit).all<AiRunRow>();
  return (rows.results ?? []).map(toAiApplyReceipt).filter((receipt): receipt is AiApplyReceipt => Boolean(receipt));
}

export async function getAiApplyReceiptContext(database: D1Database, reference: AiApplyReceiptRef) {
  if (!reference.accountGroupId || !reference.id) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 回填缺少企业上下文。");
  }
  const row = await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND id=?")
    .bind(reference.accountGroupId, reference.id).first<AiRunRow>();
  const receipt = toAiApplyReceipt(row);
  if (!row || !receipt) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 回填记录不存在。");
  const scope = parseExecutionScope(row, String(row.reviewer_username));
  const actor = { accountGroup: scope, username: scope.actorUsername, role: scope.effectiveRole, userId: scope.actorUserId };
  await aiActorScope(database, actor);
  const ref: AiRunRef = { accountGroupId: scope.accountGroupId, id: String(row.run_id), store: String(row.run_store) as AiRunRef["store"] };
  const run = await rawRun(database, ref);
  if (!run || !await canWrite(database, actor, ref, run, receipt.id)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 回填的数据访问权限已变化。");
  }
  return { row, scope, receipt, run: await adapt(database, run, ref) };
}

export async function getAuthorizedApplyReceipt(database: D1Database, reference: AiApplyReceiptRef) {
  return (await getAiApplyReceiptContext(database, reference)).receipt;
}

export async function completeApplyReceipt(
  database: D1Database,
  receiptRef: AiApplyReceiptRef,
  result: CompleteApplyReceiptInput,
  completedAt?: string,
): Promise<AiApplyReceipt | null> {
  const receiptId = receiptRef.id;
  const { row, scope, receipt: existing } = await getAiApplyReceiptContext(database, receiptRef);
  if (existing.status === "applied") return existing;
  if (existing.status !== "pending") throw new AiRunRepositoryError("AI_RUN_CONFLICT", "应用回执已结束。");
  const ref: AiRunRef = { accountGroupId: scope.accountGroupId, id: String(row.run_id), store: String(row.run_store) as AiRunRef["store"] };
  assertRef(ref);
  const runRow = await rawRun(database, ref);
  if (!runRow) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "应用回执对应的 AI 运行不存在。");
  const run = await adapt(database, runRow, ref);
  if (!["reviewed", "applied"].includes(run.status)) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行不在可应用状态。");
  }
  const now = nowIso(completedAt);
  const updateReceipt = (requirePreviousChange: boolean) => database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_apply_receipts SET
      status='applied',target_version_after=?,after_snapshot=?,audit_id=?,error_code='',updated_at=?
    WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='pending'${requirePreviousChange ? " AND changes()=1" : ""} RETURNING id`).bind(scope.accountGroupId,
    Math.max(0, Math.trunc(result.targetVersionAfter)),
    json(result.afterSnapshot),
    clip(result.auditId, 512),
    now,
    receiptId,
  );
  if (run.status === "applied") {
    const results = await runAiTransaction(database, scope, ref, [
      updateReceipt(false),
      eventInsertAfterChange(database, {
        actorUsername: existing.reviewerUsername,
        createdAt: now,
        eventType: existing.correctionOfReceiptId ? "correction_completed" : "apply_receipt_recovered",
        fromStatus: "applied",
        payload: existing.correctionOfReceiptId
          ? { auditId: clip(result.auditId, 512), correctionOfReceiptId: existing.correctionOfReceiptId, receiptId }
          : { receiptId },
        ref,
        toStatus: "applied",
      }),
    ], {}, receiptId);
    if (changes(results[0]) !== 1) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "应用回执状态已变化。");
  } else {
    const updateRun = ref.store === "generic"
      ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status='applied',progress_phase='applied',updated_at=?
          WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='reviewed' AND EXISTS (
            SELECT 1 FROM forge_ai_apply_receipts WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='pending'
          ) RETURNING id`).bind(ref.accountGroupId, now, ref.id, receiptId)
      : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status='applied',progress_phase='applied',updated_at=?
          WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='reviewed' AND EXISTS (
            SELECT 1 FROM forge_ai_apply_receipts WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='pending'
          ) RETURNING id`).bind(ref.accountGroupId, now, ref.id, receiptId);
    const results = await runAiTransaction(database, scope, ref, [
      updateRun,
      updateReceipt(true),
      eventInsertAfterChange(database, {
        actorUsername: existing.reviewerUsername,
        createdAt: now,
        eventType: "apply_completed",
        fromStatus: "reviewed",
        payload: { auditId: clip(result.auditId, 512), receiptId },
        ref,
        toStatus: "applied",
      }),
    ], { requiredChanges: [0, 1] }, receiptId);
    if (changes(results[0]) !== 1 || changes(results[1]) !== 1) {
      throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行或应用回执状态已变化。");
    }
  }
  return toAiApplyReceipt(await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND id=?")
    .bind(scope.accountGroupId, receiptId).first<AiRunRow>());
}

export async function failApplyReceipt(
  database: D1Database,
  receiptRef: AiApplyReceiptRef,
  errorCode: string,
  failedAt?: string,
): Promise<AiApplyReceipt | null> {
  const receiptId = receiptRef.id;
  const { row, scope, receipt: existing } = await getAiApplyReceiptContext(database, receiptRef);
  if (existing.status !== "pending") return existing;
  const ref: AiRunRef = { accountGroupId: scope.accountGroupId, id: String(row.run_id), store: String(row.run_store) as AiRunRef["store"] };
  assertRef(ref);
  const now = nowIso(failedAt);
  const results = await runAiTransaction(database, scope, ref, [
    database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_apply_receipts SET status='failed',error_code=?,updated_at=?
      WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status='pending' RETURNING id`).bind(scope.accountGroupId, clip(errorCode, 120) || "AI_APPLY_FAILED", now, receiptId),
    eventInsertAfterChange(database, {
      actorUsername: existing.reviewerUsername,
      createdAt: now,
      eventType: "apply_failed",
      payload: { errorCode: clip(errorCode, 120), receiptId },
      ref,
    }),
  ]);
  if (changes(results[0]) !== 1) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "应用回执状态已变化。");
  return toAiApplyReceipt(await database.prepare("SELECT * FROM forge_ai_apply_receipts WHERE account_group_id=? AND id=?")
    .bind(scope.accountGroupId, receiptId).first<AiRunRow>());
}
