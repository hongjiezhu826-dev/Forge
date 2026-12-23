import { accountGroupError, readAccountGroupPrincipal, resolveAccountGroupContext } from "../app/auth/accountGroupContext";
import { ACTIVE_USER_ROLES, accountRoleForDisplay, canonicalUserRole, type UserRole } from "../app/auth/roles";
import type { AccountGroupActor, AccountGroupMembership, AccountGroupRecord, AccountGroupStatus } from "./accountGroupTypes";
import { tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";

export type { AccountGroupActor, AccountGroupMembership, AccountGroupRecord } from "./accountGroupTypes";

type Principal = Awaited<ReturnType<typeof readAccountGroupPrincipal>>;
type GroupRow = {
  id: string; code: string; name: string; status: AccountGroupStatus; version: number;
  created_by: string; created_at: string; updated_at: string;
};
const ROLES = new Set<UserRole>(ACTIVE_USER_ROLES);

async function commitGovernance(database: D1Database, statements: D1PreparedStatement[], required: number[], trailing: D1PreparedStatement[] = []) {
  const batch: D1PreparedStatement[] = [];
  const indexes: number[] = [];
  for (const [index, statement] of statements.entries()) {
    indexes.push(batch.length);
    batch.push(statement);
    if (required.includes(index)) batch.push(tenantRequireChanges(database));
  }
  try {
    const results = await database.batch([...batch, ...trailing]);
    return indexes.map((index) => results[index]);
  } catch (error) {
    if (error instanceof Error && /ENTERPRISE_DELETION_FROZEN/i.test(error.message)) {
      throw accountGroupError("ENTERPRISE_DELETION_FROZEN", 409, "企业已进入永久删除流程，不能再修改或恢复。");
    }
    if (error instanceof Error && /malformed JSON/i.test(error.message)) {
      throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "操作未生效；请刷新重试，企业须保留有效 Owner。");
    }
    throw error;
  }
}

function groupRecord(row: GroupRow): AccountGroupRecord {
  return { id: row.id, code: row.code, name: row.name, status: row.status, version: row.version,
    createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at };
}

async function requirePlatform(database: D1Database, actor: AccountGroupActor) {
  const principal = await readAccountGroupPrincipal(database, actor);
  if (principal.platform_role !== "platform_owner") {
    throw accountGroupError("PLATFORM_OWNER_REQUIRED", 403, "只有平台 Owner 可以治理企业账号组。");
  }
  return principal;
}

async function requireGroupManager(database: D1Database, actor: AccountGroupActor, groupId: string) {
  const principal = await readAccountGroupPrincipal(database, actor);
  if (principal.platform_role !== "platform_owner") {
    const scope = await resolveAccountGroupContext(database, actor, groupId);
    if (scope?.effectiveRole !== "owner") {
      throw accountGroupError("ACCOUNT_GROUP_FORBIDDEN", 403, "只有本企业 Owner 可以管理成员。");
    }
  }
  const group = await database.prepare("SELECT * FROM account_groups WHERE id=?").bind(groupId).first<GroupRow>();
  if (!group) throw accountGroupError("ACCOUNT_GROUP_NOT_FOUND", 404, "企业不存在或不可访问。");
  return { principal, group };
}

// Every mutation repeats the live actor check inside its transaction.
const MANAGER_GUARD = `EXISTS(SELECT 1 FROM forge_users guard_actor
  WHERE guard_actor.id=? AND guard_actor.token_version=? AND guard_actor.status='active'
  AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements guard_reset WHERE guard_reset.user_id=guard_actor.id AND guard_reset.resolved_at='')
  AND (guard_actor.platform_role='platform_owner' OR EXISTS(
    SELECT 1 FROM account_group_memberships guard_member
    JOIN account_groups guard_group ON guard_group.id=guard_member.account_group_id
    WHERE guard_member.user_id=guard_actor.id AND guard_member.account_group_id=?
    AND guard_member.role='owner' AND guard_member.status='active' AND guard_group.status='active')))`;

