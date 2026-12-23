import { accountGroupError, revalidateTenantScope } from "../app/auth/accountGroupContext";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { TENANT_TABLES, type TenantTable } from "./tenantTables";
import { activeUserRoleSql } from '../app/auth/roles';

export type { TenantScope } from "./accountGroupTypes";

const tables = new Set<string>(TENANT_TABLES);

function assertScopeShape(scope: TenantScope): void {
  if (!scope || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/.test(scope.accountGroupId)
    || !scope.actorUserId || !scope.actorUsername || scope.accountGroupStatus !== "active"
    || !Number.isSafeInteger(scope.actorTokenVersion)) {
    throw accountGroupError("ACCOUNT_GROUP_SELECTION_REQUIRED", 409, "请先选择要管理的企业。");
  }
}

/** Values only. SQL structure is always written explicitly in the owning repository. */
export function tenantBindings(scope: TenantScope, ...bindings: unknown[]): unknown[] {
  assertScopeShape(scope);
  return [scope.accountGroupId, ...bindings];
}

/** Internal table vocabulary, never arbitrary SQL or a user-supplied identifier. */
export async function assertTenantResource(database: D1Database, scope: TenantScope, table: TenantTable, resourceId: string): Promise<void> {
  assertScopeShape(scope);
  if (!tables.has(table)) throw new TypeError("Unsupported tenant resource table");
  await revalidateTenantScope(database, scope);
  const row = await database.prepare(`SELECT 1 FROM "${table}" WHERE account_group_id=? AND id=? LIMIT 1`)
    .bind(...tenantBindings(scope, resourceId)).first();
  if (!row) throw expectedHttpError("resource_not_found");
}

/** Repeat authorization in the write transaction, not only before an await. */
export function tenantMutationGuard(scope: TenantScope): { sql: string; bindings: unknown[] } {
  assertScopeShape(scope);
  return {
    sql: `EXISTS(SELECT 1 FROM account_groups _tenant_group JOIN forge_users _tenant_actor
      ON _tenant_actor.id=? AND lower(_tenant_actor.username)=lower(?)
      WHERE _tenant_group.id=? AND _tenant_group.status='active'
      AND _tenant_actor.status='active' AND _tenant_actor.token_version=?
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements _tenant_reset
        WHERE _tenant_reset.user_id=_tenant_actor.id AND _tenant_reset.resolved_at='')
      AND ((_tenant_actor.platform_role='platform_owner' AND ?='platform_owner')
        OR (_tenant_actor.platform_role='standard' AND ?='standard' AND EXISTS(
          SELECT 1 FROM account_group_memberships _tenant_member WHERE _tenant_member.user_id=_tenant_actor.id
          AND _tenant_member.account_group_id=_tenant_group.id AND _tenant_member.status='active'
          AND ${activeUserRoleSql('_tenant_member.role')}=? AND _tenant_member.version=?))))`,
    bindings: [scope.actorUserId, scope.actorUsername, scope.accountGroupId, scope.actorTokenVersion,
      scope.platformRole, scope.platformRole, scope.effectiveRole, scope.membershipVersion],
  };
}

/** New object names are scoped. Legacy objects still require metadata authorization. */
export function tenantObjectKey(scope: TenantScope, suffix: string): string {
  assertScopeShape(scope);
  if (!suffix || suffix.length > 900 || /[\\%\u0000-\u001f\u007f]/u.test(suffix)
    || suffix.split("/").some((part) => !part || part === "." || part === "..")) {
    throw expectedHttpError("invalid_request");
  }
  return `account-groups/${scope.accountGroupId}/${suffix}`;
}
