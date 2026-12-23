import { hasOwnerPermissions } from "../app/auth/roles";
import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import type { FeishuIntegrationStatus } from '../lib/feishu/workStatus';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { actorFromFeishuWork, type FeishuIntegrationHandlers } from '../worker/feishuIntegrationJobs';
import type { TenantScope } from './accountGroupTypes';
import { revalidateFeishuActorScope } from './feishuActorScope';
import { getFeishuWork } from './feishuInbound';
import { canRecoverFeishuDelivery } from './feishuWorkRecovery';

export async function getFeishuIntegrationStatus(db: D1Database, scope: TenantScope, config: FeishuConfig | null,
  handlers: FeishuIntegrationHandlers): Promise<FeishuIntegrationStatus> {
  await revalidateTenantScope(db, scope);
  const result: FeishuIntegrationStatus = { work: [] };
  if (!config || config.groupId !== scope.accountGroupId) return result;
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
  const rows = (await db.prepare(`SELECT id FROM feishu_inbound_work WHERE account_group_id=? AND actor_user_id=?
    AND app_id=? AND tenant_key=? AND updated_at>=? ORDER BY created_at DESC,id DESC LIMIT 25`)
    .bind(scope.accountGroupId, scope.actorUserId, config.appId, config.tenantKey, cutoff).all<{ id: string }>()).results;
  for (const row of rows) {
    const work = await getFeishuWork(db, scope.accountGroupId, row.id);
    if (!work) continue;
    const handler = handlers[work.kind];
    if (!handler?.visiblePath) continue;
    const actor = await revalidateFeishuActorScope(db, config, actorFromFeishuWork(work));
    if (!actor || actor.scope.actorUserId !== scope.actorUserId) continue;
    const path = await handler.visiblePath(actor, work);
    if (!path || !path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u001f]/.test(path)) continue;
    const delivery = await db.prepare(`SELECT id,status,message_id,uncertain_at FROM feishu_result_outbox WHERE account_group_id=? AND work_id=? AND purpose='result'`)
      .bind(scope.accountGroupId, work.id).first<{ id: string; status: string; message_id: string; uncertain_at: string }>();
    result.work.push({ id: work.id, kind: work.kind, status: work.status, deliveryStatus: delivery?.status ?? '',
      errorCode: ['STEP_FAILED', 'ACTOR_REVOKED', 'ATTEMPTS_EXHAUSTED'].includes(work.errorCode) ? work.errorCode : '', updatedAt: work.updatedAt, path,
      ...(delivery && canRecoverFeishuDelivery(delivery) ? { recoveryDeliveryId: delivery.id } : {}) });
  }
  if (hasOwnerPermissions(scope.effectiveRole)) {
    const aggregate = await db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN status IN ('pending','processing') THEN 1 ELSE 0 END),0) pending,
      COALESCE(SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END),0) failed,
      COALESCE(SUM(CASE WHEN status='needs_review' THEN 1 ELSE 0 END),0) needsReview
      FROM feishu_inbound_work WHERE account_group_id=? AND app_id=? AND tenant_key=? AND (updated_at>=? OR status IN ('pending','processing'))`)
      .bind(scope.accountGroupId, config.appId, config.tenantKey, cutoff).first<{ pending: number; failed: number; needsReview: number }>();
    const delivery = await db.prepare(`SELECT COALESCE(SUM(status='failed'),0) deliveryFailed,COALESCE(SUM(status='needs_review'),0) deliveryNeedsReview
      FROM feishu_result_outbox WHERE account_group_id=? AND app_id=? AND tenant_key=? AND updated_at>=?`)
      .bind(scope.accountGroupId, config.appId, config.tenantKey, cutoff).first<{ deliveryFailed: number; deliveryNeedsReview: number }>();
    const errors = (await db.prepare(`SELECT category,COUNT(*) count FROM (
      SELECT CASE WHEN status='needs_review' THEN 'needs_review'
        WHEN error_code IN ('ACTOR_REVOKED','RESOURCE_REVOKED','TRIAL_ACCESS_REVOKED') THEN 'access_changed'
        WHEN error_code IN ('HTTP_429','API_99991400','API_230020') THEN 'rate_limited'
        ELSE 'processing_failed' END category
      FROM (SELECT status,error_code,updated_at FROM feishu_inbound_work WHERE account_group_id=? AND app_id=? AND tenant_key=?
        UNION ALL SELECT status,error_code,updated_at FROM feishu_result_outbox WHERE account_group_id=? AND app_id=? AND tenant_key=?)
      WHERE updated_at>=? AND (error_code<>'' OR status='needs_review')) GROUP BY category`)
      .bind(scope.accountGroupId, config.appId, config.tenantKey, scope.accountGroupId, config.appId, config.tenantKey, cutoff)
      .all<{ category: string; count: number }>()).results;
    if (aggregate) result.backlog = { ...aggregate, ...delivery, errors };
  }
  return result;
}