function auditStatement(database: D1Database, principal: Principal, groupId: string,
  action: string, entityType: string, entityId: string, before: unknown, after: unknown, eventId: string, now: string) {
  return database.prepare(`INSERT INTO account_group_audit_events(
    id,account_group_id,actor_user_id,actor_username,actor_platform_role,action,entity_type,entity_id,
    before_snapshot,after_snapshot,created_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE changes()=1`)
    .bind(eventId, groupId, principal.id, principal.username, principal.platform_role, action, entityType, entityId,
      JSON.stringify(before), JSON.stringify(after), now);
}

export async function listAccountGroups(database: D1Database, actor: AccountGroupActor): Promise<AccountGroupRecord[]> {
  await requirePlatform(database, actor);
  const result = await database.prepare("SELECT * FROM account_groups ORDER BY created_at,id").all<GroupRow>();
  return result.results.map(groupRecord);
}

export async function getManagedAccountGroup(database: D1Database, actor: AccountGroupActor, groupId: string): Promise<AccountGroupRecord> {
  return groupRecord((await requireGroupManager(database, actor, groupId)).group);
}

export async function listAccountGroupMembers(database: D1Database, actor: AccountGroupActor, groupId: string): Promise<AccountGroupMembership[]> {
  await requireGroupManager(database, actor, groupId);
  const result = await database.prepare(`SELECT m.id,m.account_group_id,m.user_id,m.role,m.status,m.version,
    u.username,u.display_name,u.platform_role,u.role AS display_role FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
    WHERE m.account_group_id=? ORDER BY CASE WHEN m.role='owner' THEN 0 ELSE 1 END,u.username`)
    .bind(groupId).all<{
      id: string; account_group_id: string; user_id: string; role: UserRole;
      status: AccountGroupMembership["status"]; version: number; username: string; display_name: string;
      platform_role: AccountGroupMembership["platformRole"]; display_role: UserRole;
    }>();
  return result.results.map((row) => ({ id: row.id, accountGroupId: row.account_group_id, userId: row.user_id,
    username: row.username, displayName: row.display_name || row.username, platformRole: row.platform_role,
    role: accountRoleForDisplay(row.role, row.display_role), status: row.status, version: row.version }));
}

export async function listAccountGroupAuditEvents(database: D1Database, actor: AccountGroupActor, groupId: string) {
  await requireGroupManager(database, actor, groupId);
  const result = await database.prepare(`SELECT id,account_group_id,actor_username,action,entity_type,entity_id,
    before_snapshot,after_snapshot,created_at FROM account_group_audit_events
    WHERE account_group_id=? ORDER BY created_at DESC,id DESC LIMIT 100`)
    .bind(groupId).all<{
      id: string; account_group_id: string; actor_username: string; action: string; entity_type: string;
      entity_id: string; before_snapshot: string; after_snapshot: string; created_at: string;
    }>();
  return result.results.map((row) => ({ id: row.id, accountGroupId: row.account_group_id, actorUsername: row.actor_username,
    action: row.action, entityType: row.entity_type, entityId: row.entity_id,
    before: JSON.parse(row.before_snapshot) as unknown, after: JSON.parse(row.after_snapshot) as unknown, createdAt: row.created_at }));
}

/** A platform-approved join, not a cross-enterprise transfer. Existing membership
 * rows (including removed ones) can never be reassigned by this operation. */
