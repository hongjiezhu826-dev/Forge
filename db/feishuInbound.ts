import type { TenantScope } from "./accountGroupTypes";
import type { FeishuActorContext, FeishuWorkInput } from "../lib/feishu/contracts";
import { tenantMutationGuard } from "./tenantScope";

export type FeishuWorkStatus = "pending" | "processing" | "awaiting_confirmation" | "completed" | "failed" | "blocked" | "needs_review";
export type FeishuWorkSettlement =
  | Readonly<{ kind: "completed"; resultRef: string }>
  | Readonly<{ kind: "retry"; errorCode: string; availableAt?: string }>
  | Readonly<{ kind: "blocked" | "needs_review"; errorCode: string }>
  | Readonly<{ kind: "awaiting_confirmation"; resultRef: string }>;

type StoredWork = {
  account_group_id: string; id: string; app_id: string; tenant_key: string;
  kind: FeishuWorkInput["kind"]; dedupe_key: string; actor_user_id: string;
  binding_id: string; binding_updated_at: string; open_id: string; actor_scope_json: string;
  resource_id: string; payload_json: string; ai_run_ref: string; result_ref: string;
  status: FeishuWorkStatus; lease_token: string; lease_until: string; attempts: number;
  available_at: string; error_code: string; created_at: string; updated_at: string;
};

export type FeishuWorkRow = Readonly<{
  accountGroupId: string; id: string; appId: string; tenantKey: string;
  kind: FeishuWorkInput["kind"]; dedupeKey: string; actorUserId: string;
  bindingId: string; bindingUpdatedAt: string; openId: string; actorScope: TenantScope;
  resourceId: string; payload: Record<string, unknown>; aiRunRef: string; resultRef: string;
  status: FeishuWorkStatus; leaseToken: string; leaseUntil: string; attempts: number;
  availableAt: string; errorCode: string; createdAt: string; updatedAt: string;
}>;

export type FeishuClaim = FeishuWorkRow & Readonly<{ leaseToken: string }>;

const LEASE_MS = 2 * 60_000;
const MAX_ATTEMPTS = 6;
const MAX_PAYLOAD_BYTES = 32_768;

