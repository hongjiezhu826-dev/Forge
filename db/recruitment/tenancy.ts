import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { RecruitmentActor } from "./types";
import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { activeUserRole } from '../../app/auth/roles';

// Capture the actor's live grants and local collaboration scope before authorization.
// Comparing the same state in the write batch closes grant/assignment revocation races.
const AUTHORIZATION_STATE = `SELECT json_object('policy','role-and-case-assignments','ownership',?1,'actor',?2,
  'assignments',(SELECT json_group_array(json_array(id,requisition_id,assignment_role,is_primary,updated_at)) FROM
    (SELECT id,requisition_id,assignment_role,is_primary,updated_at FROM recruitment_assignments
      WHERE account_group_id=?1 AND lower(username)=lower(?2) ORDER BY id)),
  'participants',(SELECT json_group_array(json_array(id,requisition_id,participant_role,status,updated_at)) FROM
    (SELECT id,requisition_id,participant_role,status,updated_at FROM recruitment_participants
      WHERE account_group_id=?1 AND lower(username)=lower(?2) ORDER BY id)),
  'interviews',(SELECT json_group_array(json_array(id,application_id,interviewer_usernames,status,version)) FROM
    (SELECT id,application_id,interviewer_usernames,status,version FROM recruitment_interviews i
      WHERE account_group_id=?1 AND EXISTS(SELECT 1 FROM json_each(i.interviewer_usernames) n
        WHERE lower(CAST(n.value AS TEXT))=lower(?2)) ORDER BY id)),
  'managerScopes',(SELECT json_group_array(json_array(id,status,updated_at)) FROM
    (SELECT s.id,s.status,s.updated_at FROM employee_manager_scopes s JOIN forge_users u ON u.id=s.user_id
      WHERE s.account_group_id=?1 AND lower(u.username)=lower(?2) ORDER BY s.id))) AS snapshot`;

export async function recruitmentAuthorizationSnapshot(database: D1Database, scope: TenantScope) {
  await revalidateTenantScope(database, scope);
  const row = await database.prepare(AUTHORIZATION_STATE).bind(scope.accountGroupId, scope.actorUsername).first<{ snapshot: string }>();
  if (!row) throw expectedHttpError("state_conflict");
  return row.snapshot;
}

export function recruitmentAuthorizationCheck(database: D1Database, scope: TenantScope, snapshot: string) {
  if (!snapshot) throw expectedHttpError("access_denied");
  return tenantTransactionCheck(database, `(${AUTHORIZATION_STATE})=?3`, scope.accountGroupId, scope.actorUsername, snapshot);
}

export async function recruitmentAccount(database: D1Database, actor: RecruitmentActor, username: string) {
  const scope = await recruitmentTenant(database, actor);
  if (scope.platformRole === "platform_owner" && username.toLowerCase() === scope.actorUsername.toLowerCase()) {
    return { username: scope.actorUsername, role: "owner" as const };
  }
  const row = await database.prepare(`SELECT u.username,m.role FROM account_group_memberships m
    JOIN forge_users u ON u.id=m.user_id AND u.status='active' WHERE m.account_group_id=? AND m.status='active'
    AND lower(u.username)=lower(?) AND m.role<>'visitor'
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`)
    .bind(scope.accountGroupId, username).first<{ username: string; role: RecruitmentActor["role"] }>();
  if (!row) throw expectedHttpError("resource_not_found");
  return row;
}

export async function recruitmentTenant(database: D1Database, actor?: RecruitmentActor) {
  const scope = requireTenantScope(actor ?? {});
  await revalidateTenantScope(database, scope);
  if (!actor || actor.username.toLowerCase() !== scope.actorUsername.toLowerCase()
    || activeUserRole(actor.role) !== scope.effectiveRole || (actor.userId && actor.userId !== scope.actorUserId)) throw expectedHttpError("access_denied");
  return scope;
}
