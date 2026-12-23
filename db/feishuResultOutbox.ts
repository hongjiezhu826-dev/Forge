import type { FeishuActorContext, FeishuResultInput, FeishuWorkInput } from "../lib/feishu/contracts";
import {
  FeishuError, patchFeishuCard, sendFeishuCard, sendFeishuChatCard,
  type FeishuCardContent, type FeishuConfig,
} from "../lib/server/feishuClient";
import { revalidateFeishuActorScope } from "./feishuActorScope";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";

type WorkKind = FeishuWorkInput["kind"];
type Target = FeishuResultInput["target"];
export type FeishuResultHandler = (
  actor: FeishuActorContext, resourceId: string, target: Target, purpose: FeishuResultInput["purpose"],
  workId?: string,
) => Promise<FeishuCardContent | null>;
export type FeishuResultDelivery = { target: Target; card: FeishuCardContent; uuid: string };
export type FeishuResultDispatchOptions = {
  handlers?: Partial<Record<WorkKind, FeishuResultHandler>>;
  send?: (delivery: FeishuResultDelivery, config: FeishuConfig) => Promise<{ messageId: string }>;
  patch?: (messageId: string, card: FeishuCardContent, config: FeishuConfig) => Promise<void>;
  limit?: number;
};

type WorkRow = { id: string; resource_id: string; actor_user_id: string; binding_id: string; binding_updated_at: string; app_id: string; tenant_key: string; open_id: string };
type OutboxRow = {
  account_group_id: string; id: string; work_id: string; resource_id: string; actor_user_id: string;
  binding_id: string; binding_updated_at: string; app_id: string; tenant_key: string;
  target_kind: "p2p" | "project-group"; target_open_id: string; target_chat_id: string; target_project_id: string;
  purpose: FeishuResultInput["purpose"]; stable_uuid: string; message_id: string; status: string;
  attempts: number; first_attempt_at: string; uncertain_at: string; lease_token: string; lease_until: string; error_code: string;
  actor_scope_json: string; kind: WorkKind; inbound_open_id: string;
};

const LEASE_MS = 60_000;
// The official Lark CLI documents a one-hour message idempotency period. Use a
// shorter operational ceiling so clock skew and scheduler delay cannot cross it.
const SEND_DEDUPE_SAFE_MS = 50 * 60_000;
const BACKOFF_MS = [2, 5, 15, 30, 60, 120].map((minutes) => minutes * 60_000);
const MAX_ATTEMPTS = 6;

function outboxTarget(row: OutboxRow): Target {
  return row.target_kind === "p2p"
    ? { kind: "p2p", openId: row.target_open_id }
    : { kind: "project-group", chatId: row.target_chat_id, projectId: row.target_project_id };
}

function workActor(row: OutboxRow): FeishuActorContext | null {
  try {
    const scope = JSON.parse(row.actor_scope_json) as FeishuActorContext["scope"];
    if (scope.accountGroupId !== row.account_group_id || scope.actorUserId !== row.actor_user_id) return null;
    return { scope, bindingId: row.binding_id, bindingUpdatedAt: row.binding_updated_at,
      appId: row.app_id, tenantKey: row.tenant_key,
      openId: row.inbound_open_id };
  } catch { return null; }
}

async function defaultSend(delivery: FeishuResultDelivery, config: FeishuConfig): Promise<{ messageId: string }> {
  if (delivery.target.kind === "p2p") {
    return sendFeishuCard({ ...delivery.card, openId: delivery.target.openId, uuid: delivery.uuid }, config);
  }
  return sendFeishuChatCard({ ...delivery.card, uuid: delivery.uuid }, delivery.target.chatId, config);
}

