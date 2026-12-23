import { hasOwnerPermissions } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { canManageCompensationModels } from "./approvalTargets";
import { projectPermission } from "./operationWorkItems";

export type ImportDestination = "knowledge" | "project-actions" | "risk-actions" | "compensation";
export type ImportTarget = { destination: ImportDestination; targetId: string; projectId: string; sql: string; bindings: unknown[] };
export function importTargetDenied() {
  return new DomainError({ code: "IMPORT_TARGET_DENIED", status: 403, publicMessage: "无法导入到指定目标。", reasonCode: "import_target_denied" });
}

/** Canonical target and live permissions; the returned predicate is checked again inside the write transaction. */
export async function resolveImportTarget(db: D1Database, scope: TenantScope, destination: string, targetId: string, management = false): Promise<ImportTarget> {
  if (destination === "compensation") throw new DomainError({ code: "MODULE_REMOVED", status: 410,
    publicMessage: "该模块已移除。", reasonCode: "module_removed" });
  if (!["knowledge", "project-actions", "risk-actions", "compensation"].includes(destination) || (destination === "knowledge" && targetId)) {
    throw expectedHttpError("invalid_request");
  }
  if (scope.effectiveRole === "visitor") throw importTargetDenied();
  if (destination === "knowledge") return { destination, targetId: "", projectId: "", sql: "1=1", bindings: [] };
  if (!targetId) throw importTargetDenied();
  if (destination === "project-actions" || destination === "risk-actions") {
    const access = projectPermission(scope, management);
    const row = await db.prepare(`SELECT p.version,p.updated_at FROM project_hubs p WHERE p.id=? AND ${access.sql}`)
      .bind(targetId, ...access.bindings).first<{ version: number; updated_at: string }>();
    if (!row) throw importTargetDenied();
    return { destination, targetId, projectId: targetId,
      sql: `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql} AND p.version=? AND p.updated_at=?)`,
      bindings: [targetId, ...access.bindings, row.version, row.updated_at] };
  }
  throw expectedHttpError("invalid_request");
}

/** Read-only resolution for stored import history; this is never an active import destination. */
async function compensationImportHistoryTarget(db: D1Database, scope: TenantScope, targetId: string): Promise<ImportTarget> {
  if (scope.effectiveRole === "visitor") throw importTargetDenied();
  const predicate = `c.account_group_id=? AND c.id=? AND c.status<>'archived' AND ?=1
    AND (?=1 OR lower(c.username)=lower(?) OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=c.account_group_id
      AND m.project_id=c.project_id AND lower(m.username)=lower(?) AND m.status='active'))
    AND (c.project_id='' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=c.account_group_id AND p.id=c.project_id AND p.deleted_at=''))`;
  const bindings = [scope.accountGroupId, targetId, canManageCompensationModels(scope.effectiveRole) ? 1 : 0,
    hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.actorUsername];
  const row = await db.prepare(`SELECT c.project_id,c.version,c.updated_at,c.username,c.status FROM compensation_models c WHERE ${predicate}`)
    .bind(...bindings).first<{ project_id: string; version: number; updated_at: string; username: string; status: string }>();
  if (!row) throw importTargetDenied();
  return { destination: "compensation", targetId, projectId: row.project_id,
    sql: `EXISTS(SELECT 1 FROM compensation_models c WHERE ${predicate} AND c.project_id=? AND c.version=? AND c.updated_at=? AND c.username=? AND c.status=?)`,
    bindings: [...bindings, row.project_id, row.version, row.updated_at, row.username, row.status] };
}

export async function loadReadableImport(db: D1Database, scope: TenantScope, id: string) {
  const row = await db.prepare(`SELECT * FROM forge_import_batches WHERE account_group_id=? AND id=? AND (?=1 OR lower(username)=lower(?))`)
    .bind(scope.accountGroupId, id, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername).first<Record<string, unknown>>();
  if (!row) throw importTargetDenied();
  const target = row.destination === "compensation"
    ? await compensationImportHistoryTarget(db, scope, String(row.target_id))
    : await resolveImportTarget(db, scope, String(row.destination), String(row.target_id));
  return { row, target };
}

export async function readableImportIds(db: D1Database, scope: TenantScope, ids: string[]) {
  const readable = new Set<string>();
  for (const id of new Set(ids.filter(Boolean))) {
    try { await loadReadableImport(db, scope, id); readable.add(id); }
    catch (cause) {
      if (!(cause instanceof DomainError && ["IMPORT_TARGET_DENIED", "INVALID_REQUEST"].includes(cause.code))) throw cause;
    }
  }
  await revalidateTenantScope(db, scope);
  return readable;
}
