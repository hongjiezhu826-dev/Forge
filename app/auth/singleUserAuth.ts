import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "cloudflare:workers";

import type { CredentialFailureReason } from "../../lib/server/authErrors";
import { requestCorrelationId } from "../../lib/server/httpErrors";
import {
  applyAccountLifecycleAction,
  inspectAccountLifecycleAction,
  listAccountTombstones as listLifecycleAccountTombstones,
  prepareCredential,
  registerAccountApplication,
  releaseAccountTombstone as releaseLifecycleAccountTombstone,
  type AccountLifecycleAction,
} from "../../db/accountLifecycle";
import { getRuntimeEnv } from "../runtimeEnv";
import { accountRoleForDisplay, canonicalUserRole, hasOwnerPermissions, isActiveUserRole, type UserRole } from "./roles";
import { readAccountGroupPrincipal, revalidateTenantScope, requireTenantScope } from "./accountGroupContext";
import { resolveSingleEnterpriseContext as resolveAccountGroupContext } from "./singleEnterpriseContext";
import { assertAccountGroupRequest } from "./accountGroupRequest";
import type { AccountGroupContext, PlatformRole, TenantScope } from "../../db/accountGroupTypes";

export { hasOwnerPermissions };
export type { UserRole };

export const AUTH_COOKIE_NAME = "forge_hr_session";
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

const PBKDF2_ALGORITHM = "SHA-256";

type SessionPayload = {
  userId?: string;
  username: string;
  tokenVersion?: number;
  expiresAt: number;
  accountGroupId?: string | null;
};

type ConfiguredUser = {
  username: string;
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
};

type UserAccountRow = {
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
  reset_required?: number;
};

export type AuthenticatedUser = {
  userId: string;
  username: string;
  role: UserRole;
  displayRole?: UserRole;
  displayName: string;
  avatarKey: string;
  tokenVersion: number;
  platformRole?: PlatformRole;
  accountGroup?: AccountGroupContext;
};

export type CredentialCheck =
  | { ok: true; account: AuthenticatedUser }
  | { ok: false; reason: CredentialFailureReason };

export type UserDirectoryEntry = Pick<
  AuthenticatedUser,
  "userId" | "username" | "role" | "displayName" | "avatarKey"
>;

export type AccountStatus = "pending" | "active" | "disabled" | "deleted";

export type AccountManagementEntry = UserDirectoryEntry & {
  status: AccountStatus;
  resetRequired: boolean;
  createdAt: string;
  updatedAt: string;
};

const CREATE_USERS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS forge_users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    avatar_key TEXT NOT NULL DEFAULT '',
    password_iterations INTEGER NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`;

const CREATE_USERS_USERNAME_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS forge_users_username_idx
  ON forge_users (username)
`;

let accountInitializationPromise: Promise<void> | undefined;

function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

async function ensureAccountStore() {
  const db = getD1();
  if (!db) return null;
  if (!accountInitializationPromise) {
    accountInitializationPromise = db
      .batch([
        db.prepare(CREATE_USERS_TABLE_SQL),
        db.prepare(CREATE_USERS_USERNAME_INDEX_SQL),
      ])
      .then(() => undefined)
      .catch((error: unknown) => {
        accountInitializationPromise = undefined;
        throw error;
      });
  }
  await accountInitializationPromise;
  return db;
}

function normalizeRole(value: string): UserRole {
  return isActiveUserRole(value) ? value : "member";
}

function fromAccountRow(row: UserAccountRow): AuthenticatedUser {
  return {
    userId: row.id,
    username: row.username,
    role: normalizeRole(row.role),
    displayName: row.display_name || row.username,
    avatarKey: row.avatar_key,
    tokenVersion: Number(row.token_version) || 1,
  };
}

async function findAccount(username: string) {
  const db = await ensureAccountStore();
  if (!db) return null;
  const row = await db
    .prepare(
      `SELECT id, username, role, display_name, avatar_key,
              password_iterations, password_salt, password_hash,
              token_version, status, created_at, updated_at,
              EXISTS (
                SELECT 1 FROM forge_credential_reset_requirements reset
                WHERE reset.user_id = forge_users.id AND reset.resolved_at = ''
              ) AS reset_required
       FROM forge_users
       WHERE lower(username) = lower(?)`,
    )
    .bind(username.trim())
    .first<UserAccountRow>();
  return row ?? null;
}

