import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";

export type QualificationScopeRole = "hrbp" | "department_manager";

const HRBP_SCOPE_SQL = `
  SELECT 1 AS allowed
  FROM employee_hrbp_scopes s
  JOIN forge_organization_options c
    ON c.id=s.center_id AND c.account_group_id=s.account_group_id AND c.kind='center' AND c.status='active'
  LEFT JOIN forge_organization_options d
    ON d.id=s.department_id AND d.account_group_id=s.account_group_id AND d.kind='department' AND d.status='active' AND d.center_id=c.id
  WHERE s.account_group_id=? AND lower(s.username)=lower(?)
    AND s.status='active'
    AND (s.department_id='' OR d.id IS NOT NULL)
  LIMIT 1`;

const CONFIGURED_HRBP_SCOPE_SQL = `
  SELECT 1 AS configured
  FROM employee_hrbp_scopes
  WHERE account_group_id=? AND lower(username)=lower(?)
  LIMIT 1`;

const LEGACY_HRBP_SCOPE_SQL = `
  SELECT 1 AS allowed
  FROM recruitment_memberships m
  JOIN forge_organization_options c
    ON c.account_group_id=m.account_group_id AND c.kind='center' AND c.status='active'
    AND (m.business_unit='*' OR lower(c.label)=lower(m.business_unit))
  WHERE m.account_group_id=? AND lower(m.username)=lower(?)
    AND m.role='hrbp'
    AND m.status='active'
  LIMIT 1`;

const MANAGER_SCOPE_SQL = `
  SELECT 1 AS allowed
  FROM employee_manager_scopes s
  JOIN forge_organization_options c
    ON c.id=s.center_id AND c.account_group_id=s.account_group_id AND c.kind='center' AND c.status='active'
  JOIN forge_organization_options d
    ON d.id=s.department_id AND d.account_group_id=s.account_group_id AND d.kind='department' AND d.status='active' AND d.center_id=c.id
  WHERE s.account_group_id=? AND s.user_id=? AND s.status='active'
  LIMIT 1`;

export async function getQualificationScopeWithDb(
  database: D1Database,
  session: Pick<AuthenticatedUser, "role" | "userId" | "username" | "accountGroup">,
): Promise<QualificationScopeRole | null> {
  try {
    const scope = requireTenantScope(session);
    if (scope.actorUserId !== session.userId || scope.actorUsername !== session.username || scope.effectiveRole !== session.role) return null;
    await revalidateTenantScope(database, scope);
    if (session.role === "hrbp") {
      const row = await database.prepare(HRBP_SCOPE_SQL)
        .bind(scope.accountGroupId, session.username)
        .first<{ allowed: number }>();
      if (row) return "hrbp";
      const configured = await database.prepare(CONFIGURED_HRBP_SCOPE_SQL)
        .bind(scope.accountGroupId, session.username)
        .first<{ configured: number }>();
      if (configured) return null;
      const legacy = await database.prepare(LEGACY_HRBP_SCOPE_SQL)
        .bind(scope.accountGroupId, session.username)
        .first<{ allowed: number }>();
      return legacy ? "hrbp" : null;
    }
    if (session.role === "department_manager") {
      const row = await database.prepare(MANAGER_SCOPE_SQL)
        .bind(scope.accountGroupId, session.userId)
        .first<{ allowed: number }>();
      return row ? "department_manager" : null;
    }
    return null;
  } catch {
    // Scope storage is optional for a session. It must fail closed without
    // turning every page that consumes the global access manifest into a 500.
    return null;
  }
}
