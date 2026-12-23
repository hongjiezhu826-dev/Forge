import { accountRoleForDisplay, activeUserRole, canonicalUserRole, isActiveUserRole, type UserRole } from "../app/auth/roles";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import type { TenantScope } from "./accountGroupTypes";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";

export type AccountLifecycleAction =
  | "approve"
  | "enable"
  | "set_role"
  | "disable"
  | "restore"
  | "delete"
  | "rotate_credential";

export type PreparedCredential = {
  iterations: number;
  salt: string;
  hash: string;
};

export type AccountTombstoneEntry = {
  id: string;
  username: string;
  formerUserId: string;
  deletedAt: string;
  deletedBy: string;
  releasedAt: string;
  releasedBy: string;
};

export type AccountLifecycleFailure =
  | "not_found"
  | "self"
  | "owner"
  | "forbidden"
  | "conflict"
  | "replacement_required"
  | "replacement_not_allowed";

type AccountStatus = "pending" | "active" | "disabled" | "deleted";

type AccountRow = {
  id: string;
  username: string;
  role: string;
  display_name: string;
  avatar_key: string;
  password_iterations: number;
  password_salt: string;
  password_hash: string;
  token_version: number;
  status: string;
  created_at: string;
  updated_at: string;
};

type ResetRequirementRow = {
  id: string;
  user_id: string;
  resolved_at: string;
};

type LifecyclePreparation = {
  actor: AccountRow;
  target: AccountRow;
  resetRequirement: ResetRequirementRow | null;
  credentialPolicy: "required" | "forbidden";
  tenantScope?: TenantScope;
  membershipVersion?: number;
  targetDisplayRole?: UserRole;
  retainOwner?: boolean;
};

const MANAGED_ROLES = new Set<UserRole>([
  "owner",
  "site_admin",
  "hrvp",
  "hr_specialist",
  "recruitment_specialist",
  "compensation_performance",
  "department_manager",
  "hrbp",
  "admin",
  "member",
  "visitor",
]);

const OWNER_GOVERNED_ROLES = new Set<UserRole>([
  "owner",
  "site_admin",
  "hrvp",
  "hr_specialist",
  "recruitment_specialist",
  "compensation_performance",
  "department_manager",
  "hrbp",
]);

const OPTIONAL_LIFECYCLE_TABLES = [
  "recruitment_memberships",
  "employee_hrbp_scopes",
  "employee_manager_scopes",
  "qualification_reviewer_pool",
  "project_hubs",
  "project_members",
  "knowledge_items",
  "knowledge_candidates",
  "knowledge_usage_events",
  "project_feedback",
  "forge_messages",
  "feishu_notification_outbox",
  "feishu_oauth_states",
  "probation_org_accounts",
  "probation_bot_bindings",
  "feishu_bindings",
  "forge_performance_metrics",
  "forge_continuity_sessions",
  "project_notifications",
] as const;

type AccountRelationRule = Readonly<{
  table: string;
  columns: readonly string[];
  predicate: string;
  usernameBindings: number;
}>;