export async function assignAccountGroupMember(database: D1Database, actor: AccountGroupActor, groupId: string,
  input: { userId: string; role: UserRole; expectedGroupVersion: number }): Promise<void> {
  const principal = await requirePlatform(database, actor);
  const { group } = await requireGroupManager(database, actor, groupId);
  if (group.status !== "active" || group.version !== input.expectedGroupVersion) {
    throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "企业状态已变化，请刷新后重试。");
  }
  if (!ROLES.has(input.role)) throw accountGroupError("ACCOUNT_GROUP_INVALID", 400, "请明确选择有效的成员角色。");
  const now = new Date().toISOString();
  const membershipId = `agm_${crypto.randomUUID()}`;
  const eventId = crypto.randomUUID();
  await commitGovernance(database, [
    database.prepare(`INSERT OR IGNORE INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
      SELECT ?,?,?,?,'active',?,?,? WHERE EXISTS(SELECT 1 FROM account_groups WHERE id=? AND version=? AND status='active')
      AND EXISTS(SELECT 1 FROM forge_users assigning_actor WHERE id=? AND token_version=? AND status='active' AND platform_role='platform_owner'
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=assigning_actor.id AND r.resolved_at=''))
      AND EXISTS(SELECT 1 FROM forge_users joining_user WHERE id=? AND platform_role='standard' AND status IN('active','pending')
        AND NOT EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=joining_user.id)
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=joining_user.id AND r.resolved_at=''))`)
      .bind(membershipId, groupId, input.userId, canonicalUserRole(input.role), principal.username, now, now,
        groupId, input.expectedGroupVersion, principal.id, principal.token_version, input.userId),
    auditStatement(database, principal, groupId, "assign_member", "membership", membershipId, null,
      { userId: input.userId, role: input.role, status: "active" }, eventId, now),
    database.prepare(`UPDATE forge_users SET role=?,status='active',token_version=token_version+1,updated_at=?
      WHERE id=? AND EXISTS(SELECT 1 FROM account_group_audit_events WHERE id=?)`)
      .bind(input.role, now, input.userId, eventId),
  ], [0, 1, 2]);
  // commitGovernance requires exactly one primary row for all three statements.
}

