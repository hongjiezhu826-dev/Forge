import type { TenantScope } from '../../db/accountGroupTypes';
import type { AiRunRow } from './runAdapters';
import type { AssistantSourceRef } from '../../lib/feishu/assistantContracts';
import { assistantSourceGuard, currentAssistantActor } from '../../db/feishuAssistantSources';
import { getFeishuWork } from '../../db/feishuInbound';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import { readFeishuCapabilities } from '../../lib/feishu/features';
import { actorFromFeishuWork } from '../../worker/feishuIntegrationJobs';
import { knowledgeReadPredicate } from '../../db/knowledgeTenancy';
import { runTenantTransaction, tenantTransactionCheck } from '../../db/tenantTransactions';
import type { AiRunView } from './runTypes';

export type AssistantRequestRow = { account_group_id: string; id: string; work_id: string; actor_user_id: string;
  binding_id: string; binding_updated_at: string; query: string; central_run_id: string; source_refs: string;
  input_digest: string; model: string; outcome: string; created_at: string; background_refs: string; retry_of_request_id: string };
export async function assistantRequest(db: D1Database, groupId: string, id: string) {
  return db.prepare('SELECT * FROM feishu_assistant_requests WHERE account_group_id=? AND id=?').bind(groupId, id).first<AssistantRequestRow>();
}
export async function assistantRequestActor(db: D1Database, request: AssistantRequestRow) {
  const work = await getFeishuWork(db, request.account_group_id, request.work_id);
  if (!work || work.kind !== 'assistant-query' || work.actorUserId !== request.actor_user_id
    || work.bindingId !== request.binding_id || work.bindingUpdatedAt !== request.binding_updated_at) return null;
  try { return await currentAssistantActor(db, actorFromFeishuWork(work)); } catch { return null; }
}
export async function feishuAssistantRunGuard(db: D1Database, scope: TenantScope, row: AiRunRow, checkSources = true, queue = false, enforceFeature = true) {
  const deny = { sql: '0', bindings: [] as (string | number)[] };
  if (enforceFeature && !readFeishuCapabilities(getRuntimeEnv).assistant) return deny;
  const request = await assistantRequest(db, scope.accountGroupId, String(row.source_id));
  if (!request || request.actor_user_id !== scope.actorUserId || (request.central_run_id !== row.id && !(queue && !request.central_run_id))
    || String(row.username).toLowerCase() !== scope.actorUsername.toLowerCase()
    || request.created_at <= new Date(Date.now() - 30 * 86400000).toISOString() || request.outcome === 'expired') return deny;
  const actor = await assistantRequestActor(db, request);
  if (!actor || actor.scope.actorTokenVersion !== scope.actorTokenVersion || actor.scope.membershipVersion !== scope.membershipVersion) return deny;
  const sources = checkSources ? await assistantSourceGuard(db, actor, [...JSON.parse(request.source_refs), ...JSON.parse(request.background_refs)] as AssistantSourceRef[]) : { sql: '1', bindings: [] };
  const projectId = (JSON.parse(request.query) as { projectId?: string }).projectId;
  return { sql: `(${sources.sql}) AND EXISTS(SELECT 1 FROM feishu_bindings b WHERE b.account_group_id=? AND b.id=? AND b.user_id=? AND b.updated_at=? AND b.enabled=1)
    AND (?=0 OR EXISTS(SELECT 1 FROM feishu_feature_policy p,json_each(p.allowed_user_ids) u WHERE p.account_group_id=? AND p.feature='assistant' AND p.enabled=1 AND u.value=?
      AND (?='' OR EXISTS(SELECT 1 FROM json_each(p.allowed_project_ids) projects WHERE projects.value=?))))
    AND EXISTS(SELECT 1 FROM feishu_assistant_requests q WHERE q.account_group_id=? AND q.id=? AND q.central_run_id=? AND q.input_digest=? AND q.outcome<>'expired')`,
  bindings: [...sources.bindings, scope.accountGroupId, actor.bindingId, scope.actorUserId, actor.bindingUpdatedAt,
    enforceFeature ? 1 : 0, scope.accountGroupId, scope.actorUserId, projectId ?? '', projectId ?? '', scope.accountGroupId, request.id, request.central_run_id, request.input_digest] };
}
/** Persist every injected background/method reference so late revocation also blocks delivery. */
export async function recordAssistantKnowledge(db: D1Database, run: AiRunView, ids: string[]) {
  const request = await assistantRequest(db, run.ref.accountGroupId!, run.sourceId);
  const actor = request && await assistantRequestActor(db, request);
  if (!request || !actor || request.central_run_id !== run.ref.id) throw new Error('FEISHU_ASSISTANT_ACTOR_REVOKED');
  const predicate = knowledgeReadPredicate(actor.scope);
  const rows = await db.prepare(`SELECT k.id,k.title,k.seed_version,k.updated_at FROM knowledge_items k
    WHERE ${predicate.sql} AND k.kind IN ('background','method') AND k.status='approved'
      AND (k.visibility<>'personal' OR lower(k.owner_username)=lower(?))
      AND k.id IN (SELECT value FROM json_each(?))`).bind(...predicate.bindings, actor.scope.actorUsername, JSON.stringify(ids))
    .all<{ id: string; title: string; seed_version: string; updated_at: string }>();
  if (rows.results.length !== new Set(ids).size) throw new Error('FEISHU_ASSISTANT_SOURCES_CHANGED');
  const refs: AssistantSourceRef[] = rows.results.map(row => ({ id: `knowledge:${row.id}`, kind: 'knowledge', title: row.title,
    path: `/knowledge-hub?q=${encodeURIComponent(row.title)}`, version: JSON.stringify([row.seed_version, row.updated_at]), observedAt: new Date().toISOString() }));
  // Repairs retain the previous provider response. Its background provenance must
  // survive even when a later selector no longer includes the same references.
  const prior = JSON.parse(request.background_refs) as AssistantSourceRef[];
  const retained = new Map(prior.map(ref => [ref.id, ref]));
  for (const ref of refs) {
    const previous = retained.get(ref.id);
    if (previous && (previous.kind !== ref.kind || previous.version !== ref.version)) {
      throw new Error('FEISHU_ASSISTANT_SOURCES_CHANGED');
    }
    if (!previous) retained.set(ref.id, ref);
  }
  const allRefs = [...retained.values()];
  const sources = await assistantSourceGuard(db, actor, allRefs);
  const access = await feishuAssistantRunGuard(db, actor.scope, { id: run.ref.id, username: run.username, source_id: run.sourceId });
  await runTenantTransaction(db, actor.scope, [db.prepare('UPDATE feishu_assistant_requests SET background_refs=? WHERE account_group_id=? AND id=? AND central_run_id=? AND background_refs=?')
    .bind(JSON.stringify(allRefs), actor.scope.accountGroupId, request.id, run.ref.id, request.background_refs)], {
    requiredChanges: [0], checks: [tenantTransactionCheck(db, sources.sql, ...sources.bindings), tenantTransactionCheck(db, access.sql, ...access.bindings)],
  });
}
export async function assistantFingerprint(value: unknown) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
