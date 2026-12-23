import { hasOwnerPermissions } from "../app/auth/roles";
import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import { FEISHU_FEATURES, type FeishuFeature } from '../lib/feishu/features';
import { expectedHttpError } from '../lib/server/httpErrors';
import type { TenantScope } from './accountGroupTypes';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export type FeishuFeaturePolicy = {
  feature: FeishuFeature; enabled: boolean; allowedUserIds: string[]; allowedProjectIds: string[];
  activatedAt: string; version: number;
};
export type FeishuFeaturePolicyInput = Pick<FeishuFeaturePolicy, 'feature' | 'enabled' | 'allowedUserIds' | 'allowedProjectIds'> & { expectedVersion: number };
type PolicyRow = { feature: FeishuFeature; enabled: number; allowed_user_ids: string; allowed_project_ids: string; activated_at: string; version: number };

function validFeature(feature: FeishuFeature) {
  if (!FEISHU_FEATURES.includes(feature)) throw expectedHttpError('invalid_request');
}
function identifiers(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 200 || value.some(id => typeof id !== 'string' || !id.trim() || id.length > 180)) {
    throw expectedHttpError('invalid_request');
  }
  return [...new Set(value as string[])].sort();
}
function policy(row: PolicyRow): FeishuFeaturePolicy {
  return { feature: row.feature, enabled: row.enabled === 1, allowedUserIds: identifiers(JSON.parse(row.allowed_user_ids)),
    allowedProjectIds: identifiers(JSON.parse(row.allowed_project_ids)), activatedAt: row.activated_at, version: row.version };
}
export async function readFeishuFeaturePolicy(db: D1Database, scope: TenantScope, feature: FeishuFeature): Promise<FeishuFeaturePolicy> {
  validFeature(feature);
  await revalidateTenantScope(db, scope);
  const row = await db.prepare('SELECT * FROM feishu_feature_policy WHERE account_group_id=? AND feature=?')
    .bind(scope.accountGroupId, feature).first<PolicyRow>();
  return row ? policy(row) : { feature, enabled: false, allowedUserIds: [], allowedProjectIds: [], activatedAt: '', version: 0 };
}

export async function saveFeishuFeaturePolicy(db: D1Database, scope: TenantScope, input: FeishuFeaturePolicyInput): Promise<FeishuFeaturePolicy> {
  validFeature(input.feature);
  await revalidateTenantScope(db, scope);
  if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError('access_denied');
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 || typeof input.enabled !== 'boolean') throw expectedHttpError('invalid_request');
  const users = identifiers(input.allowedUserIds), projects = identifiers(input.allowedProjectIds);
  const checks: D1PreparedStatement[] = [];
  for (const id of users) {
    const predicate = `EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
      WHERE u.id=? AND u.status='active' AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`;
    const bindings = [id, scope.accountGroupId];
    if (!(await db.prepare(`SELECT ${predicate} AS allowed`).bind(...bindings).first<number>('allowed'))) throw expectedHttpError('invalid_request');
    checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  for (const id of projects) {
    const predicate = "EXISTS(SELECT 1 FROM project_hubs WHERE id=? AND account_group_id=? AND deleted_at='' AND lifecycle='active')";
    const bindings = [id, scope.accountGroupId];
    if (!(await db.prepare(`SELECT ${predicate} AS allowed`).bind(...bindings).first<number>('allowed'))) throw expectedHttpError('invalid_request');
    checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  const now = new Date().toISOString();
  const statement = input.expectedVersion === 0
    ? db.prepare(`INSERT INTO feishu_feature_policy(account_group_id,feature,enabled,allowed_user_ids,allowed_project_ids,activated_at,version,updated_by,updated_at)
        VALUES (?,?,?,?,?,?,1,?,?) ON CONFLICT(account_group_id,feature) DO NOTHING`)
      .bind(scope.accountGroupId, input.feature, Number(input.enabled), JSON.stringify(users), JSON.stringify(projects), input.enabled ? now : '', scope.actorUserId, now)
    : db.prepare(`UPDATE feishu_feature_policy SET enabled=?,allowed_user_ids=?,allowed_project_ids=?,
        activated_at=CASE WHEN activated_at='' AND ?=1 THEN ? ELSE activated_at END,version=version+1,updated_by=?,updated_at=?
        WHERE account_group_id=? AND feature=? AND version=?`)
      .bind(Number(input.enabled), JSON.stringify(users), JSON.stringify(projects), Number(input.enabled), now, scope.actorUserId, now, scope.accountGroupId, input.feature, input.expectedVersion);
  await runTenantTransaction(db, scope, [statement], { requiredChanges: [0], checks });
  return readFeishuFeaturePolicy(db, scope, input.feature);
}

export async function isFeishuFeatureAllowed(db: D1Database, scope: TenantScope, feature: FeishuFeature, capability: boolean, projectId?: string): Promise<boolean> {
  if (!capability) return false;
  const current = await readFeishuFeaturePolicy(db, scope, feature);
  return current.enabled && current.allowedUserIds.includes(scope.actorUserId)
    && (projectId === undefined || current.allowedProjectIds.includes(projectId));
}