export async function createAccountGroup(database: D1Database, actor: AccountGroupActor,
  input: { name: string; code: string; initialOwnerUserId: string }): Promise<AccountGroupRecord> {
  const principal = await requirePlatform(database, actor);
  const rollout = await database.prepare("SELECT mode FROM account_group_rollout WHERE id='singleton'").first<{ mode: string }>();
  if (rollout?.mode !== "enforced") {
    throw accountGroupError("ACCOUNT_GROUP_ROLLOUT_INCOMPLETE", 409, "企业隔离正在配置，完成后可新增企业。");
  }
  const name = input.name.trim();
  const code = input.code.trim().toLowerCase();
  if (!name || name.length > 120 || !/^[a-z][a-z0-9-]{2,47}$/.test(code)) {
    throw accountGroupError("ACCOUNT_GROUP_INVALID", 400, "请填写企业名称及 3–48 位英文、数字或连字符编码。");
  }
  const owner = await database.prepare(`SELECT id FROM forge_users WHERE id=? AND status IN('active','pending')
    AND platform_role='standard' AND NOT EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=forge_users.id)
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=forge_users.id AND r.resolved_at='')`)
    .bind(input.initialOwnerUserId).first<{ id: string }>();
  if (!owner) throw accountGroupError("ACCOUNT_GROUP_OWNER_UNAVAILABLE", 409, "首位企业 Owner 必须是尚未加入企业的有效账号。");
  // Legacy schemas cannot contain deletion receipts. Once installed, deleted codes stay reserved permanently.
  const deletionReceiptsPresent = Boolean(await database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_group_deletion_jobs'").first());
  const deletedCode = deletionReceiptsPresent && await database.prepare("SELECT 1 FROM account_group_deletion_jobs WHERE group_code=?").bind(code).first();
  if (deletedCode || await database.prepare("SELECT 1 FROM account_groups WHERE code=?").bind(code).first()) {
    throw accountGroupError("ACCOUNT_GROUP_CODE_CONFLICT", 409, "该企业编码已被使用。");
  }
  const id = `ag_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const eventId = crypto.randomUUID();
  const result = await commitGovernance(database, [
    database.prepare(`INSERT INTO account_groups(id,code,name,status,created_by,created_at,updated_at)
      SELECT ?,?,?,'active',?,?,? WHERE EXISTS(SELECT 1 FROM forge_users
        WHERE id=? AND token_version=? AND status='active' AND platform_role='platform_owner'
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=forge_users.id AND r.resolved_at=''))
      AND EXISTS(SELECT 1 FROM account_group_rollout WHERE id='singleton' AND mode='enforced')
      AND EXISTS(SELECT 1 FROM forge_users WHERE id=? AND status IN('active','pending') AND platform_role='standard'
        AND NOT EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=forge_users.id)
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=forge_users.id AND r.resolved_at=''))
      ${deletionReceiptsPresent ? "AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE group_code=?)" : "AND NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_group_deletion_jobs')"}`)
      .bind(id, code, name, principal.username, now, now, principal.id, principal.token_version, owner.id,...(deletionReceiptsPresent?[code]:[])),
    database.prepare(`INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
      SELECT ?,?,?,'owner','active',?,?,? WHERE EXISTS(SELECT 1 FROM account_groups WHERE id=?)`)
      .bind(`agm_${crypto.randomUUID()}`, id, owner.id, principal.username, now, now, id),
    auditStatement(database, principal, id, "create_group", "account_group", id, null,
      { name, code, initialOwnerUserId: owner.id }, eventId, now),
    database.prepare(`UPDATE forge_users SET role='owner',status='active',token_version=token_version+1,updated_at=?
      WHERE id=? AND EXISTS(SELECT 1 FROM account_group_audit_events WHERE id=?)`).bind(now, owner.id, eventId),
  ], [0, 1, 2, 3]);
  if (result[0].meta.changes !== 1) throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "账号或企业状态已变化，请刷新后重试。");
  return groupRecord((await database.prepare("SELECT * FROM account_groups WHERE id=?").bind(id).first<GroupRow>())!);
}

export async function updateAccountGroup(database: D1Database, actor: AccountGroupActor, groupId: string,
  input: { action: "rename" | "suspend" | "restore" | "archive"; expectedVersion: number; name?: string }): Promise<AccountGroupRecord> {
  const principal = await requirePlatform(database, actor);
  const { group } = await requireGroupManager(database, actor, groupId);
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion !== group.version) {
    throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "企业状态已变化，请刷新后重试。");
  }
  const name = input.action === "rename" ? input.name?.trim() : group.name;
  if (!name || name.length > 120 || !["rename", "suspend", "restore", "archive"].includes(input.action)) {
    throw accountGroupError("ACCOUNT_GROUP_INVALID", 400, "企业操作或名称无效。");
  }
  const status = input.action === "suspend" ? "suspended" : input.action === "restore" ? "active"
    : input.action === "archive" ? "archived" : group.status;
  if (input.action === "restore" && !await database.prepare(`SELECT 1 FROM account_group_memberships m
    JOIN forge_users u ON u.id=m.user_id WHERE m.account_group_id=? AND m.role='owner' AND m.status='active' AND u.status='active'`)
    .bind(groupId).first()) {
    throw accountGroupError("LAST_ACCOUNT_GROUP_OWNER", 409, "恢复企业前请先指定有效的企业 Owner。");
  }
  const now = new Date().toISOString();
  const eventId = crypto.randomUUID();
  const results = await commitGovernance(database, [
    database.prepare(`UPDATE account_groups SET name=?,status=?,version=version+1,updated_at=?
      WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM forge_users WHERE id=? AND token_version=?
        AND status='active' AND platform_role='platform_owner'
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=forge_users.id AND r.resolved_at=''))
      AND (?<>'active' OR EXISTS(SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
        WHERE m.account_group_id=account_groups.id AND m.role='owner' AND m.status='active' AND u.status='active'))`)
      .bind(name, status, now, groupId, input.expectedVersion, principal.id, principal.token_version, status),
    auditStatement(database, principal, groupId, `${input.action}_group`, "account_group", groupId,
      { name: group.name, status: group.status }, { name, status }, eventId, now),
    database.prepare(`UPDATE forge_users SET token_version=token_version+1,updated_at=? WHERE platform_role='standard'
      AND id IN(SELECT user_id FROM account_group_memberships WHERE account_group_id=?)
      AND ?<>? AND EXISTS(SELECT 1 FROM account_group_audit_events WHERE id=?)`)
      .bind(now, groupId, group.status, status, eventId),
  ], [0, 1], [tenantTransactionCheck(database, `changes()=(SELECT count(*) FROM forge_users WHERE platform_role='standard'
    AND id IN(SELECT user_id FROM account_group_memberships WHERE account_group_id=?) AND ?<>?)`, groupId, group.status, status)]);
  if (results[0].meta.changes !== 1) throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "企业状态已变化，请刷新后重试。");
  return groupRecord({ ...group, name, status, version: group.version + 1, updated_at: now });
}

type MemberAction = "approve" | "set_role" | "disable" | "restore" | "remove";

export async function changeAccountGroupMembership(database: D1Database, actor: AccountGroupActor, groupId: string,
  input: { userId: string; action: MemberAction; expectedVersion: number; role?: UserRole }): Promise<void> {
  const { principal } = await requireGroupManager(database, actor, groupId);
  const target = await database.prepare(`SELECT m.id,m.user_id,m.role,m.status,m.version,u.platform_role,u.role AS display_role,u.status AS account_status
    FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id WHERE m.user_id=? AND m.account_group_id=?`)
    .bind(input.userId, groupId).first<{
      id: string; user_id: string; role: UserRole; display_role: UserRole; status: string; version: number; platform_role: string; account_status: string;
    }>();
  if (!target) throw accountGroupError("ACCOUNT_GROUP_MEMBER_NOT_FOUND", 404, "成员不存在或不可访问。");
  if (target.platform_role === "platform_owner") {
    throw accountGroupError("PLATFORM_OWNER_PROTECTED", 403, "平台 Owner 不通过企业成员操作调整。");
  }
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion !== target.version) {
    throw accountGroupError("ACCOUNT_GROUP_STATE_CONFLICT", 409, "成员状态已变化，请刷新后重试。");
  }
  if (!["approve", "set_role", "disable", "restore", "remove"].includes(input.action)
    || ((input.action === "set_role" || input.action === "approve") && (!input.role || !ROLES.has(input.role)))) {
    throw accountGroupError("ACCOUNT_GROUP_INVALID", 400, "请明确选择有效的成员角色。");
  }
  const assigningRole = input.action === "set_role" || input.action === "approve";
  const displayRole = assigningRole ? input.role! : target.role === "owner" && target.display_role === "site_admin" ? "site_admin" : target.role;
  const role = assigningRole ? canonicalUserRole(displayRole) : target.role;
  const status = input.action === "disable" ? "disabled" : input.action === "remove" ? "removed"
    : ["approve", "restore"].includes(input.action) ? "active" : target.status;
  if (status === "active" && target.account_status === "deleted") {
    throw accountGroupError("ACCOUNT_GROUP_MEMBER_NOT_FOUND", 404, "该账号已删除，无法启用成员关系。");
  }
  const now = new Date().toISOString();
  const eventId = crypto.randomUUID();
  const retainOwner = role === "owner" && status === "active";
  await commitGovernance(database, [
    database.prepare(`UPDATE account_group_memberships SET role=?,status=?,version=version+1,updated_at=?
      WHERE id=? AND account_group_id=? AND version=? AND ${MANAGER_GUARD}
      AND (role<>'owner' OR status<>'active' OR ?=1 OR EXISTS(
        SELECT 1 FROM account_group_memberships other JOIN forge_users other_user ON other_user.id=other.user_id
        WHERE other.account_group_id=? AND other.id<>? AND other.role='owner' AND other.status='active' AND other_user.status='active'))`)
      .bind(role, status, now, target.id, groupId, input.expectedVersion, principal.id, principal.token_version, groupId,
        retainOwner ? 1 : 0, groupId, target.id),
    auditStatement(database, principal, groupId, `${input.action}_member`, "membership", target.id,
      { userId: target.user_id, role: accountRoleForDisplay(target.role, target.display_role), status: target.status }, { userId: target.user_id, role: displayRole, status }, eventId, now),
    database.prepare(`UPDATE forge_users SET role=?,token_version=token_version+1,updated_at=?,
      status=CASE WHEN ?='active' THEN 'active' WHEN ? IN('disabled','removed') THEN 'disabled' ELSE status END
      WHERE id=? AND EXISTS(SELECT 1 FROM account_group_audit_events WHERE id=?)`)
      .bind(displayRole, now, status, status, target.user_id, eventId),
  ], [0, 1, 2]);
  // The exact primary-row guard above retains last-Owner and version CAS rollback.
}