/** One immutable delivery identity per enterprise, work request and purpose. */
export async function queueFeishuResult(
  db: D1Database, actor: FeishuActorContext, input: FeishuResultInput, clock = new Date(),
): Promise<{ deliveryId: string }> {
  if (!input.workId || !input.resourceId || !["ack", "result", "error"].includes(input.purpose)) throw new Error("INVALID_RESULT_INPUT");
  if (input.target.kind === "p2p" && input.target.openId !== actor.openId) throw new Error("RESULT_TARGET_MISMATCH");
  if (input.target.kind === "project-group" && (!input.target.chatId || !input.target.projectId)) throw new Error("INVALID_RESULT_TARGET");
  const config: FeishuConfig = { appId: actor.appId, appSecret: "", tenantKey: actor.tenantKey, origin: "", groupId: actor.scope.accountGroupId };
  if (!await revalidateFeishuActorScope(db, config, actor)) throw new Error("FEISHU_ACTOR_REVOKED");
  const work = await db.prepare(`SELECT id,resource_id,actor_user_id,binding_id,binding_updated_at,app_id,tenant_key,open_id
    FROM feishu_inbound_work WHERE account_group_id=? AND id=?`)
    .bind(actor.scope.accountGroupId, input.workId).first<WorkRow>();
  if (!work || work.actor_user_id !== actor.scope.actorUserId || work.binding_id !== actor.bindingId
    || work.binding_updated_at !== actor.bindingUpdatedAt || work.app_id !== actor.appId
    || work.tenant_key !== actor.tenantKey || work.open_id !== actor.openId) throw new Error("RESULT_WORK_MISMATCH");
  const now = clock.toISOString(), deliveryId = crypto.randomUUID(), uuid = crypto.randomUUID();
  await runTenantTransaction(db, actor.scope, [db.prepare(`INSERT INTO feishu_result_outbox
    (account_group_id,id,work_id,resource_id,actor_user_id,binding_id,binding_updated_at,app_id,tenant_key,
     target_kind,target_open_id,target_chat_id,target_project_id,purpose,card_json,stable_uuid,available_at,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(account_group_id,work_id,purpose) DO NOTHING`)
    .bind(actor.scope.accountGroupId, deliveryId, input.workId, input.resourceId, actor.scope.actorUserId,
      actor.bindingId, actor.bindingUpdatedAt, actor.appId, actor.tenantKey, input.target.kind,
      input.target.kind === "p2p" ? input.target.openId : "",
      input.target.kind === "project-group" ? input.target.chatId : "",
      input.target.kind === "project-group" ? input.target.projectId : "",
      input.purpose, JSON.stringify(input.card), uuid, now, now, now)], {
    checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM feishu_bindings b
      WHERE b.account_group_id=? AND b.id=? AND b.user_id=? AND b.updated_at=?
        AND b.open_id=? AND b.app_id=? AND b.tenant_key=? AND b.enabled=1)
      AND EXISTS(SELECT 1 FROM feishu_inbound_work w
      WHERE w.account_group_id=? AND w.id=? AND w.actor_user_id=? AND w.binding_id=?
        AND w.binding_updated_at=? AND w.app_id=? AND w.tenant_key=? AND w.open_id=?)
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=?)`,
      actor.scope.accountGroupId, actor.bindingId, actor.scope.actorUserId, actor.bindingUpdatedAt,
      actor.openId, actor.appId, actor.tenantKey,
      actor.scope.accountGroupId, input.workId, actor.scope.actorUserId, actor.bindingId,
      actor.bindingUpdatedAt, actor.appId, actor.tenantKey, actor.openId, actor.scope.accountGroupId)],
  });
  const saved = await db.prepare(`SELECT id,resource_id,target_kind,target_open_id,target_chat_id,target_project_id
    FROM feishu_result_outbox WHERE account_group_id=? AND work_id=? AND purpose=?`)
    .bind(actor.scope.accountGroupId, input.workId, input.purpose)
    .first<Pick<OutboxRow, "id" | "resource_id" | "target_kind" | "target_open_id" | "target_chat_id" | "target_project_id">>();
  if (!saved || saved.resource_id !== input.resourceId || JSON.stringify(outboxTarget(saved as OutboxRow)) !== JSON.stringify(input.target)) {
    throw new Error("RESULT_DUPLICATE_CONFLICT");
  }
  return { deliveryId: saved.id };
}

function errorCode(error: unknown): string {
  return error instanceof FeishuError ? error.code : "TRANSIENT_FAILURE";
}

function uncertainSend(error: unknown): boolean {
  if (!(error instanceof FeishuError)) return true;
  if (error.code === "HTTP_429" || error.code === "API_99991400") return false;
  return error.code === "NETWORK" || error.code === "DELIVERY_UNKNOWN" || error.code === "HTTP_200"
    || error.code.startsWith("HTTP_5") || error.retryable;
}

function retryDelay(error: unknown, attempt: number): number {
  const standard = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
  const retryAfter = error instanceof FeishuError ? error.retryAfterMs : undefined;
  return Math.max(standard * (0.9 + Math.random() * 0.2), retryAfter ?? 0);
}

/** Dispatch is intentionally inert until each work kind has an authorization handler. */
export async function dispatchFeishuResults(
  db: D1Database, config: FeishuConfig | null, options: FeishuResultDispatchOptions = {}, clock = new Date(),
): Promise<{ sent: number; skipped: number; failed: number; needsReview: number }> {
  const counts = { sent: 0, skipped: 0, failed: 0, needsReview: 0 };
  if (!config || !options.handlers || Object.keys(options.handlers).length === 0) return counts;
  const kinds = (Object.keys(options.handlers) as WorkKind[]).filter(kind => options.handlers![kind]);
  if (!kinds.length) return counts;
  const startedWallMs = Date.now();
  const currentTime = () => new Date(clock.getTime() + Math.max(0, Date.now() - startedWallMs));
  const now = clock.toISOString();
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);
  const rows = (await db.prepare(`SELECT q.*,w.actor_scope_json,w.kind,w.open_id AS inbound_open_id FROM feishu_result_outbox q
    JOIN feishu_inbound_work w ON w.account_group_id=q.account_group_id AND w.id=q.work_id
    WHERE q.account_group_id=? AND q.app_id=? AND q.tenant_key=?
      AND w.kind IN (${kinds.map(() => "?").join(",")})
      AND ((q.status='pending' AND q.available_at<=?) OR (q.status='sending' AND q.lease_until<=?))
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=q.account_group_id)
    ORDER BY q.created_at,q.id LIMIT ?`)
    .bind(config.groupId, config.appId, config.tenantKey, ...kinds, now, now, limit).all<OutboxRow>()).results;
  for (const row of rows) {
    const handler = options.handlers[row.kind];
    if (!handler) continue;
    const lease = crypto.randomUUID();
    const claimTime = currentTime();
    const claimedAt = claimTime.toISOString();
    const claim = await db.prepare(`UPDATE feishu_result_outbox SET status='sending',lease_token=?,lease_until=?,
      attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=?
      WHERE account_group_id=? AND id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<=?))
      RETURNING *`)
      .bind(lease, new Date(claimTime.getTime() + LEASE_MS).toISOString(), claimedAt, claimedAt,
        row.account_group_id, row.id, claimedAt, claimedAt).first<OutboxRow>();
    if (!claim) continue;
    const finish = async (status: string, code = "", availableAt = currentTime().toISOString(), messageId = claim.message_id, clearUncertainty = false) => {
      await db.prepare(`UPDATE feishu_result_outbox SET status=?,error_code=?,available_at=?,message_id=?,
        uncertain_at=CASE WHEN ? THEN '' ELSE uncertain_at END,
        lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?`)
        .bind(status, code, availableAt, messageId, clearUncertainty ? 1 : 0, currentTime().toISOString(), claim.account_group_id, claim.id, lease).run();
    };
    const outsideSafeWindow = !claim.message_id && claim.uncertain_at
      && currentTime().getTime() - Date.parse(claim.uncertain_at) >= SEND_DEDUPE_SAFE_MS;
    if (outsideSafeWindow) { await finish("needs_review", "SEND_RESULT_UNCERTAIN"); counts.needsReview++; continue; }
    if (claim.attempts > MAX_ATTEMPTS) {
      if (!claim.message_id && claim.uncertain_at) {
        await finish("needs_review", "SEND_RESULT_UNCERTAIN"); counts.needsReview++;
      } else { await finish("failed", "ATTEMPTS_EXHAUSTED"); counts.failed++; }
      continue;
    }
    const withWork = { ...claim, actor_scope_json: row.actor_scope_json, kind: row.kind, inbound_open_id: row.inbound_open_id };
    const actorSnapshot = workActor(withWork);
    const actor = actorSnapshot && await revalidateFeishuActorScope(db, config, actorSnapshot);
    if (!actor || (claim.target_kind === "p2p" && actor.openId !== claim.target_open_id)) {
      await finish("skipped", "ACTOR_REVOKED"); counts.skipped++; continue;
    }
    const target = outboxTarget(claim);
    let card: FeishuCardContent | null;
    let providerStarted = false;
    let uncertainAt = claim.uncertain_at;
    try {
      card = await handler(actor, claim.resource_id, target, claim.purpose, claim.work_id);
      if (!card) { await finish("skipped", "RESOURCE_REVOKED"); counts.skipped++; continue; }
      // A handler may have awaited changing source data. Check the binding again
      // immediately before the transport call; cached card_json is never used.
      if (!await revalidateFeishuActorScope(db, config, actor)) {
        await finish("skipped", "ACTOR_REVOKED"); counts.skipped++; continue;
      }
      const currentLease = await db.prepare(`SELECT id FROM feishu_result_outbox WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND lease_until>?`)
        .bind(claim.account_group_id, claim.id, lease, currentTime().toISOString()).first();
      if (!currentLease) continue;
      if (claim.message_id) {
        providerStarted = true;
        await (options.patch ?? patchFeishuCard)(claim.message_id, card, config);
      }
      else {
        const mark = await db.prepare(`UPDATE feishu_result_outbox SET uncertain_at=CASE WHEN uncertain_at='' THEN ? ELSE uncertain_at END
          WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND lease_until>? RETURNING uncertain_at`)
          .bind(currentTime().toISOString(), claim.account_group_id, claim.id, lease,
            currentTime().toISOString()).first<{uncertain_at:string}>();
        if (!mark) continue;
        uncertainAt = mark.uncertain_at;
        providerStarted = true;
        const receipt = await (options.send ?? defaultSend)({ target, card, uuid: claim.stable_uuid }, config);
        if (!receipt.messageId) throw new FeishuError("DELIVERY_UNKNOWN", true);
        await db.prepare(`UPDATE feishu_result_outbox SET message_id=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'`)
          .bind(receipt.messageId, claim.account_group_id, claim.id, lease).run();
        claim.message_id = receipt.messageId;
      }
      await finish("sent", "", currentTime().toISOString(), claim.message_id); counts.sent++;
    } catch (error) {
      const retryable = !(error instanceof FeishuError) || error.retryable;
      const code = errorCode(error);
      const noReceipt = !claim.message_id;
      const uncertainty = noReceipt && providerStarted && uncertainSend(error);
      const beyondWindow = !!uncertainAt && currentTime().getTime() - Date.parse(uncertainAt) >= SEND_DEDUPE_SAFE_MS;
      if (beyondWindow) { await finish("needs_review", code); counts.needsReview++; continue; }
      if (!retryable || claim.attempts >= MAX_ATTEMPTS) {
        const requiresReview = uncertainty || !!claim.uncertain_at;
        await finish(requiresReview ? "needs_review" : "failed", code, currentTime().toISOString(), claim.message_id, !requiresReview);
        if (requiresReview) counts.needsReview++; else counts.failed++;
        continue;
      }
      const available = new Date(currentTime().getTime() + retryDelay(error, claim.attempts)).toISOString();
      await finish("pending", code, available, claim.message_id, !uncertainty && !claim.uncertain_at);
    }
  }
  return counts;
}
