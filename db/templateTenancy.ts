import { hasOwnerPermissions } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { TenantScope } from "./accountGroupTypes";
import { tenantMutationGuard } from "./tenantScope";
import { tenantTransactionCheck } from "./tenantTransactions";
import { DomainError } from "../lib/server/httpErrors";

export function assertActiveTemplateType(type: string) {
  if (["compensation", "performance"].includes(type.trim())) throw new DomainError({ code: "MODULE_REMOVED", status: 410,
    publicMessage: "该模块已移除。", reasonCode: "module_removed" });
}

export type TemplateRow = {
  account_group_id: string; id: string; owner_username: string; name: string; template_type: string;
  description: string; scope: string; version: number; status: string; payload: string;
  created_at: string; updated_at: string; fingerprint: string;
};
export function templateObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function templateTaskTitles(payload: Record<string, unknown>) {
  const seen = new Set<string>();
  return (Array.isArray(payload.tasks) ? payload.tasks : []).map((value) => typeof value === "string" ? value.trim().slice(0, 180) : "").filter((title) => {
    const key = title.toLowerCase(); if (!title || seen.has(key)) return false; seen.add(key); return true;
  });
}
export const templateFingerprint = `json_array(t.owner_username,t.name,t.template_type,t.description,t.scope,t.version,t.status,t.payload,t.created_at,t.updated_at)`;

/** Canonical template alias t. Shared means shared in this enterprise, never platform-wide. */
export function templatePermission(scope: TenantScope, management = false, includeArchived = false) {
  return { sql: `t.account_group_id=? AND ?<>'visitor' ${includeArchived ? "" : "AND t.status<>'archived'"}
    AND (?=1 OR lower(t.owner_username)=lower(?) ${management ? "" : "OR t.scope='shared'"})`,
  bindings: [scope.accountGroupId, scope.effectiveRole, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername] };
}
export async function loadTenantTemplate(db: D1Database, scope: TenantScope, id: string, management = false, includeArchived = false) {
  const access = templatePermission(scope, management, includeArchived), live = tenantMutationGuard(scope);
  return db.prepare(`SELECT t.*,${templateFingerprint} AS fingerprint FROM forge_templates t WHERE t.id=? AND ${access.sql} AND ${live.sql}`)
    .bind(id, ...access.bindings, ...live.bindings).first<TemplateRow>();
}
export function tenantTemplateCheck(db: D1Database, scope: TenantScope, row: TemplateRow, management = false, includeArchived = false) {
  const access = templatePermission(scope, management, includeArchived);
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_templates t WHERE t.id=? AND ${access.sql} AND ${templateFingerprint}=?)`,
    row.id, ...access.bindings, row.fingerprint);
}
export function serializeTemplate(row: TemplateRow) {
  return { id: row.id, ownerUsername: row.owner_username, name: row.name, templateType: row.template_type,
    description: row.description, scope: row.scope, version: row.version, status: row.status,
    payload: templateObject(row.payload), createdAt: row.created_at, updatedAt: row.updated_at };
}
export async function readableTemplateIds(db: D1Database, scope: TenantScope, values: string[]) {
  const ids = [...new Set(values.filter(Boolean))];
  if (!ids.length) return new Set<string>();
  const access = templatePermission(scope), live = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT t.id FROM forge_templates t WHERE t.id IN(SELECT value FROM json_each(?)) AND ${access.sql} AND ${live.sql}`)
    .bind(JSON.stringify(ids), ...access.bindings, ...live.bindings).all<{ id: string }>();
  await revalidateTenantScope(db, scope);
  return new Set((rows.results ?? []).map((r) => r.id));
}
