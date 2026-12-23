import { DomainError } from "../../lib/server/httpErrors";
import type { AccountGroupActor, AccountGroupContext, TenantScope } from "../../db/accountGroupTypes";
import { activeUserRole, type UserRole } from "./roles";

export { type AccountGroupContext, type TenantScope } from "../../db/accountGroupTypes";

const ROLES = new Set<UserRole>(["owner", "site_admin", "hrvp", "hr_specialist", "recruitment_specialist", "compensation_performance", "department_manager", "hrbp", "admin", "member", "visitor"]);

export function accountGroupError(code: string, status: number, message: string) {
  return new DomainError({ code, status, publicMessage: message, reasonCode: code.toLowerCase() });
}

export async function readAccountGroupPrincipal(database: D1Database, actor: AccountGroupActor) {
  const row = await database.prepare(`SELECT u.id,u.username,u.platform_role,u.token_version
    FROM forge_users u WHERE u.id=? AND lower(u.username)=lower(?) AND u.status='active'
    AND NOT EXISTS (SELECT 1 FROM forge_credential_reset_requirements r
      WHERE r.user_id=u.id AND r.resolved_at='')`)
    .bind(actor.userId, actor.username).first<{
      id: string; username: string; platform_role: string; token_version: number;
    }>();
  if (!row || !["standard", "platform_owner"].includes(row.platform_role)
    || (actor.tokenVersion !== undefined && actor.tokenVersion !== row.token_version)) {
    throw accountGroupError("ACCOUNT_GROUP_AUTH_REQUIRED", 401, "账号状态已变化，请重新登录。");
  }
  return row;
}

export async function resolveAccountGroupContext(
  database: D1Database,
  actor: AccountGroupActor,
  selectedAccountGroupId?: string | null,
): Promise<AccountGroupContext> {
  const principal = await readAccountGroupPrincipal(database, actor);
  const platformOwner = principal.platform_role === "platform_owner";
  if (platformOwner && !selectedAccountGroupId) return null;
  const membership = platformOwner ? null : await database.prepare(`SELECT account_group_id,role,status,version
    FROM account_group_memberships WHERE user_id=?`)
    .bind(principal.id).first<{ account_group_id: string; role: UserRole; status: string; version: number }>();
  if (!platformOwner && (!membership || membership.status !== "active" || !ROLES.has(membership.role)
    || (selectedAccountGroupId && membership.account_group_id !== selectedAccountGroupId))) {
    throw accountGroupError("ACCOUNT_GROUP_FORBIDDEN", 403, "当前账号没有该企业的访问权限。");
  }
  const groupId = platformOwner ? selectedAccountGroupId : membership?.account_group_id;
  const group = await database.prepare("SELECT id,code,name,status FROM account_groups WHERE id=?")
    .bind(groupId).first<{ id: string; code: string; name: string; status: string }>();
  if (!group) throw accountGroupError("ACCOUNT_GROUP_NOT_FOUND", 404, "企业不存在或不可访问。");
  if (group.status !== "active") throw accountGroupError("ACCOUNT_GROUP_SUSPENDED", 403, "该企业已停用，请联系管理员。");
  return Object.freeze({
    accountGroupId: group.id, accountGroupCode: group.code, accountGroupName: group.name,
    accountGroupStatus: "active", actorUserId: principal.id, actorUsername: principal.username,
    actorTokenVersion: principal.token_version, membershipVersion: membership?.version ?? null,
    effectiveRole: platformOwner ? "owner" : activeUserRole(membership!.role),
    platformRole: platformOwner ? "platform_owner" : "standard",
  });
}

export function requireTenantScope(session: { accountGroup?: AccountGroupContext }): TenantScope {
  if (!session.accountGroup) throw accountGroupError("ACCOUNT_GROUP_SELECTION_REQUIRED", 409, "请先选择要管理的企业。");
  return session.accountGroup;
}

export async function revalidateTenantScope(database: D1Database, scope: TenantScope): Promise<TenantScope> {
  const current = await resolveAccountGroupContext(database,
    { userId: scope.actorUserId, username: scope.actorUsername }, scope.accountGroupId);
  if (!current || current.actorTokenVersion !== scope.actorTokenVersion) {
    throw accountGroupError("ACCOUNT_GROUP_AUTH_REQUIRED", 401, "权限已变化，请刷新后重试。");
  }
  if (current.membershipVersion !== scope.membershipVersion || current.effectiveRole !== scope.effectiveRole
    || current.platformRole !== scope.platformRole) {
    throw accountGroupError("ACCOUNT_GROUP_FORBIDDEN", 403, "企业权限已变化，请刷新后重试。");
  }
  return current;
}
