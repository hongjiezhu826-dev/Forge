import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { projectPermission } from "./operationWorkItems";
import { loadTenantTemplate, templatePermission, tenantTemplateCheck } from "./templateTenancy";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import { tenantMutationGuard } from "./tenantScope";
import { tenantTransactionCheck } from "./tenantTransactions";
import { operationAccessDenied } from "./operationErrors";
import { expectedHttpError } from "../lib/server/httpErrors";

export type FileActor = { username: string; role: UserRole; userId?: string; accountGroup?: AccountGroupContext };
export type FileRow = {
  account_group_id: string; id: string; owner_username: string; object_key: string; original_name: string; content_type: string;
  size: number; sensitivity: string; visibility: string; source_module: string; source_id: string; project_id: string;
  tags: string; extraction_status: string; extracted_text: string; review_due: string; retention_until: string;
  created_at: string; updated_at: string; fingerprint: string;
};
export const fileFingerprint = `json_array(f.owner_username,f.object_key,f.original_name,f.content_type,f.size,f.sensitivity,f.visibility,
  f.source_module,f.source_id,f.project_id,f.tags,f.extraction_status,f.extracted_text,f.review_due,f.retention_until,f.created_at,f.updated_at)`;
export async function operationFileScope(db: D1Database, actor?: FileActor, governance = false) {
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (scope.effectiveRole === "visitor" || (actor?.userId !== undefined && actor.userId !== scope.actorUserId)
    || (governance && !hasOwnerPermissions(scope.effectiveRole))) throw operationAccessDenied();
  return scope;
}

/** Canonical file alias f. A template instance owns its copied reference through its project, not template sharing. */
export function filePermission(scope: TenantScope, management = false, governance = false) {
  const project = projectPermission(scope, management && scope.effectiveRole === "admin");
  const template = templatePermission(scope, management);
  const visibility = management
    ? { sql: "(?=1 OR lower(f.owner_username)=lower(?))", bindings: [hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername] }
    : { sql: `(?=1 OR lower(f.owner_username)=lower(?) OR (f.sensitivity='normal' AND
        (f.visibility='shared' OR (f.visibility='project' AND f.project_id<>'') OR (?=1 AND f.visibility<>'personal'))))`,
      bindings: [scope.platformRole === "platform_owner" || governance ? 1 : 0, scope.actorUsername, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0] };
  return { sql: `f.account_group_id=? AND ?<>'visitor' AND ${visibility.sql}
    AND (f.project_id='' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=f.project_id AND p.account_group_id=f.account_group_id AND ${project.sql}))
    AND ((f.source_module='files' AND f.source_id='')
      OR (f.source_module='template' AND f.project_id='' AND EXISTS(SELECT 1 FROM forge_templates t WHERE t.id=f.source_id AND t.account_group_id=f.account_group_id AND ${template.sql}))
      OR (f.source_module='template-instance' AND f.project_id<>'' AND EXISTS(SELECT 1 FROM forge_templates t WHERE t.account_group_id=f.account_group_id AND t.id=f.source_id)))`,
  bindings: [scope.accountGroupId, scope.effectiveRole, ...visibility.bindings, ...project.bindings, ...template.bindings] };
}
export async function loadTenantFile(db: D1Database, scope: TenantScope, id: string, management = false, governance = false) {
  const access = filePermission(scope, management, governance), live = tenantMutationGuard(scope);
  const row = await db.prepare(`SELECT f.*,${fileFingerprint} AS fingerprint FROM forge_files f WHERE f.id=? AND ${access.sql} AND ${live.sql}`)
    .bind(id, ...access.bindings, ...live.bindings).first<FileRow>();
  return row && storedObjectBelongsToGroup(scope.accountGroupId, row.object_key) ? row : null;
}
export function tenantFileCheck(db: D1Database, scope: TenantScope, row: FileRow, management = false, governance = false) {
  const access = filePermission(scope, management, governance);
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_files f WHERE f.id=? AND ${access.sql} AND ${fileFingerprint}=?)`,
    row.id, ...access.bindings, row.fingerprint);
}
export async function readableFileIds(db: D1Database, scope: TenantScope, values: string[]) {
  const ids = [...new Set(values.filter(Boolean))];
  if (!ids.length) return new Set<string>();
  const access = filePermission(scope), live = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT f.id,f.object_key FROM forge_files f WHERE f.id IN(SELECT value FROM json_each(?)) AND ${access.sql} AND ${live.sql}`)
    .bind(JSON.stringify(ids), ...access.bindings, ...live.bindings).all<{ id: string; object_key: string }>();
  await revalidateTenantScope(db, scope);
  return new Set((rows.results ?? []).filter((r) => storedObjectBelongsToGroup(scope.accountGroupId, r.object_key)).map((r) => r.id));
}
export type FileSource = { sourceModule: string; sourceId: string; projectId: string; visibility: string };
/** Used before any object write, then its returned checks run again in the metadata transaction. */
export async function prepareFileSource(db: D1Database, scope: TenantScope, source: FileSource, existingInstance = false) {
  const checks: D1PreparedStatement[] = [];
  if ((source.visibility === "project" && !source.projectId) || !["files", "template", ...(existingInstance ? ["template-instance"] : [])].includes(source.sourceModule)
    || (source.sourceModule === "files" && source.sourceId)
    || (source.sourceModule === "template" && (!source.sourceId || source.projectId))) throw expectedHttpError("invalid_request");
  if (source.projectId) {
    const access = projectPermission(scope, scope.effectiveRole === "admin");
    const predicate = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql})`, bindings = [source.projectId, ...access.bindings];
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(...bindings).first()) throw operationAccessDenied();
    checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  if (source.sourceModule === "template") {
    const template = await loadTenantTemplate(db, scope, source.sourceId, true);
    if (!template) throw operationAccessDenied();
    checks.push(tenantTemplateCheck(db, scope, template, true));
  }
  if (source.sourceModule === "template-instance") {
    const predicate = "?<>'' AND EXISTS(SELECT 1 FROM forge_templates t WHERE t.account_group_id=? AND t.id=?)";
    const bindings = [source.projectId, scope.accountGroupId, source.sourceId];
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(...bindings).first()) throw operationAccessDenied();
    checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  return checks;
}
