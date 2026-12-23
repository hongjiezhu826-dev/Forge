import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import { expectedHttpError, unexpectedDomainError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import type { QualificationSession, QualificationWorkspaceRow } from "./types";

export function getD1() {
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw unexpectedDomainError();
  return database;
}

export async function scopedDatabase(session: QualificationSession) {
  const scope = requireTenantScope(session);
  if (scope.actorUserId !== session.userId || scope.actorUsername.toLowerCase() !== session.username.toLowerCase()) throw expectedHttpError("access_denied");
  if (!hasQualificationOwnerAuthority(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const database = getD1();
  await revalidateTenantScope(database, scope);
  return { database, scope, key: QUALIFICATION_SHARED_WORKSPACE_KEY };
}

export async function rowFor(database: D1Database, scope: TenantScope, username: string) {
  return database
    .prepare("SELECT username, payload, version, updated_at FROM qualification_workspaces WHERE account_group_id=? AND username = ?")
    .bind(scope.accountGroupId, username)
    .first<QualificationWorkspaceRow>();
}

export function latestTimestamp(value: string | undefined) {
  const timestamp = Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export class QualificationWorkspaceConflictError extends Error {
  constructor() {
    super("任职资格数据已被其他操作更新，请刷新后重试。");
    this.name = "QualificationWorkspaceConflictError";
  }
}
