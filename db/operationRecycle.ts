import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { purgeProjectHub, restoreProjectHub } from "./projectHubs";
import { projectAccessPredicate } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { assertCurrentOperationAccess } from "./operationAuthorization";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { prepareTenantFileCompensationUpsert, processTenantFileCompensationsForRecord, storedObjectBelongsToGroup } from "./fileCompensations";
import { fileFingerprint, type FileRow } from "./operationFileAccess";
import { lifecycleAudit } from "./operationLifecycleAudit";
import { purgeRows } from "./operationPurgeRows";
import { lifecycleClip as clip, lifecycleScope, lifecycleType, loadLifecycleRow, lifecycleSnapshot, lifecycleRevision, nextLifecycleVersion } from "./operationLifecycleAccess";

const database = () => { const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError(); return db; };
async function restoredLocation(db:D1Database,scope:TenantScope,type:"project"|"cycle"|"template"|"work-item",row:Record<string,unknown>) {
  const retired=["compensation","compensation-model","performance","talent","talent_assessment","talent-development"];
  let origin="";
  if(typeof row.metadata==="string") {
    try {const data=JSON.parse(row.metadata);if(typeof data?.originPath==="string")origin=data.originPath;} catch { /* Older tasks may have no source metadata. */ }
  }
  if([row.template_type,row.item_type,row.source_type].some(value=>retired.includes(String(value)))
    || /^\/(?:compensation|performance|talent)(?:[/?#]|$)/u.test(origin)) return {href:null};
  const id=String(row.id);
  try {
    await assertCurrentOperationAccess(db,{accountGroup:scope,actorName:scope.actorUsername,actorId:scope.actorUserId,actorRole:scope.effectiveRole,
      resourceKind:type,resourceId:id,action:"read"});
  } catch(error) {
    if(error instanceof DomainError && [401,403,404,409].includes(error.status)) return {href:null};
    return {href:null,locationUnavailable:true};
  }
  const path={project:"/projects",cycle:"/cycles",template:"/templates","work-item":"/inbox"}[type];
  return {href:path+"?"+new URLSearchParams({[type==="project"?"id":"focus"]:id})};
}
async function archivedProject(db: D1Database, scope: TenantScope, id: string) {
  const access = projectAccessPredicate(scope, true, true, true);
  const row = await db.prepare(`SELECT p.id,p.name FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at<>'' AND ${access.sql}`)
    .bind(scope.accountGroupId, id, ...access.bindings).first<{ id: string; name: string }>();
  if (!row) throw expectedHttpError("resource_not_found");
  return row;
}
export async function restoreRecycleItem(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = database(), scope = await lifecycleScope(db, username, role, input, context), id = clip(input.id);
  if (input.entityType === "project") {
    const row = await archivedProject(db, scope, id);
    await restoreProjectHub(username, role, id, scope);
    return { id, entityType: "project", projectId: id, title: row.name, ...await restoredLocation(db,scope,"project",row) };
  }
  const type = lifecycleType(input.entityType), { row, check } = await loadLifecycleRow(db, scope, type, id, true);
  const version = await nextLifecycleVersion(db, scope, type, row), now = new Date().toISOString();
  const next = { ...lifecycleSnapshot(row), updated_at: now,
    ...(type === "work-item" ? { deleted_at: "", version: Number(row.version) + 1 } : type === "cycle" ? { status: "paused" } : { status: "active", version: version.version }) };
  const mutation = type === "work-item"
    ? db.prepare("UPDATE forge_action_items SET deleted_at='',updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND deleted_at<>''").bind(now, scope.accountGroupId, id)
    : type === "cycle" ? db.prepare("UPDATE forge_cycles SET status='paused',updated_at=? WHERE account_group_id=? AND id=? AND status='archived'").bind(now, scope.accountGroupId, id)
      : db.prepare("UPDATE forge_templates SET status='active',version=?,updated_at=? WHERE account_group_id=? AND id=? AND status='archived'").bind(version.version, now, scope.accountGroupId, id);
  const projectId = String(row.project_id || "");
  const statements = [mutation, lifecycleRevision(db, scope, type, row.id, version.version, next, "从回收站恢复"),
    ...tenantActivityStatements(db, scope, { projectId, entityType: type, entityId: id, action: "restore", summary: "从企业回收站恢复记录", detail: "" }),
    lifecycleAudit(db, scope, "restore_recycle", type, id, lifecycleSnapshot(row), next)];
  if (type === "work-item" && projectId) {
    statements.push(db.prepare("UPDATE project_hubs SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(now, scope.accountGroupId, projectId));
  }
  const requiredChanges = statements.map((_, i) => i);
  statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [String(row.assigned_to || row.owner_username || username)], projectIds: projectId ? [projectId] : [], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks: [check, version.check], requiredChanges });
  return { id, entityType: type, projectId, title: String(row.title || row.name || ""), ...await restoredLocation(db,scope,type,row) };
}

async function templatePurgeFiles(db: D1Database, scope: TenantScope, id: string) {
  const query = `SELECT f.*,${fileFingerprint} fingerprint FROM forge_files f WHERE f.account_group_id=? AND f.source_id=?
    AND f.source_module IN ('template','template-instance')`;
  const rows = (await db.prepare(query).bind(scope.accountGroupId, id).all<FileRow>()).results ?? [];
  // Inconsistent parent ownership needs repair, not an implicit transfer or an unscoped delete.
  for (const row of rows) {
    if (!storedObjectBelongsToGroup(scope.accountGroupId, row.object_key)
      || (row.source_module === "template" && row.project_id)
      || (row.source_module === "template-instance" && (!row.project_id || !await db.prepare("SELECT 1 FROM project_hubs WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, row.project_id).first()))) throw expectedHttpError("state_conflict");
  }
  const roots = rows.filter((r) => r.source_module === "template"), copies = rows.filter((r) => r.source_module === "template-instance");
  const checks = [tenantTransactionCheck(db, `(SELECT COUNT(*) FROM (${query}))=? AND NOT EXISTS(SELECT 1 FROM (${query}) current
    WHERE json_array(current.id,current.fingerprint) NOT IN(SELECT value FROM json_each(?)))`, scope.accountGroupId, id, rows.length,
      scope.accountGroupId, id, JSON.stringify(rows.map((r) => JSON.stringify([r.id, r.fingerprint])))),
  ...copies.map((r) => tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM project_hubs WHERE account_group_id=? AND id=?)", scope.accountGroupId, r.project_id))];
  const statements = [
    ...copies.map((r) => db.prepare("UPDATE forge_files SET source_module='files',source_id='',updated_at=? WHERE account_group_id=? AND id=? AND source_module='template-instance' AND source_id=?")
      .bind(new Date().toISOString(), scope.accountGroupId, r.id, id)),
    ...roots.map((r) => db.prepare("DELETE FROM forge_files WHERE account_group_id=? AND id=? AND source_module='template' AND source_id=? AND project_id=''").bind(scope.accountGroupId, r.id, id)),
  ];
  return { checks, statements, keys: [...new Set(roots.map((r) => r.object_key))], rootIds: roots.map((r) => r.id), copiedProjects: copies.map((r) => r.project_id) };
}
export async function purgeRecycleItem(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = database(), scope = await lifecycleScope(db, username, role, input, context), id = clip(input.id);
  if (input.entityType === "project") {
    await archivedProject(db, scope, id);
    // Physical cleanup is a separate durable phase, never an exception after a committed purge.
    await purgeProjectHub(username, role, id, { accountGroup: scope, skipObjectCleanup: true });
    const warning = await cleanup(db, scope, "project-purge", id);
    return { id, entityType: "project", projectId: "", title: "项目", deleted: true, ...warning };
  }
  const type = lifecycleType(input.entityType), { row, check } = await loadLifecycleRow(db, scope, type, id, true);
  const files = type === "template" ? await templatePurgeFiles(db, scope, id) : { checks: [], statements: [], keys: [], rootIds: [], copiedProjects: [] };
  if (type === "work-item") {
    // A task creator does not acquire authority to purge other people's submitted/accepted deliverables.
    // Keep the task recoverable until the linked records are handled through project management.
    const predicate = "NOT EXISTS(SELECT 1 FROM project_deliverables WHERE account_group_id=? AND project_id=? AND task_id=?)";
    const bindings = [scope.accountGroupId, row.project_id, id];
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(...bindings).first()) throw new DomainError({ code: "RECYCLE_DEPENDENCIES_EXIST", status: 409,
      publicMessage: "这项任务仍有关联交付物，不能单独彻底删除。请先恢复并处理关联记录，或由项目管理者在项目回收站确认整体删除。", reasonCode: "recycle_dependencies_exist" });
    files.checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  const projectId = String(row.project_id || ""), domain = `${type}-purge`;
  const claims = await Promise.all(files.keys.map((objectKey) => prepareTenantFileCompensationUpsert(db, scope,
    { kind: "delete-unregistered-object", objectKey, domain, recordId: id, reasonCode: "record_deleted_cleanup_pending" })));
  const statements = [...files.statements, ...claims.map((c) => c.statement)];
  const requiredChanges = statements.map((_, i) => i);
  statements.push(...purgeRows(db, scope, "forge_entity_revisions", `(entity_type=? AND entity_id=?)
    OR (entity_type='file' AND entity_id IN(SELECT value FROM json_each(?)))`, type, id, JSON.stringify(files.rootIds)),
  ...purgeRows(db, scope, "forge_relations", `(from_type IN (?,?) AND from_id=?) OR (to_type IN (?,?) AND to_id=?)
    OR (from_type='file' AND from_id IN(SELECT value FROM json_each(?))) OR (to_type='file' AND to_id IN(SELECT value FROM json_each(?)))`,
      type, type === "work-item" ? "task" : type, id, type, type === "work-item" ? "task" : type, id, JSON.stringify(files.rootIds), JSON.stringify(files.rootIds)),
  ...purgeRows(db, scope, "forge_purge_jobs", "entity_type=? AND entity_id=?", type, id));
  if (type === "cycle") statements.push(...purgeRows(db, scope, "forge_cycle_occurrence_keys", "cycle_id=?", id));
  // Work-item occurrence keys deliberately survive: a deleted occurrence must never be regenerated.
  const table = type === "work-item" ? "forge_action_items" : type === "cycle" ? "forge_cycles" : "forge_templates";
  const lifecycle = type === "work-item" ? "deleted_at<>''" : "status='archived'";
  requiredChanges.push(statements.length);
  statements.push(db.prepare(`DELETE FROM ${table} WHERE account_group_id=? AND id=? AND ${lifecycle}`).bind(scope.accountGroupId, id));
  const auditStart = statements.length;
  statements.push(...tenantActivityStatements(db, scope, { projectId, entityType: type, entityId: id, action: "purge", summary: "彻底删除企业回收站记录", detail: "" }),
    lifecycleAudit(db, scope, "purge_recycle", type, id, lifecycleSnapshot(row), { deleted: true, detachedCopies: files.copiedProjects.length }));
  requiredChanges.push(auditStart, auditStart + 1, auditStart + 2);
  statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [String(row.assigned_to || row.owner_username || username)],
    projectIds: [...new Set([projectId, ...files.copiedProjects].filter(Boolean))], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks: [check, ...files.checks], requiredChanges });
  return { id, entityType: type, projectId, title: String(row.title || row.name || ""), deleted: true, ...(files.keys.length ? await cleanup(db, scope, domain, id) : {}) };
}
async function cleanup(db: D1Database, scope: TenantScope, domain: string, id: string) {
  try {
    const pending = await db.prepare("SELECT 1 FROM file_storage_compensations WHERE account_group_id=? AND domain=? AND record_id=? AND status<>'resolved'")
      .bind(scope.accountGroupId, domain, id).first();
    if (!pending) return {};
    const bucket = (env as { FILES?: R2Bucket }).FILES;
    if (!bucket) return { warning: "object_cleanup_pending" };
    await processTenantFileCompensationsForRecord(db, bucket, scope, domain, id);
    return await db.prepare("SELECT 1 FROM file_storage_compensations WHERE account_group_id=? AND domain=? AND record_id=? AND status<>'resolved'")
      .bind(scope.accountGroupId, domain, id).first() ? { warning: "object_cleanup_pending" } : {};
  } catch { return { warning: "object_cleanup_pending" }; }
}

/** Legacy queue rows contain a role label, not a captured authorization grant. Never replay them as that role.
 * New purges commit immediately with tenant-bound storage claims; the storage worker drains those independently.
 */
export async function processPurgeJobs(limit = 6) {
  const db = database(), count = Number.isSafeInteger(limit) ? Math.min(20, Math.max(1, limit)) : 6;
  const rows = (await db.prepare(`SELECT j.account_group_id,j.id,j.status,j.updated_at FROM forge_purge_jobs j
    JOIN account_groups g ON g.id=j.account_group_id AND g.status='active'
    WHERE j.status IN ('pending','retry','running') AND j.available_at<=? ORDER BY j.created_at LIMIT ?`)
    .bind(new Date().toISOString(), count).all<{ account_group_id: string; id: string; status: string; updated_at: string }>()).results ?? [];
  for (const row of rows) await db.prepare(`UPDATE forge_purge_jobs SET status='failed',phase='reauthorization_required',error_message=?,updated_at=?
    WHERE account_group_id=? AND id=? AND status=? AND updated_at=?
      AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=forge_purge_jobs.account_group_id AND g.status='active')`)
    .bind("旧删除任务缺少可验证授权，请在本企业回收站重新确认；已登记的文件清理任务仍独立处理。", new Date().toISOString(), row.account_group_id, row.id, row.status, row.updated_at).run();
  return 0;
}
