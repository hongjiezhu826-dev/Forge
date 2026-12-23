import type { FeishuConfig } from '../lib/server/feishuClient';
import type { FeishuActorContext } from '../lib/feishu/contracts';
import type { AssistantQuery } from '../lib/feishu/assistantContracts';
import type { FeishuIntegrationHandler } from '../worker/feishuIntegrationJobs';
import { resolveFeishuActorScope } from './feishuActorScope';
import { acceptFeishuWork, type FeishuWorkRow } from './feishuInbound';
import { queueFeishuResult } from './feishuResultOutbox';
import { assistantRequestActor, type AssistantRequestRow } from '../features/ai/feishuAssistantRunAccess';
import { assertAssistantEnabled, readAssistantRequest, resolveAssistantResultForDelivery, startAssistantRun } from './feishuAssistant';
import { validateAssistantQuery } from './feishuAssistantSources';
import { readFeishuCapabilities } from '../lib/feishu/features';
import { getRuntimeEnv } from '../app/runtimeEnv';

async function acceptQuery(db: D1Database, actor: FeishuActorContext, messageId: string, query: AssistantQuery, retryOf = '') {
  validateAssistantQuery(query);
  await assertAssistantEnabled(db, actor, query.projectId);
  const now = new Date();
  return acceptFeishuWork(db, actor, { kind: 'assistant-query', dedupeKey: `${actor.appId}:${messageId}`,
    resourceId: messageId, payload: { query, ...(retryOf ? { retryOf } : {}) } }, now,
  { since: new Date(now.getTime() - 60000).toISOString(), maxWindow: 5, maxPending: 2 });
}
export async function acceptAssistantMessage(db: D1Database, config: FeishuConfig,
  input: { openId: string; messageId: string; text: string }): Promise<{ workId: string }> {
  if (!input.messageId || input.messageId.length > 200 || typeof input.text !== 'string') throw new Error('FEISHU_ASSISTANT_MESSAGE_INVALID');
  const match = /^问\s*FORGE\s+([\s\S]+)$/iu.exec(input.text.trim());
  if (!match) throw new Error('FEISHU_ASSISTANT_MESSAGE_INVALID');
  const actor = await resolveFeishuActorScope(db, config, input.openId);
  if (!actor) throw new Error('FEISHU_ASSISTANT_ACTOR_REVOKED');
  const explicit = /^项目\s+([A-Za-z0-9_-]{1,160})\s*[:：]\s*([\s\S]+)$/u.exec(match[1]);
  return acceptQuery(db, actor, input.messageId, explicit ? { text: explicit[2].trim(), projectId: explicit[1] } : { text: match[1].trim() });
}
export async function retryAssistantRequest(db: D1Database, actor: FeishuActorContext, id: string, nonce: string) {
  if (!/^[A-Za-z0-9_-]{8,80}$/u.test(nonce)) throw new Error('FEISHU_ASSISTANT_RETRY_INVALID');
  const request = await readAssistantRequest(db, actor, id);
  if (!request) throw new Error('FEISHU_ASSISTANT_REQUEST_UNAVAILABLE');
  const status = request.central_run_id ? await db.prepare('SELECT status FROM forge_ai_runs WHERE account_group_id=? AND id=?')
    .bind(actor.scope.accountGroupId, request.central_run_id).first<string>('status') : request.outcome;
  if (!status || ['queued', 'running', 'canceling'].includes(status)) throw new Error('FEISHU_ASSISTANT_RETRY_INVALID');
  return acceptQuery(db, actor, `retry:${id}:${nonce}`, JSON.parse(request.query) as AssistantQuery, id);
}
async function queueResult(db: D1Database, actor: FeishuActorContext, workId: string, requestId: string) {
  const card = await resolveAssistantResultForDelivery(db, actor, requestId);
  if (!card) return false;
  await queueFeishuResult(db, actor, { workId, resourceId: requestId, target: { kind: 'p2p', openId: actor.openId }, purpose: 'result', card });
  return true;
}
export function assistantIntegrationHandler(db: D1Database): FeishuIntegrationHandler {
  return { feature: 'assistant',
    projectId: work => (work.payload.query as AssistantQuery | undefined)?.projectId,
    execute: async ({ actor, work, saveRefs }) => {
      const run = await startAssistantRun(db, actor, { workId: work.id, query: work.payload.query as AssistantQuery });
      const request = await db.prepare('SELECT id FROM feishu_assistant_requests WHERE account_group_id=? AND work_id=?')
        .bind(actor.scope.accountGroupId, work.id).first<{ id: string }>();
      if (!request) throw new Error('FEISHU_ASSISTANT_REQUEST_UNAVAILABLE');
      if (!await saveRefs({ ...(run ? { aiRunRef: run.runKey } : {}), resultRef: request.id })) throw new Error('FEISHU_ASSISTANT_LEASE_LOST');
      if (await queueResult(db, actor, work.id, request.id)) return { kind: 'completed', resultRef: request.id };
      return { kind: 'awaiting_confirmation', resultRef: request.id };
    },
    resolveResult: (actor, resourceId, target) => target.kind === 'p2p' && target.openId === actor.openId
      ? resolveAssistantResultForDelivery(db, actor, resourceId) : Promise.resolve(null),
    visiblePath: async (actor, work: FeishuWorkRow) => {
      const request = work.resultRef ? await readAssistantRequest(db, actor, work.resultRef).catch(() => null) : null;
      return request ? `/feishu/assistant/${encodeURIComponent(request.id)}` : null;
    },
  };
}
/** Reconcile terminal AI records after either process dies; no model call is retried here. */
export async function recoverAssistantResults(db: D1Database, config: FeishuConfig | null, limit = 25) {
  if (!config || !readFeishuCapabilities(getRuntimeEnv).assistant) return;
  const rows = await db.prepare(`SELECT q.*,w.status AS work_status FROM feishu_assistant_requests q
    JOIN feishu_inbound_work w ON w.account_group_id=q.account_group_id AND w.id=q.work_id
    LEFT JOIN forge_ai_runs r ON r.account_group_id=q.account_group_id AND r.id=q.central_run_id AND r.surface='feishu-assistant'
    WHERE q.account_group_id=? AND w.app_id=? AND w.tenant_key=? AND w.status='awaiting_confirmation'
      AND (q.central_run_id='' OR r.status IN ('succeeded','failed','canceled'))
    ORDER BY q.created_at LIMIT ?`).bind(config.groupId, config.appId, config.tenantKey, Math.min(100, Math.max(1, limit))).all<AssistantRequestRow>();
  for (const request of rows.results) {
    try {
    const actor = await assistantRequestActor(db, request);
    const authorized = actor && await assertAssistantEnabled(db, actor, (JSON.parse(request.query) as AssistantQuery).projectId).then(() => true).catch(() => false);
    const status = request.central_run_id ? await db.prepare('SELECT status FROM forge_ai_runs WHERE account_group_id=? AND id=?')
      .bind(request.account_group_id, request.central_run_id).first<string>('status') : '';
    if (!authorized || status === 'canceled') {
      await db.prepare("UPDATE feishu_inbound_work SET status='blocked',error_code=?,updated_at=? WHERE account_group_id=? AND id=? AND status='awaiting_confirmation'")
        .bind(authorized ? 'ASSISTANT_CANCELED' : 'ACTOR_REVOKED', new Date().toISOString(), request.account_group_id, request.work_id).run();
      continue;
    }
    if (await queueResult(db, actor!, request.work_id, request.id)) {
      await db.prepare("UPDATE feishu_inbound_work SET status='completed',updated_at=? WHERE account_group_id=? AND id=? AND status='awaiting_confirmation'")
        .bind(new Date().toISOString(), request.account_group_id, request.work_id).run();
    }
    } catch { /* Keep the durable row for the next scheduled pass; never log private content. */ }
  }
}
/** Retain only dedupe identity after 30 days; all private question, answer and evidence snapshots expire. */
export async function purgeAssistantContent(db: D1Database, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
  const rows = await db.prepare(`SELECT q.* FROM feishu_assistant_requests q WHERE q.created_at<=? AND q.outcome<>'expired'
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=q.account_group_id) LIMIT 100`)
    .bind(cutoff).all<AssistantRequestRow>();
  for (const row of rows.results) await db.batch([
    db.prepare("UPDATE forge_ai_runs SET input_snapshot='{}',output_snapshot='{}',error_detail='',error_message='',status=CASE WHEN status IN ('queued','running','canceling') THEN 'failed' ELSE status END,error_code='ASSISTANT_EXPIRED',lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND surface='feishu-assistant'").bind(row.account_group_id, row.central_run_id),
    db.prepare("DELETE FROM forge_ai_input_chunks WHERE account_group_id=? AND run_store='generic' AND run_id=?").bind(row.account_group_id, row.central_run_id),
    db.prepare("UPDATE feishu_assistant_requests SET query='{}',source_refs='[]',background_refs='[]',input_digest='',outcome='expired' WHERE account_group_id=? AND id=?").bind(row.account_group_id, row.id),
    db.prepare("UPDATE feishu_inbound_work SET status='blocked',error_code='ASSISTANT_EXPIRED',payload_json='{}',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status IN ('pending','processing','awaiting_confirmation')").bind(now.toISOString(), row.account_group_id, row.work_id),
  ]);
}
