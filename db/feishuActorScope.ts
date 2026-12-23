import { resolveAccountGroupContext } from '../app/auth/accountGroupContext';
import type { FeishuActorContext } from '../lib/feishu/contracts';
import type { FeishuConfig } from '../lib/server/feishuClient';

type Binding = { id: string; updated_at: string; user_id: string; username: string };

export async function resolveFeishuActorScope(db: D1Database, config: FeishuConfig, openId: string): Promise<FeishuActorContext | null> {
  if (!openId || !config.appId || !config.tenantKey || !config.groupId) return null;
  const binding = await db.prepare(`SELECT b.id,b.updated_at,b.user_id,u.username FROM feishu_bindings b
    JOIN forge_users u ON u.id=b.user_id JOIN account_groups g ON g.id=b.account_group_id
    WHERE b.account_group_id=? AND b.app_id=? AND b.tenant_key=? AND b.open_id=? AND b.enabled=1
      AND u.status='active' AND g.status='active'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)`)
    .bind(config.groupId, config.appId, config.tenantKey, openId).first<Binding>();
  if (!binding) return null;
  try {
    const scope = await resolveAccountGroupContext(db, { userId: binding.user_id, username: binding.username }, config.groupId);
    if (!scope || scope.effectiveRole === 'visitor') return null;
    return Object.freeze({ scope, bindingId: binding.id, bindingUpdatedAt: binding.updated_at,
      appId: config.appId, tenantKey: config.tenantKey, openId });
  } catch { return null; }
}

export async function revalidateFeishuActorScope(db: D1Database, config: FeishuConfig, context: FeishuActorContext): Promise<FeishuActorContext | null> {
  if (context.scope.accountGroupId !== config.groupId || context.appId !== config.appId || context.tenantKey !== config.tenantKey) return null;
  const current = await resolveFeishuActorScope(db, config, context.openId);
  if (!current || current.bindingId !== context.bindingId || current.bindingUpdatedAt !== context.bindingUpdatedAt
    || current.scope.actorUserId !== context.scope.actorUserId || current.scope.actorTokenVersion !== context.scope.actorTokenVersion
    || current.scope.membershipVersion !== context.scope.membershipVersion || current.scope.effectiveRole !== context.scope.effectiveRole
    || current.scope.platformRole !== context.scope.platformRole) return null;
  return current;
}
