import { getRuntimeEnv } from '../app/runtimeEnv';
import { revalidateFeishuActorScope } from '../db/feishuActorScope';
import { isFeishuFeatureAllowed } from '../db/feishuFeaturePolicy';
import { claimFeishuWork, getFeishuWork, listDueFeishuWork, settleFeishuWork, updateFeishuWorkRefs, type FeishuWorkRow, type FeishuWorkSettlement } from '../db/feishuInbound';
import { dispatchFeishuResults, type FeishuResultHandler } from '../db/feishuResultOutbox';
import type { FeishuActorContext, FeishuWorkInput } from '../lib/feishu/contracts';
import { readFeishuCapabilities, type FeishuCapabilities, type FeishuFeature } from '../lib/feishu/features';
import type { FeishuConfig } from '../lib/server/feishuClient';

type WorkKind = FeishuWorkInput['kind'];
export type FeishuIntegrationHandler = {
  feature: FeishuFeature;
  projectId?: (work: FeishuWorkRow) => string | undefined;
  execute: (input: { db: D1Database; config: FeishuConfig; actor: FeishuActorContext; work: FeishuWorkRow;
    saveRefs: (refs: { aiRunRef?: string; resultRef?: string }) => Promise<boolean> }) => Promise<FeishuWorkSettlement>;
  resolveResult?: FeishuResultHandler;
  visiblePath?: (actor: FeishuActorContext, work: FeishuWorkRow) => Promise<string | null>;
};
export type FeishuIntegrationHandlers = Partial<Record<WorkKind, FeishuIntegrationHandler>>;

export function actorFromFeishuWork(work: FeishuWorkRow): FeishuActorContext {
  return { scope: work.actorScope, bindingId: work.bindingId, bindingUpdatedAt: work.bindingUpdatedAt,
    appId: work.appId, tenantKey: work.tenantKey, openId: work.openId };
}

/** Executes short durable steps; model execution is scheduled through the existing AI runs. */
export async function processFeishuIntegrationWork(db: D1Database, config: FeishuConfig | null,
  handlers: FeishuIntegrationHandlers, limit = 25, options: { capabilities?: FeishuCapabilities; now?: Date } = {}) {
  const counts = { completed: 0, deferred: 0, blocked: 0, failed: 0 };
  if (!config) return counts;
  const capabilities = options.capabilities ?? readFeishuCapabilities(getRuntimeEnv);
  const kinds = (Object.keys(handlers) as WorkKind[]).filter(kind => capabilities[handlers[kind]!.feature]);
  if (!kinds.length) return counts;
  const now = options.now ?? new Date();
  const wallStart = Date.now();
  const currentTime = () => new Date(now.getTime() + Date.now() - wallStart);
  const rows = await listDueFeishuWork(db, now, Math.min(100, Math.max(1, limit)), kinds,
    { accountGroupId: config.groupId, appId: config.appId, tenantKey: config.tenantKey });
  for (const row of rows) {
    const handler = handlers[row.kind];
    if (!handler || row.accountGroupId !== config.groupId || row.appId !== config.appId || row.tenantKey !== config.tenantKey) continue;
    try {
      const actor = await revalidateFeishuActorScope(db, config, actorFromFeishuWork(row));
      const work = await claimFeishuWork(db, row.id, currentTime());
      if (!work) continue;
      try {
        if (!actor) {
          await settleFeishuWork(db, work.id, work.leaseToken, { kind: 'blocked', errorCode: 'ACTOR_REVOKED' }, currentTime());
          counts.blocked++; continue;
        }
        if (!await isFeishuFeatureAllowed(db, actor.scope, handler.feature, capabilities[handler.feature], handler.projectId?.(row))) {
          await settleFeishuWork(db, work.id, work.leaseToken, { kind: 'blocked', errorCode: 'TRIAL_ACCESS_REVOKED' }, currentTime());
          counts.blocked++; continue;
        }
        const current = await revalidateFeishuActorScope(db, config, actor);
        if (!current) {
          await settleFeishuWork(db, work.id, work.leaseToken, { kind: 'blocked', errorCode: 'ACTOR_REVOKED' }, currentTime());
          counts.blocked++; continue;
        }
        const result = await handler.execute({ db, config, actor: current, work,
          saveRefs: refs => updateFeishuWorkRefs(db, work.id, work.leaseToken, refs, currentTime()) });
        if (await settleFeishuWork(db, work.id, work.leaseToken, result, currentTime())) {
          if (result.kind === 'completed') counts.completed++; else counts.deferred++;
        }
      } catch {
        await settleFeishuWork(db, work.id, work.leaseToken, { kind: 'retry', errorCode: 'STEP_FAILED' }, currentTime());
        counts.failed++;
      }
    } catch { counts.failed++; }
  }
  return counts;
}

export function feishuResultHandlers(db: D1Database, handlers: FeishuIntegrationHandlers, capabilities: FeishuCapabilities) {
  const deliveryHandlers: Partial<Record<WorkKind, FeishuResultHandler>> = {};
  for (const kind of Object.keys(handlers) as WorkKind[]) {
    const handler = handlers[kind]!;
    if (!capabilities[handler.feature] || !handler.resolveResult) continue;
    deliveryHandlers[kind] = async (actor, resource, target, purpose, workId) => {
      if (!workId) return null;
      const original = await getFeishuWork(db, actor.scope.accountGroupId, workId);
      if (!original || original.kind !== kind || original.actorUserId !== actor.scope.actorUserId) return null;
      const projectId = handler.projectId?.(original);
      if (!await isFeishuFeatureAllowed(db, actor.scope, handler.feature, capabilities[handler.feature], projectId)) return null;
      if (target.kind === 'project-group' && !await isFeishuFeatureAllowed(db, actor.scope, handler.feature, capabilities[handler.feature], target.projectId)) return null;
      return handler.resolveResult!(actor, resource, target, purpose, workId);
    };
  }
  return deliveryHandlers;
}

export async function processFeishuIntegrationJobs(db: D1Database, config: FeishuConfig | null, handlers: FeishuIntegrationHandlers) {
  const work = await processFeishuIntegrationWork(db, config, handlers);
  const deliveryHandlers = feishuResultHandlers(db, handlers, readFeishuCapabilities(getRuntimeEnv));
  const deliveries = await dispatchFeishuResults(db, config, { handlers: deliveryHandlers });
  return { work, deliveries };
}
