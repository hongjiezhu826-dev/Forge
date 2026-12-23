import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import type { UserRole } from "../app/auth/roles";
import { projectScope } from "./projectTenancy";
import { workItemPermission } from "./operationWorkItems";
import { cyclePermission } from "./operationCycles";
import { templateFingerprint, templatePermission } from "./templateTenancy";
import { tenantTransactionCheck } from "./tenantTransactions";
import { expectedHttpError } from "../lib/server/httpErrors";
import { operationAccessDenied } from "./operationErrors";

export type LifecycleType = "work-item" | "cycle" | "template";
export type LifecycleRow = Record<string, unknown> & { id: string; fingerprint: string };
export const lifecycleClip = (value: unknown, max = 100) => typeof value === "string" ? value.trim().slice(0, max) : "";
export async function lifecycleScope(db: D1Database, username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const scope = await projectScope(db, username, context, role);
  if (role === "visitor" || (input.__authenticatedActorId !== undefined && input.__authenticatedActorId !== scope.actorUserId)) throw operationAccessDenied();
  return scope;
}
function rowQuery(scope: TenantScope, type: LifecycleType, archived: boolean) {
  if (type === "template") {
    const access = templatePermission(scope, true, true);
    return { table: "forge_templates", alias: "t", access: { sql: `${access.sql} AND t.status${archived ? "=" : "<>"}'archived'`, bindings: access.bindings }, fingerprint: templateFingerprint };
  }
  if (type === "work-item") return { table: "forge_action_items", alias: "a", access: workItemPermission(scope, archived ? "delete" : "update", archived),
    fingerprint: "json_array(a.created_by,a.assigned_to,a.item_type,a.project_id,a.source_type,a.source_id,a.title,a.detail,a.priority,a.status,a.due_at,a.snoozed_until,a.deleted_at,a.metadata,a.version,a.created_at,a.updated_at)" };
  return { table: "forge_cycles", alias: "c", access: cyclePermission(scope, archived),
    fingerprint: "json_array(c.owner_username,c.project_id,c.title,c.recurrence,c.next_run_at,c.stop_at,c.carry_incomplete,c.reminder_days,c.status,c.payload,c.created_at,c.updated_at)" };
}
export async function loadLifecycleRow(db: D1Database, scope: TenantScope, type: LifecycleType, id: string, archived: boolean) {
  const q = rowQuery(scope, type, archived);
  const row = await db.prepare(`SELECT ${q.alias}.*,${q.fingerprint} fingerprint FROM ${q.table} ${q.alias} WHERE ${q.alias}.id=? AND ${q.access.sql}`)
    .bind(id, ...q.access.bindings).first<LifecycleRow>();
  if (!row) throw operationAccessDenied();
  const check = tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM ${q.table} ${q.alias} WHERE ${q.alias}.id=? AND ${q.access.sql} AND ${q.fingerprint}=?)`,
    id, ...q.access.bindings, row.fingerprint);
  return { row, check };
}
export function lifecycleType(value: unknown): LifecycleType {
  if (value === "work-item" || value === "cycle" || value === "template") return value;
  throw expectedHttpError("invalid_request");
}
export function lifecycleSnapshot(row: LifecycleRow) {
  const result: Record<string, unknown> = { ...row }; delete result.fingerprint; return result;
}
export function lifecycleRevision(db: D1Database, scope: TenantScope, type: LifecycleType, id: string, version: number, snapshot: unknown, note: string) {
  return db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    SELECT ?,?,?,?,?,?,?,?,?`).bind(scope.accountGroupId, crypto.randomUUID(), type, id, version, JSON.stringify(snapshot), note,
      scope.actorUsername, new Date().toISOString());
}
export async function nextLifecycleVersion(db: D1Database, scope: TenantScope, type: LifecycleType, row: LifecycleRow) {
  const latest = Number((await db.prepare("SELECT COALESCE(MAX(version),0) version FROM forge_entity_revisions WHERE account_group_id=? AND entity_type=? AND entity_id=?")
    .bind(scope.accountGroupId, type, row.id).first<{ version: number }>())?.version ?? 0);
  return { version: Math.max(latest, Number(row.version) || 0) + 1,
    check: tenantTransactionCheck(db, "(SELECT COALESCE(MAX(version),0) FROM forge_entity_revisions WHERE account_group_id=? AND entity_type=? AND entity_id=?)=?", scope.accountGroupId, type, row.id, latest) };
}