function rowFromStored(row: StoredWork): FeishuWorkRow {
  return {
    accountGroupId: row.account_group_id, id: row.id, appId: row.app_id, tenantKey: row.tenant_key,
    kind: row.kind, dedupeKey: row.dedupe_key, actorUserId: row.actor_user_id,
    bindingId: row.binding_id, bindingUpdatedAt: row.binding_updated_at, openId: row.open_id,
    actorScope: JSON.parse(row.actor_scope_json) as TenantScope,
    resourceId: row.resource_id, payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    aiRunRef: row.ai_run_ref, resultRef: row.result_ref, status: row.status,
    leaseToken: row.lease_token, leaseUntil: row.lease_until, attempts: row.attempts,
    availableAt: row.available_at, errorCode: row.error_code,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}

function assertInput(actor: FeishuActorContext, input: FeishuWorkInput): string {
  if (!validText(actor.scope.accountGroupId, 200) || !validText(actor.scope.actorUserId, 200)
    || !validText(actor.bindingId, 200) || !validText(actor.bindingUpdatedAt, 100)
    || !validText(actor.appId, 200) || !validText(actor.tenantKey, 200) || !validText(actor.openId, 200)
    || !["assistant-query", "meeting-extract", "recruitment-decision", "task-reconcile"].includes(input.kind)
    || !validText(input.dedupeKey, 500) || !validText(input.resourceId, 500)
    || !input.payload || Array.isArray(input.payload) || typeof input.payload !== "object") {
    throw new Error("FEISHU_WORK_INVALID_INPUT");
  }
  const payload = JSON.stringify(input.payload);
  if (!payload || new TextEncoder().encode(payload).length > MAX_PAYLOAD_BYTES) throw new Error("FEISHU_WORK_INVALID_INPUT");
  return payload;
}

function actorGuard(actor: FeishuActorContext) {
  const tenant = tenantMutationGuard(actor.scope);
  return {
    sql: `(${tenant.sql}) AND EXISTS (
      SELECT 1 FROM feishu_bindings b WHERE b.account_group_id=? AND b.user_id=?
        AND b.id=? AND b.updated_at=? AND b.app_id=? AND b.tenant_key=? AND b.open_id=? AND b.enabled=1
        AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)
    )`,
    bindings: [...tenant.bindings, actor.scope.accountGroupId, actor.scope.actorUserId,
      actor.bindingId, actor.bindingUpdatedAt, actor.appId, actor.tenantKey, actor.openId],
  };
}

/** The INSERT is the acceptance receipt. A conflict reads the original row without changing its payload. */
export async function acceptFeishuWork(
  db: D1Database, actor: FeishuActorContext, input: FeishuWorkInput, now = new Date(),
  limits?: Readonly<{ since: string; maxWindow: number; maxPending: number }>,
): Promise<{ workId: string; duplicate: boolean }> {
  const payload = assertInput(actor, input);
  const guard = actorGuard(actor);
  const createdAt = now.toISOString();
  const id = crypto.randomUUID();
  if (limits && (!Number.isFinite(Date.parse(limits.since)) || !Number.isSafeInteger(limits.maxWindow) || limits.maxWindow < 1
    || !Number.isSafeInteger(limits.maxPending) || limits.maxPending < 1)) throw new Error('FEISHU_WORK_INVALID_LIMIT');
  const rateGuard = limits ? `AND (SELECT COUNT(*) FROM feishu_inbound_work WHERE account_group_id=? AND actor_user_id=? AND kind=? AND created_at>=?)<?
    AND (SELECT COUNT(*) FROM feishu_inbound_work WHERE account_group_id=? AND actor_user_id=? AND kind=? AND status IN ('pending','processing','awaiting_confirmation'))<?` : '';
  const rateBindings = limits ? [actor.scope.accountGroupId, actor.scope.actorUserId, input.kind, limits.since, limits.maxWindow,
    actor.scope.accountGroupId, actor.scope.actorUserId, input.kind, limits.maxPending] : [];
  const inserted = await db.prepare(`INSERT INTO feishu_inbound_work
    (account_group_id,id,app_id,tenant_key,kind,dedupe_key,actor_user_id,binding_id,binding_updated_at,open_id,
     actor_scope_json,resource_id,payload_json,available_at,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard.sql} ${rateGuard}
    ON CONFLICT(account_group_id,app_id,tenant_key,kind,dedupe_key) DO NOTHING RETURNING id`)
    .bind(actor.scope.accountGroupId, id, actor.appId, actor.tenantKey, input.kind, input.dedupeKey,
      actor.scope.actorUserId, actor.bindingId, actor.bindingUpdatedAt, actor.openId,
      JSON.stringify(actor.scope), input.resourceId, payload, createdAt, createdAt, createdAt,
      ...guard.bindings, ...rateBindings)
    .first<{ id: string }>();
  if (inserted) return { workId: inserted.id, duplicate: false };
  const existing = await db.prepare(`SELECT id,actor_user_id,resource_id FROM feishu_inbound_work
    WHERE account_group_id=? AND app_id=? AND tenant_key=? AND kind=? AND dedupe_key=? AND ${guard.sql}`)
    .bind(actor.scope.accountGroupId, actor.appId, actor.tenantKey, input.kind, input.dedupeKey, ...guard.bindings)
    .first<{ id: string; actor_user_id: string; resource_id: string }>();
  if (!existing || existing.actor_user_id !== actor.scope.actorUserId || existing.resource_id !== input.resourceId) {
    if (!existing && limits && await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw new Error('FEISHU_WORK_LIMIT_REACHED');
    throw new Error("FEISHU_WORK_IDENTITY_STALE");
  }
  return { workId: existing.id, duplicate: true };
}

export async function getFeishuWork(db: D1Database, accountGroupId: string, workId: string): Promise<FeishuWorkRow | null> {
  const row = await db.prepare("SELECT * FROM feishu_inbound_work WHERE account_group_id=? AND id=?")
    .bind(accountGroupId, workId).first<StoredWork>();
  return row ? rowFromStored(row) : null;
}

export async function listDueFeishuWork(
  db: D1Database, now = new Date(), limit = 25, kinds?: FeishuWorkInput["kind"][],
  scope?: Readonly<{ accountGroupId: string; appId: string; tenantKey: string }>,
): Promise<FeishuWorkRow[]> {
  if (kinds && kinds.length === 0) return [];
  const at = now.toISOString();
  const kindFilter = kinds ? `AND w.kind IN (${kinds.map(() => "?").join(",")})` : "";
  const scopeFilter = scope ? "AND w.account_group_id=? AND w.app_id=? AND w.tenant_key=?" : "";
  const scopeBindings = scope ? [scope.accountGroupId, scope.appId, scope.tenantKey] : [];
  // A process that died on its last automatic attempt needs a visible review state.
  const exhaustedScopeFilter = scope ? "AND account_group_id=? AND app_id=? AND tenant_key=?" : "";
  await db.prepare(`UPDATE feishu_inbound_work SET status='needs_review',error_code='LEASE_EXPIRED_MAX_ATTEMPTS',
      lease_token='',lease_until='',updated_at=? WHERE status='processing' AND attempts>=?
      AND lease_until<=? ${exhaustedScopeFilter}
      AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=feishu_inbound_work.account_group_id AND g.status='active')
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=feishu_inbound_work.account_group_id)`)
    .bind(at, MAX_ATTEMPTS, at, ...scopeBindings).run();
  const rows = await db.prepare(`SELECT w.* FROM feishu_inbound_work w
    JOIN account_groups g ON g.id=w.account_group_id AND g.status='active'
    WHERE ((w.status='pending' AND w.available_at<=?) OR (w.status='processing' AND w.lease_until<=?))
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=w.account_group_id)
      ${kindFilter}
      ${scopeFilter}
    ORDER BY w.available_at,w.created_at,w.id LIMIT ?`)
    .bind(at, at, ...(kinds ?? []), ...scopeBindings, Math.max(1, Math.min(100, Math.trunc(limit)))).all<StoredWork>();
  return rows.results.map(rowFromStored);
}

/** Atomic CAS allows one worker to own a due row; an expired owner cannot settle it. */
export async function claimFeishuWork(db: D1Database, workId: string, now = new Date()): Promise<FeishuClaim | null> {
  const at = now.toISOString();
  const token = crypto.randomUUID();
  const until = new Date(now.getTime() + LEASE_MS).toISOString();
  const row = await db.prepare(`UPDATE feishu_inbound_work SET status='processing',lease_token=?,lease_until=?,
      attempts=attempts+1,updated_at=? WHERE id=? AND attempts<? AND
      ((status='pending' AND available_at<=?) OR (status='processing' AND lease_until<=?))
      AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=feishu_inbound_work.account_group_id AND g.status='active')
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=feishu_inbound_work.account_group_id)
    RETURNING *`).bind(token, until, at, workId, MAX_ATTEMPTS, at, at).first<StoredWork>();
  return row ? { ...rowFromStored(row), leaseToken: token } : null;
}

/** Persist durable references before calling another service or ending a short orchestration step. */
export async function updateFeishuWorkRefs(
  db: D1Database, workId: string, leaseToken: string,
  refs: Readonly<{ aiRunRef?: string; resultRef?: string }>, now = new Date(),
): Promise<boolean> {
  if (!leaseToken || (refs.aiRunRef === undefined && refs.resultRef === undefined)) return false;
  if ((refs.aiRunRef !== undefined && !validText(refs.aiRunRef, 500))
    || (refs.resultRef !== undefined && !validText(refs.resultRef, 500))) throw new Error("FEISHU_WORK_INVALID_REF");
  const at = now.toISOString();
  const result = await db.prepare(`UPDATE feishu_inbound_work SET ai_run_ref=coalesce(?,ai_run_ref),
    result_ref=coalesce(?,result_ref),updated_at=? WHERE id=? AND status='processing' AND lease_token=? AND lease_until>?
    AND (? IS NULL OR ai_run_ref='' OR ai_run_ref=?) AND (? IS NULL OR result_ref='' OR result_ref=?) RETURNING id`)
    .bind(refs.aiRunRef ?? null, refs.resultRef ?? null, at, workId, leaseToken, at,
      refs.aiRunRef ?? null, refs.aiRunRef ?? null, refs.resultRef ?? null, refs.resultRef ?? null).first<{ id: string }>();
  return result !== null;
}

export async function settleFeishuWork(
  db: D1Database, workId: string, leaseToken: string, result: FeishuWorkSettlement, now = new Date(),
): Promise<boolean> {
  if (!leaseToken) return false;
  const at = now.toISOString();
  let status: FeishuWorkStatus;
  let availableAt = at;
  let errorCode = "";
  let resultRef: string | null = null;
  if (result.kind === "completed" || result.kind === "awaiting_confirmation") {
    if (!validText(result.resultRef, 500)) throw new Error("FEISHU_WORK_INVALID_REF");
    status = result.kind;
    resultRef = result.resultRef;
  } else {
    if (!validText(result.errorCode, 120)) throw new Error("FEISHU_WORK_INVALID_ERROR");
    errorCode = result.errorCode;
    if (result.kind === "retry") {
      const row = await db.prepare("SELECT attempts FROM feishu_inbound_work WHERE id=? AND status='processing' AND lease_token=? AND lease_until>?")
        .bind(workId, leaseToken, at).first<{ attempts: number }>();
      if (!row) return false;
      status = row.attempts >= MAX_ATTEMPTS ? "failed" : "pending";
      const delay = Math.min(2 * 60 * 60_000, 2 * 60_000 * 2 ** Math.max(0, row.attempts - 1));
      availableAt = result.availableAt ?? new Date(now.getTime() + delay).toISOString();
      if (!Number.isFinite(Date.parse(availableAt)) || availableAt <= at) throw new Error("FEISHU_WORK_INVALID_RETRY_TIME");
    } else status = result.kind;
  }
  const changed = await db.prepare(`UPDATE feishu_inbound_work SET status=?,result_ref=coalesce(?,result_ref),
    available_at=?,error_code=?,lease_token='',lease_until='',updated_at=?
    WHERE id=? AND status='processing' AND lease_token=? AND lease_until>?
      AND (? IS NULL OR result_ref='' OR result_ref=?) RETURNING id`)
    .bind(status, resultRef, availableAt, errorCode, at, workId, leaseToken, at, resultRef, resultRef).first<{ id: string }>();
  return changed !== null;
}