// These relations either grant access by username or expose personal state to
// a newly registered account with the same normalized username. Release and
// registration both reuse this catalog inside their mutating SQL statement.
const ACCOUNT_RELATION_RULES = [
  { table: "qualification_workspaces", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "recruitment_memberships", columns: ["username", "status"], predicate: "lower(username)=lower(?) AND status='active'", usernameBindings: 1 },
  { table: "employee_hrbp_scopes", columns: ["username", "status"], predicate: "lower(username)=lower(?) AND status='active'", usernameBindings: 1 },
  { table: "project_hubs", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "project_members", columns: ["username", "status"], predicate: "lower(username)=lower(?) AND status='active'", usernameBindings: 1 },
  { table: "knowledge_items", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "knowledge_candidates", columns: ["submitted_by"], predicate: "lower(submitted_by)=lower(?)", usernameBindings: 1 },
  { table: "knowledge_usage_events", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "project_feedback", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_messages", columns: ["sender_username", "recipient_username"], predicate: "lower(sender_username)=lower(?) OR lower(recipient_username)=lower(?)", usernameBindings: 2 },
  { table: "recruitment_assignments", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "recruitment_participants", columns: ["username", "status"], predicate: "lower(username)=lower(?) AND status='active'", usernameBindings: 1 },
  { table: "recruitment_interviews", columns: ["interviewer_usernames", "status"], predicate: "status<>'cancelled' AND EXISTS (SELECT 1 FROM json_each(interviewer_usernames) WHERE lower(CAST(value AS TEXT))=lower(?))", usernameBindings: 1 },
  { table: "recruitment_candidates", columns: ["owner_username", "deleted_at"], predicate: "lower(owner_username)=lower(?) AND deleted_at=''", usernameBindings: 1 },
  { table: "recruitment_library_records", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "recruitment_requisitions", columns: ["hrbp_username", "created_by", "deleted_at"], predicate: "deleted_at='' AND (lower(hrbp_username)=lower(?) OR lower(created_by)=lower(?))", usernameBindings: 2 },
  { table: "recruitment_documents", columns: ["uploaded_by", "deleted_at"], predicate: "lower(uploaded_by)=lower(?) AND deleted_at=''", usernameBindings: 1 },
  { table: "recruitment_mail_connections", columns: ["id", "owner_username"], predicate: "lower(owner_username)=lower(?) OR id='feishu:'||lower(?)", usernameBindings: 2 },
  { table: "compensation_intelligence_files", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "compensation_analysis_runs_v2", columns: ["created_by"], predicate: "lower(created_by)=lower(?)", usernameBindings: 1 },
  { table: "compensation_models", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "compensation_runs", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_continuity_sessions", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_action_items", columns: ["created_by", "assigned_to"], predicate: "lower(created_by)=lower(?) OR lower(assigned_to)=lower(?)", usernameBindings: 2 },
  { table: "forge_ai_runs", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_templates", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "forge_cycles", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "forge_files", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "forge_import_batches", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_approvals", columns: ["requester_username", "approver_username"], predicate: "lower(requester_username)=lower(?) OR lower(approver_username)=lower(?)", usernameBindings: 2 },
  { table: "forge_saved_views", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_entity_revisions", columns: ["created_by"], predicate: "lower(created_by)=lower(?)", usernameBindings: 1 },
  { table: "forge_automation_rules", columns: ["owner_username"], predicate: "lower(owner_username)=lower(?)", usernameBindings: 1 },
  { table: "forge_workspace_members", columns: ["username", "status"], predicate: "lower(username)=lower(?) AND status='active'", usernameBindings: 1 },
  { table: "forge_search_documents", columns: ["owner_username", "audience"], predicate: "lower(owner_username)=lower(?) OR instr(lower(audience),'|'||lower(?)||'|')>0", usernameBindings: 2 },
  { table: "project_notifications", columns: ["recipient_username"], predicate: "lower(recipient_username)=lower(?)", usernameBindings: 1 },
  { table: "knowledge_comments", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_performance_metrics", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "forge_purge_jobs", columns: ["requested_by"], predicate: "lower(requested_by)=lower(?)", usernameBindings: 1 },
  { table: "project_deliverables", columns: ["uploader_username"], predicate: "lower(uploader_username)=lower(?)", usernameBindings: 1 },
  { table: "forge_activity_events", columns: ["username"], predicate: "lower(username)=lower(?)", usernameBindings: 1 },
  { table: "employee_manager_scopes", columns: ["user_id", "status"], predicate: "status='active' AND user_id=(SELECT former_user_id FROM forge_account_tombstones WHERE username_normalized=lower(?))", usernameBindings: 1 },
  { table: "qualification_reviewer_pool", columns: ["reviewer_user_id", "status"], predicate: "status='active' AND reviewer_user_id=(SELECT former_user_id FROM forge_account_tombstones WHERE username_normalized=lower(?))", usernameBindings: 1 },
  { table: "qualification_review_assignments", columns: ["reviewer_user_id", "status"], predicate: "status NOT IN ('completed','cancelled') AND reviewer_user_id=(SELECT former_user_id FROM forge_account_tombstones WHERE username_normalized=lower(?))", usernameBindings: 1 },
] as const satisfies readonly AccountRelationRule[];

type AccountRelationClosure = Readonly<{
  sql: string;
  bindings: readonly unknown[];
}>;

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteSqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function accountRelationClosure(
  database: D1Database,
  normalizedUsername: string,
): Promise<AccountRelationClosure> {
  const tableNames = ACCOUNT_RELATION_RULES
    .map(({ table }) => quoteSqlLiteral(table))
    .join(",");
  const schemaObjects = await database
    .prepare(
      `SELECT name, type FROM sqlite_master WHERE name IN (${tableNames})`,
    )
    .all<{ name: string; type: string }>();
  const objectsByName = new Map(
    (schemaObjects.results ?? []).map((object) => [object.name, object]),
  );
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  for (const rule of ACCOUNT_RELATION_RULES) {
    const object = objectsByName.get(rule.table);
    if (!object) {
      clauses.push(
        `NOT EXISTS (
          SELECT 1 FROM sqlite_master
          WHERE name = ${quoteSqlLiteral(rule.table)}
        )`,
      );
      continue;
    }
    if (object.type !== "table") {
      throw new Error("Account relation schema is invalid");
    }
    clauses.push(`(
      EXISTS (
        SELECT 1 FROM sqlite_master
        WHERE name = ${quoteSqlLiteral(rule.table)} AND type = 'table'
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${quoteIdentifier(rule.table)}
        WHERE (${rule.predicate})
      )
    )`);
    bindings.push(
      ...Array.from({ length: rule.usernameBindings }, () => normalizedUsername),
    );
  }

  return { sql: clauses.join(" AND "), bindings };
}

function asRole(value: string): UserRole | null {
  return MANAGED_ROLES.has(value as UserRole) ? activeUserRole(value as UserRole) : null;
}

function asStatus(value: string): AccountStatus | null {
  return value === "pending" || value === "active" || value === "disabled" || value === "deleted"
    ? value
    : null;
}

function bytesToHex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validPreparedCredential(value: PreparedCredential | undefined): value is PreparedCredential {
  return Boolean(
    value &&
      value.iterations === 100_000 &&
      /^[a-f0-9]{32}$/iu.test(value.salt) &&
      /^[a-f0-9]{64}$/iu.test(value.hash),
  );
}

export async function prepareCredential(password: string): Promise<PreparedCredential> {
  if (password.length < 8 || password.length > 128) {
    throw new RangeError("Replacement credential length is invalid");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 },
    key,
    256,
  );
  return {
    iterations: 100_000,
    salt: bytesToHex(salt),
    hash: bytesToHex(new Uint8Array(derived)),
  };
}

async function accountByUsername(database: D1Database, username: string) {
  return database
    .prepare(
      `SELECT id, username, role, display_name, avatar_key,
              password_iterations, password_salt, password_hash,
              token_version, status, created_at, updated_at
       FROM forge_users
       WHERE lower(username) = lower(?)`,
    )
    .bind(username.trim())
    .first<AccountRow>();
}

async function accountByActor(
  database: D1Database,
  actorUserId: string,
  actorUsername: string,
) {
  return database
    .prepare(
      `SELECT id, username, role, display_name, avatar_key,
              password_iterations, password_salt, password_hash,
              token_version, status, created_at, updated_at
       FROM forge_users
       WHERE id = ? AND lower(username) = lower(?)`,
    )
    .bind(actorUserId, actorUsername.trim())
    .first<AccountRow>();
}

async function unresolvedResetRequirement(database: D1Database, userId: string) {
  return database
    .prepare(
      `SELECT id, user_id, resolved_at
       FROM forge_credential_reset_requirements
       WHERE user_id = ? AND resolved_at = ''`,
    )
    .bind(userId)
    .first<ResetRequirementRow>();
}

function isAuthorizedLifecycleActor(actor: AccountRow, claimedRole: UserRole) {
  const storedRole = asRole(actor.role);
  const canonicalRole = storedRole ? canonicalUserRole(storedRole) : null;
  return (
    actor.status === "active" &&
    canonicalRole !== null &&
    canonicalRole === claimedRole &&
    canonicalRole === "owner"
  );
}

async function inspectLifecycle(input: {
  database: D1Database;
  tenantScope?: TenantScope;
  actorUserId: string;
  actorUsername: string;
  actorRole: UserRole;
  targetUsername: string;
  action: AccountLifecycleAction;
  role?: UserRole;
}): Promise<{ ok: true; preparation: LifecyclePreparation } | { ok: false; reason: AccountLifecycleFailure }> {
  if (!input.tenantScope) return { ok: false, reason: "forbidden" };
  const actor = await accountByActor(input.database, input.actorUserId, input.actorUsername);
  if (!actor || !isAuthorizedLifecycleActor(actor, input.actorRole)) {
    return { ok: false, reason: "forbidden" };
  }
  if (input.tenantScope) {
    if (input.tenantScope.actorUserId !== actor.id || input.tenantScope.actorTokenVersion !== actor.token_version) {
      return { ok: false, reason: "forbidden" };
    }
    try {
      if ((await revalidateTenantScope(input.database, input.tenantScope)).effectiveRole !== "owner") {
        return { ok: false, reason: "forbidden" };
      }
    } catch (error) {
      if (error instanceof DomainError) return { ok: false, reason: "forbidden" };
      throw error;
    }
  }
  const target = await accountByUsername(input.database, input.targetUsername);
  if (!target || !asStatus(target.status) || !asRole(target.role) || target.status === "deleted") {
    return { ok: false, reason: "not_found" };
  }
  const membership = input.tenantScope ? await input.database.prepare(`SELECT m.version,m.role,m.status,u.platform_role
    FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
    WHERE m.user_id=? AND m.account_group_id=? AND m.status<>'removed'`)
    .bind(target.id, input.tenantScope.accountGroupId).first<{ version: number; role: string; status: string; platform_role: string }>() : null;
  if (input.tenantScope && !membership) return { ok: false, reason: "not_found" };
  if (membership?.platform_role === "platform_owner") return { ok: false, reason: "owner" };
  if (target.id === actor.id) return { ok: false, reason: "self" };
  if (target.role === "owner") return { ok: false, reason: "owner" };

  const targetRole = membership ? accountRoleForDisplay(membership.role as UserRole, target.role as UserRole) : asRole(target.role);
  const nextRole = input.role ? (isActiveUserRole(input.role) ? input.role : null) : targetRole;
  if (!targetRole || !nextRole) return { ok: false, reason: "conflict" };
  if (nextRole === "owner") return { ok: false, reason: "forbidden" };
  if (
    canonicalUserRole(actor.role as UserRole) !== "owner" &&
    (OWNER_GOVERNED_ROLES.has(targetRole) || OWNER_GOVERNED_ROLES.has(nextRole))
  ) {
    return { ok: false, reason: "forbidden" };
  }
  if (input.action === "set_role" && !input.role) {
    return { ok: false, reason: "conflict" };
  }
  if ((input.action === "approve" || input.action === "enable") && target.status !== "pending") {
    return { ok: false, reason: "conflict" };
  }
  if (input.action === "restore" && target.status !== "disabled") {
    return { ok: false, reason: "conflict" };
  }
  if (input.action === "disable" && target.status === "disabled") {
    return { ok: false, reason: "conflict" };
  }

  const retainOwner = !["disable", "delete"].includes(input.action)
    && (!(input.action === "set_role") || canonicalUserRole(nextRole) === "owner");
  if (membership?.role === "owner" && membership.status === "active" && !retainOwner
    && !await input.database.prepare(`SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
      WHERE m.account_group_id=? AND m.user_id<>? AND m.role='owner' AND m.status='active' AND u.status='active'`).bind(input.tenantScope!.accountGroupId, target.id).first()) {
    return { ok: false, reason: "owner" };
  }

  const resetRequirement = await unresolvedResetRequirement(input.database, target.id);
  return {
    ok: true,
    preparation: {
      actor,
      target,
      resetRequirement: resetRequirement ?? null,
      tenantScope: input.tenantScope,
      membershipVersion: membership?.version,
      targetDisplayRole: targetRole,
      retainOwner,
      credentialPolicy:
        input.action === "rotate_credential" ||
        ((input.action === "approve" ||
          input.action === "enable") &&
          Boolean(resetRequirement))
          ? "required"
          : "forbidden",
    },
  };
}

export async function inspectAccountLifecycleAction(input: {
  database: D1Database;
  tenantScope?: TenantScope;
  actorUserId: string;
  actorUsername: string;
  actorRole: UserRole;
  targetUsername: string;
  action: AccountLifecycleAction;
  role?: UserRole;
}) {
  const inspected = await inspectLifecycle(input);
  if (!inspected.ok) return inspected;
  return {
    ok: true as const,
    credentialPolicy: inspected.preparation.credentialPolicy,
    resetRequired: Boolean(inspected.preparation.resetRequirement),
  };
}

export async function registerAccountApplication(input: {
  database: D1Database;
  enrollExampleTenant?: boolean;
  username: string;
  displayName: string;
  passwordIterations: number;
  passwordSalt: string;
  passwordHash: string;
  now?: string;
  idFactory?: () => string;
}): Promise<
  | { ok: true; userId: string }
  | { ok: false; reason: "unavailable" | "reserved" | "storage" }
> {
  const username = input.username.trim();
  const normalized = username.toLowerCase();
  const now = input.now ?? new Date().toISOString();
  const userId = input.idFactory ? input.idFactory() : crypto.randomUUID();
  try {
    const relationClosure = await accountRelationClosure(
      input.database,
      normalized,
    );
    const registration = input.database
      .prepare(
        `INSERT INTO forge_users (
           id, username, role, display_name, avatar_key,
           password_iterations, password_salt, password_hash,
           token_version, status, created_at, updated_at
         )
         SELECT ?, ?, 'member', ?, '', ?, ?, ?, 1, 'pending', ?, ?
         WHERE NOT EXISTS (
           SELECT 1 FROM forge_account_tombstones
           WHERE username_normalized = ? AND released_at = ''
         )
         AND ${relationClosure.sql}
         ${input.enrollExampleTenant ? "AND EXISTS(SELECT 1 FROM account_groups WHERE id='ag_example' AND status='active')" : ""}
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        userId,
        username,
        input.displayName.trim().slice(0, 60) || username,
        input.passwordIterations,
        input.passwordSalt,
        input.passwordHash,
        now,
        now,
        normalized,
        ...relationClosure.bindings,
      );
    const result = input.enrollExampleTenant
      ? (await input.database.batch([
          registration,
          input.database.prepare(`INSERT INTO account_group_memberships
            (id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
            SELECT ?,'ag_example',?,'member','pending','self-registration',?,?
            WHERE changes()=1 AND EXISTS(SELECT 1 FROM forge_users WHERE id=? AND status='pending')`)
            .bind(crypto.randomUUID(), userId, now, now, userId),
        ]))[0]
      : await registration.run();
    if (Number(result.meta.changes) === 1) return { ok: true, userId };
    const reserved = await input.database
      .prepare(
        `SELECT 1 AS reserved FROM forge_account_tombstones
         WHERE username_normalized = ? AND released_at = ''`,
      )
      .bind(normalized)
      .first<{ reserved: number }>();
    return reserved
      ? { ok: false, reason: "reserved" }
      : { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: "storage" };
  }
}

async function existingLifecycleTables(database: D1Database) {
  const placeholders = OPTIONAL_LIFECYCLE_TABLES.map(() => "?").join(",");
  const result = await database
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`)
    .bind(...OPTIONAL_LIFECYCLE_TABLES)
    .all<{ name: string }>();
  return new Set((result.results ?? []).map(({ name }) => name));
}

function snapshotGuard(preparation: LifecyclePreparation) {
  return `
    EXISTS (
      SELECT 1 FROM forge_users AS lifecycle_target
      WHERE lifecycle_target.id = ?
        AND lifecycle_target.username = ?
        AND lifecycle_target.role = ?
        AND lifecycle_target.status = ?
        AND lifecycle_target.token_version = ?
        AND lifecycle_target.updated_at = ?
    )
    AND EXISTS (
      SELECT 1 FROM forge_users AS lifecycle_actor
      WHERE lifecycle_actor.id = ?
        AND lower(lifecycle_actor.username) = lower(?)
        AND lifecycle_actor.role = ?
        AND lifecycle_actor.status = 'active'
    )${preparation.tenantScope ? `
    AND EXISTS(SELECT 1 FROM account_group_memberships scope_target
      WHERE scope_target.user_id=? AND scope_target.account_group_id=? AND scope_target.version=? AND scope_target.status<>'removed'
      AND (scope_target.role<>'owner' OR scope_target.status<>'active' OR ?=1 OR EXISTS(
        SELECT 1 FROM account_group_memberships other JOIN forge_users other_user ON other_user.id=other.user_id
        WHERE other.account_group_id=scope_target.account_group_id AND other.user_id<>scope_target.user_id
          AND other.role='owner' AND other.status='active' AND other_user.status='active')))
    AND EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')
    AND EXISTS(SELECT 1 FROM forge_users scope_actor WHERE scope_actor.id=? AND scope_actor.token_version=? AND scope_actor.status='active'
      AND (scope_actor.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships scope_member
        WHERE scope_member.user_id=scope_actor.id AND scope_member.account_group_id=? AND scope_member.role='owner' AND scope_member.status='active')))` : ""}`;
}

function snapshotBindings(preparation: LifecyclePreparation) {
  const { actor, target } = preparation;
  return [
    target.id,
    target.username,
    target.role,
    target.status,
    target.token_version,
    target.updated_at,
    actor.id,
    actor.username,
    actor.role,
    ...(preparation.tenantScope ? [target.id, preparation.tenantScope.accountGroupId, preparation.membershipVersion, preparation.retainOwner ? 1 : 0,
      preparation.tenantScope.accountGroupId, actor.id, preparation.tenantScope.actorTokenVersion, preparation.tenantScope.accountGroupId] : []),
  ] as const;
}

function guardedMutation(
  database: D1Database,
  sql: string,
  values: unknown[],
  preparation: LifecyclePreparation,
  extraGuard = "",
  extraBindings: unknown[] = [],
  globalIdentity = false,
) {
  const scopedResource = preparation.tenantScope && !globalIdentity;
  return database
    .prepare(`${sql} AND ${snapshotGuard(preparation)}${extraGuard}${scopedResource ? " AND account_group_id=?" : ""}`)
    .bind(...values, ...snapshotBindings(preparation), ...extraBindings, ...(scopedResource ? [preparation.tenantScope!.accountGroupId] : []));
}

function revocationStatements(
  database: D1Database,
  tables: Set<string>,
  preparation: LifecyclePreparation,
  now: string,
  extraGuard = "",
  extraBindings: unknown[] = [],
) {
  const { target } = preparation;
  const statements: D1PreparedStatement[] = [];

  if (tables.has("recruitment_memberships")) {
    statements.push(
      guardedMutation(
        database,
        "UPDATE recruitment_memberships SET status = 'revoked', updated_at = ? WHERE lower(username) = lower(?) AND status = 'active'",
        [now, target.username],
        preparation,
        extraGuard,
        extraBindings,
      ),
    );
  }
  if (tables.has("employee_hrbp_scopes")) {
    statements.push(
      guardedMutation(
        database,
        "UPDATE employee_hrbp_scopes SET status = 'revoked', updated_at = ? WHERE lower(username) = lower(?) AND status = 'active'",
        [now, target.username],
        preparation,
        extraGuard,
        extraBindings,
      ),
    );
  }
  if (tables.has("employee_manager_scopes")) {
    statements.push(
      guardedMutation(
        database,
        "UPDATE employee_manager_scopes SET status = 'revoked', updated_at = ? WHERE user_id = ? AND status = 'active'",
        [now, target.id],
        preparation,
        extraGuard,
        extraBindings,
      ),
    );
  }
  if (tables.has("qualification_reviewer_pool")) {
    statements.push(
      guardedMutation(
        database,
        "UPDATE qualification_reviewer_pool SET status = 'inactive', updated_at = ? WHERE reviewer_user_id = ? AND status = 'active'",
        [now, target.id],
        preparation,
        extraGuard,
        extraBindings,
      ),
    );
  }
  return statements;
}

function privacyCleanupStatements(
  database: D1Database,
  tables: Set<string>,
  preparation: LifecyclePreparation,
  now: string,
  extraGuard: string,
  extraBindings: unknown[],
) {
  const { target } = preparation;
  const statements: D1PreparedStatement[] = [];
  const add = (table: string, sql: string, values: unknown[]) => {
    if (tables.has(table)) {
      statements.push(
        guardedMutation(database, sql, values, preparation, extraGuard, extraBindings),
      );
    }
  };
  add("project_hubs", "DELETE FROM project_hubs WHERE lower(username) = lower(?)", [target.username]);
  add("project_members", "DELETE FROM project_members WHERE lower(username) = lower(?)", [target.username]);
  add(
    "knowledge_items",
    "DELETE FROM knowledge_items WHERE lower(owner_username) = lower(?) AND visibility = 'personal'",
    [target.username],
  );
  add(
    "knowledge_candidates",
    "DELETE FROM knowledge_candidates WHERE lower(submitted_by) = lower(?) AND status <> 'approved'",
    [target.username],
  );
  add(
    "knowledge_candidates",
    "UPDATE knowledge_candidates SET submitted_by = '已注销用户' WHERE lower(submitted_by) = lower(?) AND status = 'approved'",
    [target.username],
  );
  add("knowledge_usage_events", "DELETE FROM knowledge_usage_events WHERE lower(username) = lower(?)", [target.username]);
  add("project_feedback", "DELETE FROM project_feedback WHERE lower(username) = lower(?)", [target.username]);
  add(
    "forge_messages",
    "DELETE FROM forge_messages WHERE (lower(sender_username) = lower(?) OR lower(recipient_username) = lower(?))",
    [target.username, target.username],
  );
  // 注销账号时同事务释放飞书身份绑定与通讯录预占，避免残留幽灵绑定锁死同一真人的正常账号。
  add(
    "feishu_notification_outbox",
    "UPDATE feishu_notification_outbox SET status = 'skipped', error_code = 'ACCOUNT_DELETED', updated_at = ? WHERE user_id = ? AND status IN ('pending', 'sending')",
    [now, target.id],
  );
  add("feishu_oauth_states", "DELETE FROM feishu_oauth_states WHERE user_id = ?", [target.id]);
  add("probation_org_accounts", "DELETE FROM probation_org_accounts WHERE user_id = ?", [target.id]);
  add("probation_bot_bindings", "DELETE FROM probation_bot_bindings WHERE user_id = ?", [target.id]);
  add("feishu_bindings", "DELETE FROM feishu_bindings WHERE user_id = ?", [target.id]);
  // 清理瞬态性能埋点、界面续接草稿与通知记录，避免注销后阻断用户名重新释放。
  add("forge_performance_metrics", "DELETE FROM forge_performance_metrics WHERE lower(username) = lower(?)", [target.username]);
  add("forge_continuity_sessions", "DELETE FROM forge_continuity_sessions WHERE lower(username) = lower(?)", [target.username]);
  add("project_notifications", "DELETE FROM project_notifications WHERE lower(recipient_username) = lower(?)", [target.username]);
  return statements;
}

export async function applyAccountLifecycleAction(input: {
  database: D1Database;
  tenantScope?: TenantScope;
  actorUserId: string;
  actorUsername: string;
  actorRole: UserRole;
  targetUsername: string;
  action: AccountLifecycleAction;
  role?: UserRole;
  credential?: PreparedCredential;
  now?: string;
}): Promise<
  | { ok: true; avatarKey: string }
  | { ok: false; reason: AccountLifecycleFailure }
> {
  const inspected = await inspectLifecycle(input);
  if (!inspected.ok) return inspected;
  const preparation = inspected.preparation;
  if (preparation.credentialPolicy === "required" && !validPreparedCredential(input.credential)) {
    return { ok: false, reason: "replacement_required" };
  }
  if (preparation.credentialPolicy === "forbidden" && input.credential) {
    return { ok: false, reason: "replacement_not_allowed" };
  }

  const { actor, target, resetRequirement } = preparation;
  const now = input.now ?? new Date().toISOString();
  const tables = await existingLifecycleTables(input.database);
  const statements: D1PreparedStatement[] = [];
  const requiredChanges: number[] = [];

  if (input.action === "delete") {
    requiredChanges.push(0);
    const tombstoneGuard = `
      AND EXISTS (
        SELECT 1 FROM forge_account_tombstones AS lifecycle_tombstone
        WHERE lifecycle_tombstone.username_normalized = lower(?)
          AND lifecycle_tombstone.former_user_id = ?
          AND lifecycle_tombstone.released_at = ''
      )`;
    statements.push(
      input.database
        .prepare(
          `INSERT INTO forge_account_tombstones (
             id, username_normalized, former_user_id, deleted_at, deleted_by, released_at, released_by
           )
           SELECT ?, lower(?), ?, ?, ?, '', ''
           WHERE ${snapshotGuard(preparation)}
           ON CONFLICT(username_normalized) DO UPDATE SET
             id = excluded.id,
             former_user_id = excluded.former_user_id,
             deleted_at = excluded.deleted_at,
             deleted_by = excluded.deleted_by,
             released_at = '',
             released_by = ''
           WHERE forge_account_tombstones.released_at <> ''`,
        )
        .bind(
          crypto.randomUUID(),
          target.username,
          target.id,
          now,
          actor.id,
          ...snapshotBindings(preparation),
        ),
    );
    statements.push(
      ...revocationStatements(
        input.database,
        tables,
        preparation,
        now,
        tombstoneGuard,
        [target.username, target.id],
      ).map((statement) => statement),
      ...privacyCleanupStatements(
        input.database,
        tables,
        preparation,
        now,
        tombstoneGuard,
        [target.username, target.id],
      ).map((statement) => statement),
    );

    statements.push(
      input.database
        .prepare(
          `UPDATE forge_users
           SET username = ?, status = 'deleted', display_name = '已注销用户', avatar_key = '',
               password_iterations = 100000, password_salt = '', password_hash = '',
               token_version = token_version + 1, updated_at = ?
           WHERE id = ? AND ${snapshotGuard(preparation)}
             AND EXISTS (
               SELECT 1 FROM forge_account_tombstones
               WHERE username_normalized = lower(?) AND former_user_id = ? AND released_at = ''
             )`,
        )
        .bind(
          `deleted:${target.id}`,
          now,
          target.id,
          ...snapshotBindings(preparation),
          target.username,
          target.id,
        ),
    );
  } else {
    const nextRole = input.role ?? preparation.targetDisplayRole ?? activeUserRole(target.role as UserRole);
    const actualRoleChange = input.action === "set_role" && nextRole !== target.role;
    if (input.action === "set_role" && !actualRoleChange) {
      try {
        await runTenantTransaction(input.database, preparation.tenantScope!, [
        input.database
          .prepare(
            `UPDATE forge_users SET id = id
             WHERE id = ? AND ${snapshotGuard(preparation)}`,
          )
          .bind(target.id, ...snapshotBindings(preparation)),
        ], { requiredChanges: [0] });
      } catch (error) {
        if (error instanceof DomainError) return { ok: false, reason: error.status === 409 ? "conflict" : "forbidden" };
        throw error;
      }
      return { ok: true, avatarKey: "" };
    }

    let resetGuard = "";
    let resetGuardBindings: unknown[] = [];
    if (resetRequirement && validPreparedCredential(input.credential)) {
      requiredChanges.push(statements.length);
      statements.push(
        guardedMutation(
          input.database,
          `UPDATE forge_credential_reset_requirements
           SET resolved_at = ?, resolved_by = ?
           WHERE id = ? AND user_id = ? AND resolved_at = ''`,
          [now, actor.id, resetRequirement.id, target.id],
          preparation,
          "", [], true,
        ),
      );
      resetGuard = `
        AND EXISTS (
          SELECT 1 FROM forge_credential_reset_requirements AS lifecycle_reset
          WHERE lifecycle_reset.id = ? AND lifecycle_reset.user_id = ?
            AND lifecycle_reset.resolved_at = ? AND lifecycle_reset.resolved_by = ?
        )`;
      resetGuardBindings = [resetRequirement.id, target.id, now, actor.id];
    } else if (
      !resetRequirement &&
      (input.action === "approve" ||
        input.action === "enable" ||
        input.action === "rotate_credential")
    ) {
      resetGuard = `
        AND NOT EXISTS (
          SELECT 1 FROM forge_credential_reset_requirements AS lifecycle_reset
          WHERE lifecycle_reset.user_id = ? AND lifecycle_reset.resolved_at = ''
        )`;
      resetGuardBindings = [target.id];
    }

    if (input.action === "disable" || actualRoleChange) {
      statements.push(
        ...revocationStatements(
          input.database,
          tables,
          preparation,
          now,
          resetGuard,
          resetGuardBindings,
        ),
      );
    }

    const nextStatus =
      input.action === "approve" || input.action === "enable" || input.action === "restore"
        ? "active"
        : input.action === "disable"
          ? "disabled"
          : target.status;
    const replacement = validPreparedCredential(input.credential) ? input.credential : null;
    statements.push(
      input.database
        .prepare(
          `UPDATE forge_users
           SET status = ?, role = ?,
               password_iterations = ?, password_salt = ?, password_hash = ?,
               token_version = token_version + 1, updated_at = ?
           WHERE id = ? AND ${snapshotGuard(preparation)}${resetGuard}`,
        )
        .bind(
          nextStatus,
          input.action === "approve" || input.action === "set_role" ? nextRole : target.role === "site_admin" ? preparation.targetDisplayRole ?? target.role : target.role,
          replacement?.iterations ?? target.password_iterations,
          replacement?.salt ?? target.password_salt,
          replacement?.hash ?? target.password_hash,
          now,
          target.id,
          ...snapshotBindings(preparation),
          ...resetGuardBindings,
        ),
    );
  }

  const finalMutationIndex = statements.length - 1;
  const scope = preparation.tenantScope!;
  requiredChanges.push(finalMutationIndex, finalMutationIndex + 1, finalMutationIndex + 2);
  if (scope) {
    const nextRole = input.action === "approve" || input.action === "set_role" ? input.role ?? preparation.targetDisplayRole ?? asRole(target.role) : preparation.targetDisplayRole ?? asRole(target.role);
    const nextStatus = input.action === "delete" ? "removed" : input.action === "disable" ? "disabled"
      : ["approve", "enable", "restore"].includes(input.action) ? "active" : target.status;
    statements.push(input.database.prepare(`UPDATE account_group_memberships SET role=?,status=?,version=version+1,updated_at=?
      WHERE user_id=? AND account_group_id=? AND version=? AND changes()=1`)
      .bind(canonicalUserRole(nextRole!), nextStatus, now, target.id, scope.accountGroupId, preparation.membershipVersion));
    statements.push(input.database.prepare(`INSERT INTO account_group_audit_events(
      id,account_group_id,actor_user_id,actor_username,actor_platform_role,action,entity_type,entity_id,before_snapshot,after_snapshot,created_at)
      SELECT ?,?,?,?,?,?,'account',?,?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(), scope.accountGroupId, actor.id, actor.username, scope.platformRole, `${input.action}_account`, target.id,
        JSON.stringify({ role: target.role, status: target.status }), JSON.stringify({ role: nextRole, status: nextStatus }), now));
  }
  const invalidation = await prepareTenantUserSummaryInvalidation(input.database, scope, { directUsernames: [target.username] });
  statements.push(
    input.action === "delete"
      ? input.database
          .prepare(`DELETE FROM forge_user_summaries WHERE lower(username) = lower(?)${scope ? " AND account_group_id=?" : ""}`)
          .bind(target.username, ...(scope ? [scope.accountGroupId] : []))
      : invalidation,
  );
  try {
    await runTenantTransaction(input.database, scope, statements, { requiredChanges,
      checks: [tenantTransactionCheck(input.database, snapshotGuard(preparation), ...snapshotBindings(preparation))] });
  } catch (error) {
    if (error instanceof DomainError) return { ok: false, reason: error.status === 409 ? "conflict" : "forbidden" };
    throw error;
  }
  // finalMutationIndex is already checked atomically by requiredChanges.
  return { ok: true, avatarKey: input.action === "delete" ? target.avatar_key : "" };
}

export async function listAccountTombstones(database: D1Database, tenantScope?: TenantScope): Promise<AccountTombstoneEntry[]> {
  if (!tenantScope || (await revalidateTenantScope(database, tenantScope)).effectiveRole !== "owner") throw expectedHttpError("access_denied");
  const result = await database
    .prepare(
      `SELECT id, username_normalized, former_user_id, deleted_at, deleted_by, released_at, released_by
       FROM forge_account_tombstones
       ${tenantScope ? "WHERE EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=former_user_id AND m.account_group_id=?)" : ""}
       ORDER BY deleted_at DESC`,
    )
    .bind(...(tenantScope ? [tenantScope.accountGroupId] : []))
    .all<{
      id: string;
      username_normalized: string;
      former_user_id: string;
      deleted_at: string;
      deleted_by: string;
      released_at: string;
      released_by: string;
    }>();
  return (result.results ?? []).map((row) => ({
    id: row.id,
    username: row.username_normalized,
    formerUserId: row.former_user_id,
    deletedAt: row.deleted_at,
    deletedBy: row.deleted_by,
    releasedAt: row.released_at,
    releasedBy: row.released_by,
  }));
}

export async function releaseAccountTombstone(input: {
  database: D1Database;
  tenantScope?: TenantScope;
  actorUserId: string;
  actorUsername: string;
  actorRole: UserRole;
  username: string;
  now?: string;
}): Promise<boolean> {
  if (input.actorRole !== "owner" || !input.tenantScope) return false;
  if (input.tenantScope) {
    const scope = await revalidateTenantScope(input.database, input.tenantScope);
    if (scope.actorUserId !== input.actorUserId || scope.actorUsername.toLowerCase() !== input.actorUsername.trim().toLowerCase() || scope.effectiveRole !== "owner") return false;
  }
  const normalizedUsername = input.username.trim().toLowerCase();
  const [tables, relationClosure] = await Promise.all([
    existingLifecycleTables(input.database),
    accountRelationClosure(input.database, normalizedUsername),
  ]);
  const releasedAt = input.now ?? new Date().toISOString();
  const ephemeralCleanupGuard = `
    EXISTS (
      SELECT 1 FROM forge_account_tombstones AS t
      WHERE t.username_normalized = ? AND t.released_at = ''
        AND EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id = t.former_user_id AND m.account_group_id = ?)
    )
    AND EXISTS (
      SELECT 1 FROM forge_users a
      WHERE a.id = ? AND lower(a.username) = lower(?) AND a.role IN ('owner','site_admin') AND a.status = 'active'
        AND a.token_version = ?
        AND (a.platform_role = 'platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m
          WHERE m.user_id = a.id AND m.account_group_id = ? AND m.role = 'owner' AND m.status = 'active'))
    )
    AND NOT EXISTS (
      SELECT 1 FROM forge_users u
      WHERE lower(u.username) = ? AND u.status <> 'deleted'
    )`;
  const ephemeralGuardBindings = [
    normalizedUsername,
    input.tenantScope.accountGroupId,
    input.actorUserId,
    input.actorUsername.trim(),
    input.tenantScope.actorTokenVersion,
    input.tenantScope.accountGroupId,
    normalizedUsername,
  ];
  const statements: D1PreparedStatement[] = [];
  for (const table of ["forge_performance_metrics", "forge_continuity_sessions"] as const) {
    if (tables.has(table)) {
      statements.push(
        input.database
          .prepare(`DELETE FROM ${quoteIdentifier(table)} WHERE lower(username) = ? AND account_group_id = ? AND ${ephemeralCleanupGuard}`)
          .bind(normalizedUsername, input.tenantScope.accountGroupId, ...ephemeralGuardBindings),
      );
    }
  }
  if (tables.has("project_notifications")) {
    statements.push(
      input.database
        .prepare(`DELETE FROM "project_notifications" WHERE lower(recipient_username) = ? AND account_group_id = ? AND ${ephemeralCleanupGuard}`)
        .bind(normalizedUsername, input.tenantScope.accountGroupId, ...ephemeralGuardBindings),
    );
  }
  const updateIndex = statements.length;
  statements.push(
    input.database.prepare(
      `UPDATE forge_account_tombstones
       SET released_at = ?, released_by = ?
       WHERE username_normalized = ? AND released_at = ''
         AND EXISTS (
           SELECT 1 FROM forge_users
           WHERE id = ? AND lower(username) = lower(?) AND role IN ('owner','site_admin') AND status = 'active'
         )
         AND NOT EXISTS (
           SELECT 1 FROM forge_users
           WHERE lower(username) = ? AND status <> 'deleted'
         )
       AND ${relationClosure.sql}${input.tenantScope ? `
       AND EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=forge_account_tombstones.former_user_id AND m.account_group_id=?)
       AND EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')
       AND EXISTS(SELECT 1 FROM forge_users a WHERE a.id=? AND a.token_version=? AND a.status='active'
         AND (a.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m
           WHERE m.user_id=a.id AND m.account_group_id=? AND m.role='owner' AND m.status='active')))` : ""}`,
    )
    .bind(
      releasedAt,
      input.actorUserId,
      normalizedUsername,
      input.actorUserId,
      input.actorUsername.trim(),
      normalizedUsername,
      ...relationClosure.bindings,
      ...(input.tenantScope ? [input.tenantScope.accountGroupId, input.tenantScope.accountGroupId,
        input.actorUserId, input.tenantScope.actorTokenVersion, input.tenantScope.accountGroupId] : []),
    ),
  );
  const auditIndex = statements.length;
  statements.push(
    input.database.prepare(`INSERT INTO account_group_audit_events(
      id,account_group_id,actor_user_id,actor_username,actor_platform_role,action,entity_type,entity_id,before_snapshot,after_snapshot,created_at)
      SELECT ?,?,?,?,?,'release_username','account_tombstone',?,'{}','{}',? WHERE changes()=1`)
      .bind(crypto.randomUUID(), input.tenantScope.accountGroupId, input.actorUserId, input.actorUsername,
        input.tenantScope.platformRole, normalizedUsername, releasedAt),
    input.database
      .prepare(`DELETE FROM forge_user_summaries
        WHERE lower(username) = ? AND changes() = 1 AND account_group_id=?`)
      .bind(normalizedUsername, input.tenantScope.accountGroupId),
  );
  try {
    const results = await runTenantTransaction(input.database, input.tenantScope, statements, {
      requiredChanges: [updateIndex, auditIndex],
    });
    return Number(results[updateIndex]?.meta.changes) === 1;
  } catch (error) {
    if (error instanceof DomainError && error.status === 409) {
      const stillReserved = await input.database
        .prepare(`SELECT 1 AS reserved FROM forge_account_tombstones AS t
          WHERE t.username_normalized = ? AND t.released_at = ''
            AND EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id = t.former_user_id AND m.account_group_id = ?)
            AND NOT (${relationClosure.sql})`)
        .bind(normalizedUsername, input.tenantScope.accountGroupId, ...relationClosure.bindings)
        .first<{ reserved: number }>();
      if (stillReserved) {
        throw new DomainError({
          code: "ACCOUNT_TOMBSTONE_RELATIONS_REMAIN",
          status: 409,
          publicMessage: "该用户名仍存在未清理的业务关联记录，暂不可释放。",
          reasonCode: "account_tombstone_relations_remain",
        });
      }
    }
    throw error;
  }
}