async function ensureConfiguredAccount(user: ConfiguredUser) {
  const existing = await findAccount(user.username);
  if (existing) return existing;
  const db = await ensureAccountStore();
  if (!db) return null;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO forge_users (
        id, username, role, display_name, avatar_key,
        password_iterations, password_salt, password_hash,
        token_version, status, created_at, updated_at
      )
      SELECT ?, ?, ?, ?, '', ?, ?, ?, 1, 'active', ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM forge_account_tombstones
        WHERE username_normalized = lower(?)
      )
      ON CONFLICT DO NOTHING`,
    )
    .bind(
      id,
      user.username,
      roleForUsername(user.username),
      user.username,
      user.iterations,
      bytesToHex(user.salt),
      bytesToHex(user.hash),
      now,
      now,
      user.username,
    )
    .run();
  return findAccount(user.username);
}

function configuredNames(value: string | undefined, fallback: string[]) {
  const parsed = value
    ?.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return parsed?.length ? parsed : fallback;
}

export function roleForUsername(username: string): UserRole {
  const normalized = username.trim().toLowerCase();
  const owners = configuredNames(getRuntimeEnv("FORGE_AUTH_OWNERS"), []);
  const hrvps = configuredNames(getRuntimeEnv("FORGE_AUTH_HRVPS"), []);
  const admins = configuredNames(getRuntimeEnv("FORGE_AUTH_ADMINS"), []);
  const visitors = configuredNames(getRuntimeEnv("FORGE_AUTH_VISITORS"), ["visitor"]);
  if (owners.includes(normalized)) return "owner";
  if (hrvps.includes(normalized)) return "hrvp";
  if (admins.includes(normalized)) return "admin";
  if (visitors.includes(normalized)) return "visitor";
  return "member";
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(value: string) {
  if (!/^[0-9a-f]+$/i.test(value) || value.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function toBase64Url(value: Uint8Array) {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "=",
    );
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  iterations: number,
) {
  const key = await crypto.subtle.importKey(
    "raw",
    exactArrayBuffer(new TextEncoder().encode(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: PBKDF2_ALGORITHM,
      salt: exactArrayBuffer(salt),
      iterations,
    },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function parseConfiguredUser(username: unknown, credential: unknown) {
  if (
    typeof username !== "string" ||
    typeof credential !== "string" ||
    !username.trim() ||
    !credential.trim()
  ) {
    return null;
  }

  const sessionSecret = getRuntimeEnv("FORGE_AUTH_SESSION_SECRET")?.trim();
  const [version, iterationText, saltHex, hashHex] = credential.trim().split("$");
  const iterations = Number(iterationText);
  const salt = hexToBytes(saltHex ?? "");
  const hash = hexToBytes(hashHex ?? "");
  if (
    !sessionSecret ||
    version !== "v1" ||
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 100_000 ||
    !salt ||
    salt.length < 16 ||
    !hash ||
    hash.length !== 32
  ) {
    return null;
  }

  return {
    username: username.trim(),
    iterations,
    salt,
    hash,
  } satisfies ConfiguredUser;
}

function configuredAuth() {
  const sessionSecret = getRuntimeEnv("FORGE_AUTH_SESSION_SECRET")?.trim();
  if (!sessionSecret) return null;

  const users: ConfiguredUser[] = [];
  const encodedUsers = getRuntimeEnv("FORGE_AUTH_USERS_B64")?.trim();
  let configuredUsers = getRuntimeEnv("FORGE_AUTH_USERS")?.trim();
  if (encodedUsers) {
    const decodedUsers = fromBase64Url(encodedUsers);
    if (!decodedUsers) return null;
    configuredUsers = new TextDecoder().decode(decodedUsers).trim();
  }
  if (configuredUsers) {
    try {
      const parsed = JSON.parse(configuredUsers) as unknown;
      if (!Array.isArray(parsed)) return null;
      for (const entry of parsed) {
        if (
          typeof entry !== "object" ||
          entry === null ||
          Array.isArray(entry)
        ) {
          return null;
        }
        const user = parseConfiguredUser(
          (entry as Record<string, unknown>).username,
          (entry as Record<string, unknown>).credential,
        );
        if (
          !user ||
          users.some(
            (item) => item.username.toLowerCase() === user.username.toLowerCase(),
          )
        ) {
          return null;
        }
        users.push(user);
      }
    } catch {
      return null;
    }
  } else {
    const user = parseConfiguredUser(
      getRuntimeEnv("FORGE_AUTH_USERNAME"),
      getRuntimeEnv("FORGE_AUTH_CREDENTIAL"),
    );
    if (user) users.push(user);
  }

  if (!users.length) return null;
  return { users, sessionSecret };
}

export function singleUserAuthConfigured() {
  return Boolean(configuredAuth());
}

export async function verifySingleUserCredentialState(
  username: string,
  password: string,
): Promise<CredentialCheck> {
  const configured = configuredAuth();
  if (!configured) return { ok: false, reason: "storage" };
  const normalizedUsername = username.trim();
  const matchedUser = configured.users.find(
    (item) => item.username.toLowerCase() === normalizedUsername.toLowerCase(),
  );
  const comparisonUser = matchedUser ?? configured.users[0];
  const performComparisonWork = () => derivePasswordHash(
    password,
    comparisonUser.salt,
    comparisonUser.iterations,
  );

  let stored: UserAccountRow | null;
  try {
    const database = await ensureAccountStore();
    if (!database) {
      await performComparisonWork();
      return { ok: false, reason: "storage" };
    }
    stored = await findAccount(normalizedUsername);
  } catch {
    try {
      await performComparisonWork();
    } catch {
      // The public result remains an operational failure if comparison work is unavailable.
    }
    return { ok: false, reason: "storage" };
  }

  if (stored) {
    if (stored.reset_required) {
      try {
        await performComparisonWork();
      } catch {
        return { ok: false, reason: "storage" };
      }
      return { ok: false, reason: "invalid" };
    }
    if (
      stored.status === "pending" ||
      stored.status === "disabled" ||
      stored.status === "deleted"
    ) {
      try {
        await performComparisonWork();
      } catch {
        return { ok: false, reason: "storage" };
      }
      return { ok: false, reason: stored.status };
    }
    if (stored.status !== "active") {
      try {
        await performComparisonWork();
      } catch {
        // Preserve the same operational result for corrupt state and crypto failure.
      }
      return { ok: false, reason: "storage" };
    }
    const salt = hexToBytes(stored.password_salt);
    const hash = hexToBytes(stored.password_hash);
    if (
      !salt ||
      salt.length < 16 ||
      !hash ||
      hash.length !== 32 ||
      !Number.isInteger(stored.password_iterations) ||
      stored.password_iterations !== 100_000
    ) {
      try {
        await performComparisonWork();
      } catch {
        // Preserve the same operational result for corrupt state and crypto failure.
      }
      return { ok: false, reason: "storage" };
    }
    try {
      const candidateHash = await derivePasswordHash(
        password,
        salt,
        stored.password_iterations,
      );
      return constantTimeEqual(candidateHash, hash)
        ? { ok: true, account: fromAccountRow(stored) }
        : { ok: false, reason: "invalid" };
    } catch {
      return { ok: false, reason: "storage" };
    }
  }

  let candidateHash: Uint8Array;
  try {
    candidateHash = await performComparisonWork();
  } catch {
    return { ok: false, reason: "storage" };
  }
  const verified =
    Boolean(matchedUser) &&
    constantTimeEqual(candidateHash, comparisonUser.hash);
  if (verified && matchedUser) {
    try {
      const account = await ensureConfiguredAccount(matchedUser);
      if (!account) return { ok: false, reason: "storage" };
      if (account.reset_required) {
        return { ok: false, reason: "invalid" };
      }
      if (account.status === "active") {
        return { ok: true, account: fromAccountRow(account) };
      }
      if (
        account.status === "pending" ||
        account.status === "disabled" ||
        account.status === "deleted"
      ) {
        return { ok: false, reason: account.status };
      }
      return { ok: false, reason: "storage" };
    } catch {
      return { ok: false, reason: "storage" };
    }
  }
  return { ok: false, reason: "invalid" };
}

export async function verifySingleUserCredentials(
  username: string,
  password: string,
) {
  return (await verifySingleUserCredentialState(username, password)).ok;
}

async function sessionSignature(payload: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return new Uint8Array(signature);
}

export async function createSingleUserSessionToken(
  username: string,
  expectedAccount: Pick<AuthenticatedUser, "userId" | "tokenVersion">,
  selectedAccountGroupId?: string | null,
) {
  const configured = configuredAuth();
  if (!configured) {
    throw new Error("Authentication is not configured");
  }
  const matchedUser = configured.users.find(
    (item) => item.username.toLowerCase() === username.trim().toLowerCase(),
  );
  const account =
    (await findAccount(username)) ??
    (matchedUser ? await ensureConfiguredAccount(matchedUser) : null);
  if (!account || account.status !== "active") {
    throw new Error("Account is not active");
  }
  if (account.reset_required) {
    throw new Error("Account credential reset is unresolved");
  }
  if (
    (account.id !== expectedAccount.userId ||
      account.token_version !== expectedAccount.tokenVersion)
  ) {
    throw new Error("Account changed after credential verification");
  }
  const database = getD1();
  if (!database) throw new Error("Account storage unavailable");
  const accountGroup = await resolveAccountGroupContext(database,
    { userId: account.id, username: account.username }, selectedAccountGroupId);
  const payload: SessionPayload = {
    userId: account.id,
    username: account.username,
    tokenVersion: account.token_version,
    expiresAt: Date.now() + AUTH_COOKIE_MAX_AGE * 1000,
    accountGroupId: accountGroup?.accountGroupId ?? null,
  };
  const encodedPayload = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const signature = await sessionSignature(
    encodedPayload,
    configured.sessionSecret,
  );
  return `${encodedPayload}.${toBase64Url(signature)}`;
}

export async function verifySingleUserSessionToken(token?: string | null): Promise<(AuthenticatedUser & {
  platformRole: PlatformRole;
  accountGroup: AccountGroupContext;
}) | null> {
  const configured = configuredAuth();
  if (!configured || !token) return null;
  const [encodedPayload, encodedSignature, ...rest] = token.split(".");
  if (!encodedPayload || !encodedSignature || rest.length) return null;

  const suppliedSignature = fromBase64Url(encodedSignature);
  if (!suppliedSignature) return null;
  const expectedSignature = await sessionSignature(
    encodedPayload,
    configured.sessionSecret,
  );
  if (!constantTimeEqual(suppliedSignature, expectedSignature)) return null;

  const payloadBytes = fromBase64Url(encodedPayload);
  if (!payloadBytes) return null;
  try {
    const payload = JSON.parse(
      new TextDecoder().decode(payloadBytes),
    ) as SessionPayload;
    const configuredUser = configured.users.find(
      (item) =>
        item.username.toLowerCase() === payload.username?.toLowerCase(),
    );
    if (!Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) {
      return null;
    }
    const account =
      (await findAccount(payload.username)) ??
      (configuredUser ? await ensureConfiguredAccount(configuredUser) : null);
    if (account) {
      if (
        !payload.userId ||
        payload.userId !== account.id ||
        account.reset_required ||
        account.status !== "active" ||
        (payload.tokenVersion === undefined
          ? account.token_version !== 1
          : payload.tokenVersion !== account.token_version)
      ) {
        return null;
      }
      const database = getD1();
      if (!database || (payload.accountGroupId != null && typeof payload.accountGroupId !== "string")) return null;
      const actor = { userId: account.id, username: account.username, tokenVersion: account.token_version };
      const principal = await readAccountGroupPrincipal(database, actor);
      const accountGroup = await resolveAccountGroupContext(database, actor, payload.accountGroupId);
      const role = accountGroup?.effectiveRole ?? "visitor";
      return { ...fromAccountRow(account),
        platformRole: principal.platform_role as PlatformRole, accountGroup,
        role, displayRole: accountRoleForDisplay(role, normalizeRole(account.role)),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeStatus(value: string): AccountStatus | null {
  if (
    value === "pending" ||
    value === "active" ||
    value === "disabled" ||
    value === "deleted"
  ) {
    return value;
  }
  return null;
}

function toManagementEntry(row: UserAccountRow): AccountManagementEntry {
  const status = normalizeStatus(row.status);
  if (!status) throw new Error("Invalid account status");
  return {
    ...fromAccountRow(row),
    status,
    resetRequired: Boolean(row.reset_required),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getUserAccountStatus(username: string) {
  const account = await findAccount(username);
  return account ? normalizeStatus(account.status) : null;
}

export async function registerUserApplication({
  username,
  displayName,
  password,
}: {
  username: string;
  displayName: string;
  password: string;
}) {
  const normalizedUsername = username.trim();
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(normalizedUsername)) {
    return { ok: false as const, reason: "username" as const };
  }
  if (password.length < 8 || password.length > 128) {
    return { ok: false as const, reason: "password" as const };
  }
  let db: D1Database | null;
  try {
    db = await ensureAccountStore();
    if (!db) return { ok: false as const, reason: "storage" as const };
  } catch {
    return { ok: false as const, reason: "storage" as const };
  }
  let credential;
  try {
    credential = await prepareCredential(password);
  } catch {
    return { ok: false as const, reason: "storage" as const };
  }
  const result = await registerAccountApplication({
    database: db,
    enrollExampleTenant: true,
    username: normalizedUsername,
    displayName,
    passwordIterations: credential.iterations,
    passwordSalt: credential.salt,
    passwordHash: credential.hash,
  });
  return result.ok
    ? { ok: true as const }
    : result.reason === "storage"
      ? { ok: false as const, reason: "storage" as const }
      : { ok: false as const, reason: "exists" as const };
}

export async function listManagedAccounts(session: AuthenticatedUser) {
  const configured = configuredAuth();
  if (configured) {
    await Promise.all(
      configured.users.map((user) => ensureConfiguredAccount(user)),
    );
  }
  const db = await ensureAccountStore();
  if (!db) return [] satisfies AccountManagementEntry[];
  const scope = await revalidateTenantScope(db, requireTenantScope(session));
  const result = await db
    .prepare(
      `SELECT id, username,
              (SELECT CASE WHEN m.role='owner' AND forge_users.role='site_admin' THEN 'site_admin' ELSE m.role END
                FROM account_group_memberships m WHERE m.user_id=forge_users.id AND m.account_group_id=? AND m.status<>'removed') AS role,
              display_name, avatar_key,
              password_iterations, password_salt, password_hash,
              token_version, status, created_at, updated_at,
              EXISTS (
                SELECT 1 FROM forge_credential_reset_requirements reset
                WHERE reset.user_id = forge_users.id AND reset.resolved_at = ''
              ) AS reset_required
       FROM forge_users
       WHERE status IN ('pending', 'active', 'disabled')
         AND EXISTS(SELECT 1 FROM account_group_memberships m
           WHERE m.user_id=forge_users.id AND m.account_group_id=? AND m.status<>'removed')
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
                created_at DESC`,
    )
    .bind(scope.accountGroupId, scope.accountGroupId).all<UserAccountRow>();
  return (result.results ?? []).map(toManagementEntry);
}

export async function updateManagedAccount({
  tenantScope,
  actorUserId,
  actorUsername,
  actorRole,
  username,
  action,
  role,
  newPassword,
}: {
  tenantScope: TenantScope;
  actorUserId?: string;
  actorUsername: string;
  actorRole?: UserRole;
  username: string;
  action: AccountLifecycleAction;
  role?: UserRole;
  newPassword?: string;
}) {
  try {
    const db = await ensureAccountStore();
    if (!db) {
      return { ok: false as const, reason: "storage" as const };
    }
    const hasActorUserId = actorUserId !== undefined;
    const hasActorRole = actorRole !== undefined;
    if (hasActorUserId !== hasActorRole) {
      return { ok: false as const, reason: "forbidden" as const };
    }
    let canonicalActorUserId: string;
    let canonicalActorRole: UserRole;
    if (!hasActorUserId && !hasActorRole) {
      const actor = await findAccount(actorUsername);
      if (!actor || actor.reset_required) {
        return { ok: false as const, reason: "forbidden" as const };
      }
      canonicalActorUserId = actor.id;
      canonicalActorRole = canonicalUserRole(normalizeRole(actor.role));
    } else if (actorUserId !== undefined && actorRole !== undefined) {
      canonicalActorUserId = actorUserId;
      canonicalActorRole = actorRole;
    } else {
      return { ok: false as const, reason: "forbidden" as const };
    }
    const input = {
      database: db,
      tenantScope,
      actorUserId: canonicalActorUserId,
      actorUsername,
      actorRole: canonicalActorRole,
      targetUsername: username,
      action,
      role,
    };
    const inspected = await inspectAccountLifecycleAction(input);
    if (!inspected.ok) return inspected;

    let credential;
    if (inspected.credentialPolicy === "required") {
      if (!newPassword) {
        return { ok: false as const, reason: "replacement_required" as const };
      }
      try {
        credential = await prepareCredential(newPassword);
      } catch {
        return { ok: false as const, reason: "replacement_required" as const };
      }
    } else if (newPassword !== undefined) {
      return { ok: false as const, reason: "replacement_not_allowed" as const };
    }

    return await applyAccountLifecycleAction({ ...input, credential });
  } catch {
    return { ok: false as const, reason: "storage" as const };
  }
}

export async function listAccountTombstones(session: AuthenticatedUser) {
  const database = await ensureAccountStore();
  return database ? listLifecycleAccountTombstones(database, requireTenantScope(session)) : [];
}

export async function releaseAccountTombstone({
  tenantScope,
  actorUserId,
  actorUsername,
  actorRole,
  username,
}: {
  tenantScope: TenantScope;
  actorUserId: string;
  actorUsername: string;
  actorRole: UserRole;
  username: string;
}) {
  const database = await ensureAccountStore();
  if (!database) throw new Error("Account store unavailable");
  return releaseLifecycleAccountTombstone({
    database,
    tenantScope,
    actorUserId,
    actorUsername,
    actorRole,
    username,
  });
}

export async function getUserAccount(username: string) {
  const account = await findAccount(username);
  return account ? fromAccountRow(account) : null;
}

export async function getActiveUserAccount(username: string) {
  const account = await findAccount(username);
  return account?.status === "active" && !account.reset_required
    ? fromAccountRow(account)
    : null;
}

export async function listActiveUserDirectory() {
  const configured = configuredAuth();
  if (!configured) return [] satisfies UserDirectoryEntry[];
  await Promise.all(
    configured.users.map((user) => ensureConfiguredAccount(user)),
  );
  const db = await ensureAccountStore();
  if (!db) {
    return configured.users.map((user) => ({
      userId: user.username.toLowerCase(),
      username: user.username,
      role: roleForUsername(user.username),
      displayName: user.username,
      avatarKey: "",
    })) satisfies UserDirectoryEntry[];
  }
  const result = await db
    .prepare(
      `SELECT id, username, role, display_name, avatar_key,
              password_iterations, password_salt, password_hash,
              token_version, status, created_at, updated_at
       FROM forge_users
       WHERE status = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM forge_credential_reset_requirements reset
           WHERE reset.user_id = forge_users.id AND reset.resolved_at = ''
         )
       ORDER BY lower(display_name) ASC, lower(username) ASC`,
    )
    .all<UserAccountRow>();
  return (result.results ?? []).map(fromAccountRow);
}

export async function updateUserProfile({
  username,
  displayName,
}: {
  username: string;
  displayName: string;
}) {
  const db = await ensureAccountStore();
  if (!db) return null;
  await db
    .prepare(
      `UPDATE forge_users
       SET display_name = ?, updated_at = ?
       WHERE lower(username) = lower(?) AND status = 'active'`,
    )
    .bind(displayName.trim().slice(0, 60), new Date().toISOString(), username)
    .run();
  return getUserAccount(username);
}

export async function updateUserAvatar({
  userId,
  username,
  avatarKey,
  expectedAvatarKey,
}: {
  userId: string;
  username: string;
  avatarKey: string;
  expectedAvatarKey: string;
}) {
  const db = await ensureAccountStore();
  if (!db) return null;
  const result = await db
    .prepare(
      `UPDATE forge_users
       SET avatar_key = ?, updated_at = ?
       WHERE id = ?
         AND lower(username) = lower(?)
         AND status = 'active'
         AND avatar_key = ? RETURNING id`,
    )
    .bind(
      avatarKey,
      new Date().toISOString(),
      userId,
      username,
      expectedAvatarKey,
    )
    .all();
  return result.results.length === 1 ? { avatarKey } : null;
}

export async function changeUserPassword({
  username,
  currentPassword,
  newPassword,
}: {
  username: string;
  currentPassword: string;
  newPassword: string;
}) {
  let db: D1Database | null;
  let account: UserAccountRow | null;
  try {
    db = await ensureAccountStore();
    account = await findAccount(username);
  } catch {
    return { ok: false as const, reason: "storage" as const };
  }
  if (!db || !account) {
    return { ok: false as const, reason: "storage" as const };
  }
  if (!(await verifySingleUserCredentials(username, currentPassword))) {
    return { ok: false as const, reason: "current_password" as const };
  }
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 100_000;
    const hash = await derivePasswordHash(newPassword, salt, iterations);
    const saltHex = bytesToHex(salt);
    const hashHex = bytesToHex(hash);
    const updated = await db
      .prepare(
        `UPDATE forge_users
         SET password_iterations = ?, password_salt = ?, password_hash = ?,
             token_version = token_version + 1, updated_at = ?
         WHERE id = ? AND status = 'active'
           AND token_version = ?
           AND password_iterations = ?
           AND password_salt = ?
           AND password_hash = ?
         RETURNING id, username, role, display_name, avatar_key,
                   password_iterations, password_salt, password_hash,
                   token_version, status, created_at, updated_at`,
      )
      .bind(
        iterations,
        saltHex,
        hashHex,
        new Date().toISOString(),
        account.id,
        account.token_version,
        account.password_iterations,
        account.password_salt,
        account.password_hash,
      )
      .first<UserAccountRow>();
    if (!updated) {
      return { ok: false as const, reason: "current_password" as const };
    }
    return updated.id === account.id &&
      updated.status === "active" &&
      updated.token_version === account.token_version + 1 &&
      updated.password_iterations === iterations &&
      updated.password_salt === saltHex &&
      updated.password_hash === hashHex
      ? { ok: true as const, account: fromAccountRow(updated) }
      : { ok: false as const, reason: "storage" as const };
  } catch {
    return { ok: false as const, reason: "storage" as const };
  }
}

export async function isAuthenticatedRequest(request: NextRequest) {
  return Boolean(await getAuthenticatedUserFromRequest(request));
}

export async function getAuthenticatedUserFromRequest(request: NextRequest) {
  const session = await verifySingleUserSessionToken(
    request.cookies.get(AUTH_COOKIE_NAME)?.value,
  );
  if (!session) return null;
  const pathname = new URL(request.url).pathname;
  const personal = pathname.startsWith("/api/auth/")
    || pathname === "/api/profile" || pathname.startsWith("/api/profile/");
  if (session.platformRole === "platform_owner" && !session.accountGroup) {
    if (!personal) return null;
  }
  if (!personal && session.accountGroup) assertAccountGroupRequest(request, session.accountGroup);
  return session;
}

export async function requireSingleUser(returnTo: string) {
  const cookieStore = await cookies();
  const session = await verifySingleUserSessionToken(
    cookieStore.get(AUTH_COOKIE_NAME)?.value,
  );
  if (!session) {
    const safeReturnTo =
      returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
    redirect(`/login?returnTo=${encodeURIComponent(safeReturnTo)}`);
  }
  if (session.platformRole === "platform_owner" && !session.accountGroup && returnTo !== "/profile") {
    redirect("/profile");
  }
  return session;
}

export function unauthorizedResponse(request?: Request) {
  const requestId = request ? requestCorrelationId(request) : crypto.randomUUID();
  return Response.json(
    { code: "AUTH_REQUIRED", error: "请先登录后再使用此功能。", requestId },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export function credentialForEnvironment(
  iterations: number,
  salt: Uint8Array,
  hash: Uint8Array,
) {
  return `v1$${iterations}$${bytesToHex(salt)}$${bytesToHex(hash)}`;
}
