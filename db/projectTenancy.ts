import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { tenantTransactionCheck } from "./tenantTransactions";
import { hasOwnerPermissions } from "../app/auth/roles";

export type ProjectActor = { username: string; role: string; accountGroup?: AccountGroupContext };

export async function projectScope(db: D1Database, username: string | undefined, accountGroup?: AccountGroupContext, role?: string) {
  const scope = requireTenantScope({ accountGroup });
  await revalidateTenantScope(db, scope);
  if ((username !== undefined && scope.actorUsername.toLowerCase() !== username.toLowerCase())
    || (role !== undefined && scope.effectiveRole !== role)) throw expectedHttpError("access_denied");
  return scope;
}

/** Predicate for an already group-filtered project alias p; flags never override enterprise scope. */
export function projectAccessPredicate(scope: TenantScope, management = false, ownerOverride = true, archived = false) {
  // Recycle callers retain this argument; live and archived projects now share the same authority.
  void archived;
  const privileged = ownerOverride && hasOwnerPermissions(scope.effectiveRole);
  return {
    sql: `(?=1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id
      AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
      ${management ? "AND m.project_role IN ('sponsor','pm','pmo') AND (?<>'admin' OR m.project_role='pm')" : ""})) AND ? NOT IN ('visitor','recruitment_specialist')`,
    bindings: [privileged ? 1 : 0, scope.actorUsername, ...(management ? [scope.effectiveRole] : []), scope.effectiveRole],
  };
}

export function projectAccessCheck(db: D1Database, scope: TenantScope, projectId: string, options: { management?: boolean; archived?: boolean; expectedVersion?: number } = {}) {
  const access = projectAccessPredicate(scope, options.management, true, options.archived);
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at${options.archived ? "<>" : "="}'' AND ${access.sql}
    ${options.expectedVersion ? "AND p.version=?" : ""})`, scope.accountGroupId, projectId, ...access.bindings,
  ...(options.expectedVersion ? [options.expectedVersion] : []));
}
