import type { TenantScope } from "./accountGroupTypes";
import { tenantBindings } from "./tenantScope";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { expectedHttpError } from "../lib/server/httpErrors";

export type UserSummaryInvalidation = Readonly<{
  directUsernames?: readonly string[];
  projectIds?: readonly string[];
  includePrivileged?: boolean;
  allSubjects?: boolean;
}>;

/** Routing repair and clock expiry operate on a DB-selected enterprise without an acting user. */
export function prepareGroupSummaryRefresh(db: D1Database, groupId: string) {
  return db.prepare(`UPDATE forge_user_summaries SET pending_count=0,unread_count=0,message_unread_count=0,
    approval_count=0,risk_count=0,due_today_count=0,is_stale=1,updated_at=?
    WHERE account_group_id=? AND is_stale=0 AND NOT EXISTS(
      SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=forge_user_summaries.account_group_id)`)
    .bind(new Date().toISOString(),groupId);
}

/** Tenant-aware domains invalidate only existing projections in their selected enterprise. */
export function prepareTenantUserSummaryInvalidation(db: D1Database, scope: TenantScope, input: UserSummaryInvalidation): D1PreparedStatement {
  const [group] = tenantBindings(scope);
  if (input.allSubjects) return prepareGroupSummaryRefresh(db,scope.accountGroupId);
  const usernames = JSON.stringify(boundedDistinct(input.directUsernames, 80));
  const projects = JSON.stringify(boundedDistinct(input.projectIds, 100));
  return db.prepare(`UPDATE forge_user_summaries SET pending_count=0,unread_count=0,message_unread_count=0,approval_count=0,
    risk_count=0,due_today_count=0,is_stale=1,updated_at=? WHERE account_group_id=? AND (
      lower(username) IN (SELECT lower(CAST(value AS TEXT)) FROM json_each(?))
      OR (?=1 AND EXISTS(SELECT 1 FROM forge_users u WHERE lower(u.username)=lower(forge_user_summaries.username)
        AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m
          WHERE m.user_id=u.id AND m.account_group_id=forge_user_summaries.account_group_id AND m.status='active' AND m.role IN ('owner','hrvp','admin')))))
      OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=forge_user_summaries.account_group_id
        AND p.id IN (SELECT value FROM json_each(?)) AND lower(p.username)=lower(forge_user_summaries.username))
      OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=forge_user_summaries.account_group_id
        AND m.project_id IN (SELECT value FROM json_each(?)) AND lower(m.username)=lower(forge_user_summaries.username))
      OR EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=forge_user_summaries.account_group_id
        AND a.project_id IN (SELECT value FROM json_each(?)) AND lower(a.assigned_to)=lower(forge_user_summaries.username)))`)
    .bind(new Date().toISOString(), group, usernames, input.includePrivileged ? 1 : 0, projects, projects, projects);
}

function boundedDistinct(values: readonly string[] | undefined, max: number) {
  return [...new Map((values ?? [])
    .map((value) => value.trim().slice(0, max))
    .filter(Boolean)
    .map((value) => [value.toLocaleLowerCase(), value])).values()];
}

/** Compatibility entry point: no implicit group or runtime schema creation. */
export async function prepareUserSummaryInvalidation(db: D1Database, input: UserSummaryInvalidation, scope?: TenantScope) {
  if (!scope) throw expectedHttpError("access_denied");
  await revalidateTenantScope(db, scope);
  return prepareTenantUserSummaryInvalidation(db, scope, input);
}
