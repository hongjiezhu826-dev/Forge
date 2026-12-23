import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import { getRuntimeEnv } from '../app/runtimeEnv';
import { readFeishuCapabilities, type FeishuCapabilities } from '../lib/feishu/features';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { expectedHttpError } from '../lib/server/httpErrors';
import { actorFromFeishuWork, type FeishuIntegrationHandlers } from '../worker/feishuIntegrationJobs';
import type { TenantScope } from './accountGroupTypes';
import { revalidateFeishuActorScope } from './feishuActorScope';
import { isFeishuFeatureAllowed, readFeishuFeaturePolicy } from './feishuFeaturePolicy';
import { getFeishuWork } from './feishuInbound';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export function canRecoverFeishuDelivery(row: { status: string; message_id: string; uncertain_at: string }) {
  return row.status === 'failed' && (!row.uncertain_at || !!row.message_id)
    || row.status === 'needs_review' && !!row.message_id;
}

/** Requeue only the result transport. Never replay the AI or business decision. */
export async function retryFeishuResult(db: D1Database, scope: TenantScope, config: FeishuConfig | null,
  handlers: FeishuIntegrationHandlers, deliveryId: string,
  capabilities: FeishuCapabilities = readFeishuCapabilities(getRuntimeEnv)) {
  await revalidateTenantScope(db, scope);
  if (!config || config.groupId !== scope.accountGroupId) throw expectedHttpError('access_denied');
  const row = await db.prepare(`SELECT work_id,status,message_id,uncertain_at FROM feishu_result_outbox
    WHERE account_group_id=? AND actor_user_id=? AND app_id=? AND tenant_key=? AND id=?`)
    .bind(scope.accountGroupId, scope.actorUserId, config.appId, config.tenantKey, deliveryId)
    .first<{ work_id: string; status: string; message_id: string; uncertain_at: string }>();
  if (!row) throw expectedHttpError('access_denied');
  if (!canRecoverFeishuDelivery(row)) throw expectedHttpError('state_conflict');
  const work = await getFeishuWork(db, scope.accountGroupId, row.work_id);
  const handler = work && handlers[work.kind];
  const actor = work && await revalidateFeishuActorScope(db, config, actorFromFeishuWork(work));
  if (!work || !actor || !handler?.resolveResult || !handler.visiblePath || !await handler.visiblePath(actor, work)
    || !await isFeishuFeatureAllowed(db, scope, handler.feature, capabilities[handler.feature], handler.projectId?.(work))) {
    throw expectedHttpError('access_denied');
  }
  const policy = await readFeishuFeaturePolicy(db, scope, handler.feature);
  const now = new Date().toISOString();
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE feishu_result_outbox
    SET status='pending',attempts=0,available_at=?,error_code='',lease_token='',lease_until='',updated_at=?
    WHERE account_group_id=? AND id=? AND actor_user_id=? AND status=? AND message_id=? AND uncertain_at=?`)
    .bind(now, now, scope.accountGroupId, deliveryId, scope.actorUserId, row.status, row.message_id, row.uncertain_at)], {
    requiredChanges: [0], checks: [
      tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND id=? AND user_id=? AND updated_at=? AND enabled=1)
        AND EXISTS(SELECT 1 FROM feishu_feature_policy WHERE account_group_id=? AND feature=? AND version=? AND enabled=1)`,
      scope.accountGroupId, actor.bindingId, scope.actorUserId, actor.bindingUpdatedAt, scope.accountGroupId, handler.feature, policy.version),
    ],
  });
}

/** Remove temporary content, retaining minimum idempotency and durable business references. */
export async function pruneFeishuWorkContent(db: D1Database, config: FeishuConfig | null, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
  const guard = `${config ? 'account_group_id=? AND app_id=? AND tenant_key=? AND ' : ''}updated_at<?
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=account_group_id)`;
  const bindings = [...(config ? [config.groupId, config.appId, config.tenantKey] : []), cutoff];
  await db.batch([
    db.prepare(`UPDATE feishu_result_outbox SET card_json='',error_code=''
      WHERE ${guard} AND status IN ('sent','skipped','failed','needs_review') AND (card_json<>'' OR error_code<>'')`)
      .bind(...bindings),
    db.prepare(`UPDATE feishu_inbound_work SET payload_json='{}',error_code=''
      WHERE ${guard} AND status IN ('completed','failed','blocked','needs_review') AND (payload_json<>'{}' OR error_code<>'')
        AND NOT EXISTS(SELECT 1 FROM feishu_result_outbox q WHERE q.account_group_id=feishu_inbound_work.account_group_id
          AND q.work_id=feishu_inbound_work.id AND q.status IN ('pending','sending'))`)
      .bind(...bindings),
  ]);
}
