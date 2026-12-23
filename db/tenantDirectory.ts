import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import type { UserRole } from "../app/auth/roles";
import type { TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { tenantTransactionCheck } from "./tenantTransactions";

export type TenantContact = { userId: string; username: string; role: UserRole; displayName: string; avatarKey: string };

/** Platform Owner is a platform contact; other accounts must be active members of this enterprise. */
function contactQuery() {
  return `SELECT contact.id AS userId,contact.username,
    CASE WHEN contact.platform_role='platform_owner' THEN 'owner' ELSE membership.role END AS role,
    contact.display_name AS displayName,contact.avatar_key AS avatarKey
    FROM forge_users contact
    LEFT JOIN account_group_memberships membership ON membership.user_id=contact.id AND membership.account_group_id=? AND membership.status='active'
    WHERE contact.status='active' AND (contact.platform_role='platform_owner' OR membership.user_id IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=contact.id AND reset.resolved_at='')`;
}

export async function findTenantContact(database: D1Database, scope: TenantScope, username: string) {
  await revalidateTenantScope(database, scope);
  return database.prepare(`${contactQuery()} AND lower(contact.username)=lower(?) LIMIT 1`)
    .bind(scope.accountGroupId, username.trim()).first<TenantContact>();
}

export function tenantContactCheck(database: D1Database, scope: TenantScope, contact: TenantContact) {
  return tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM (${contactQuery()}) current
    WHERE current.userId=? AND current.username=? AND current.role=?)`, scope.accountGroupId, contact.userId, contact.username, contact.role);
}

export async function listTenantUserDirectory(actor: Pick<AuthenticatedUser, "username" | "accountGroup">): Promise<TenantContact[]> {
  const scope = requireTenantScope(actor);
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return [];
  await revalidateTenantScope(database, scope);
  if (scope.actorUsername.toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
  const result = await database.prepare(`${contactQuery()} ORDER BY lower(contact.display_name),lower(contact.username)`)
    .bind(scope.accountGroupId).all<TenantContact>();
  return result.results ?? [];
}
