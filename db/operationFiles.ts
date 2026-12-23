import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantMutationGuard } from "./tenantScope";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { prepareTenantFileCompensationUpsert, storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";
import { filePermission, loadTenantFile, operationFileScope, prepareFileSource, tenantFileCheck, type FileActor, type FileRow } from "./operationFileAccess";
import { operationAccessDenied, OperationConflictError } from "./operationErrors";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { completeOperationFileUpload, type OperationFileUpload } from "./operationFileUploads";
import { fileAuditStatement } from "./operationFileAudit";

const database = () => { const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError(); return db; };
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const tags = (value: unknown) => (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string").map((v) => clip(v, 80)).filter(Boolean).slice(0, 20);
function parseTags(value: string) { try { return tags(JSON.parse(value)); } catch { return []; } }
function sensitivity(value: unknown, name: string) {
  if (value === "highly-sensitive") return value;
  return value === "sensitive" || /薪酬|工资|社保|身份证|salary|payroll/i.test(name) ? "sensitive" : "normal";
}
function visibility(value: unknown, sensitivity: string) {
  return sensitivity === "normal" && ["personal", "project", "shared"].includes(String(value)) ? String(value) : "personal";
}
function revision(db: D1Database, scope: TenantScope, id: string, version: number, snapshot: unknown, note: string) {
  return db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    VALUES(?,?,'file',?,?,?,?,?,?)`).bind(scope.accountGroupId, crypto.randomUUID(), id, version, JSON.stringify(snapshot), note, scope.actorUsername, new Date().toISOString());
}
function protectedSnapshot(row: FileRow) {
  const safe: Record<string, unknown> = { ...row, object_key: "[protected]" };
  delete safe.fingerprint;
  return safe;
}
async function revisionVersion(db: D1Database, scope: TenantScope, id: string) {
  const version = Number((await db.prepare("SELECT COALESCE(MAX(version),0) version FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='file' AND entity_id=?")
    .bind(scope.accountGroupId, id).first<{ version: number }>())?.version ?? 0);
  return { version: version + 1, check: tenantTransactionCheck(db, "(SELECT COALESCE(MAX(version),0) FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='file' AND entity_id=?)=?", scope.accountGroupId, id, version) };
}
async function writeFileChange(db: D1Database, scope: TenantScope, row: { id: string; projectId: string }, action: string,
  statements: D1PreparedStatement[], checks: D1PreparedStatement[], audit: { before: unknown; after: unknown }, previousProjectId = "") {
  statements.push(...tenantActivityStatements(db, scope, { projectId: row.projectId, entityType: "file", entityId: row.id,
    action, summary: action === "upload" ? "上传文件资料" : action === "delete" ? "删除文件资料" : "更新文件资料", detail: "" }));
  statements.push(fileAuditStatement(db, scope, `${action}_file`, row.id, audit.before, audit.after));
  const requiredChanges = statements.map((_, i) => i);
  statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [scope.actorUsername],
    projectIds: [...new Set([row.projectId, previousProjectId].filter(Boolean))], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks, requiredChanges });
}
export type RegisterFileInput = { accountGroup?: AccountGroupContext; ownerUsername: string; actorId?: string; actorRole?: UserRole; upload?: OperationFileUpload;
  objectKey: string; originalName: string; contentType: string; size: number; sensitivity: string; visibility: string;
  sourceModule: string; sourceId: string; projectId: string; tags: unknown; extractedText: string };
export async function registerFile(input: RegisterFileInput) {
  const db = database(), scope = await operationFileScope(db, { username: input.ownerUsername, role: input.actorRole!, userId: input.actorId, accountGroup: input.accountGroup });
  if (input.actorId !== scope.actorUserId || input.actorRole !== scope.effectiveRole) throw operationAccessDenied();
  const now = new Date().toISOString(), name = clip(input.originalName, 240), classification = sensitivity(input.sensitivity, name);
  if (!name || !Number.isSafeInteger(input.size) || input.size <= 0 || input.size > 25 * 1024 * 1024) throw expectedHttpError("invalid_request");
  const record = { id: input.upload?.id ?? crypto.randomUUID(), ownerUsername: scope.actorUsername, objectKey: input.objectKey,
    originalName: name, contentType: clip(input.contentType, 120), size: input.size, sensitivity: classification,
    visibility: visibility(input.visibility, classification), sourceModule: clip(input.sourceModule, 60) || "files",
    sourceId: clip(input.sourceId, 160), projectId: clip(input.projectId, 100), tags: tags(input.tags),
    extractedText: clip(input.extractedText, 80_000), extractionStatus: input.extractedText ? "ready" : "pending",
    reviewDue: "", retentionUntil: "", createdAt: now, updatedAt: now };
  const upload = input.upload ? completeOperationFileUpload(db, scope, input.upload, record.objectKey) : null;
  const checks = [...(upload ? upload.checks : [tenantObjectKeyReferenceCheck(db, scope, record.objectKey)]), ...await prepareFileSource(db, scope, record)];
  await writeFileChange(db, scope, record, "upload", [db.prepare(`INSERT INTO forge_files(account_group_id,id,owner_username,object_key,original_name,content_type,size,sensitivity,
    visibility,source_module,source_id,project_id,tags,extraction_status,extracted_text,review_due,retention_until,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'','',?,?)`).bind(scope.accountGroupId, record.id, scope.actorUsername, record.objectKey,
      record.originalName, record.contentType, record.size, record.sensitivity, record.visibility, record.sourceModule, record.sourceId,
      record.projectId, JSON.stringify(record.tags), record.extractionStatus, record.extractedText, now, now),
  revision(db, scope, record.id, 1, { ...record, objectKey: "[protected]" }, "上传文件"), ...(upload ? [upload.statement] : [])], checks,
  { before: null, after: { id: record.id, originalName: record.originalName, projectId: record.projectId, sourceModule: record.sourceModule,
    sourceId: record.sourceId, visibility: record.visibility, sensitivity: record.sensitivity, size: record.size } });
  return record;
}
export async function getFileRecord(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  const db = database(), scope = await operationFileScope(db, { username, role, accountGroup });
  const row = await loadTenantFile(db, scope, clip(id, 80));
  await revalidateTenantScope(db, scope);
  return row;
}
export async function updateFileMetadata(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database(), scope = await operationFileScope(db, { username, role, accountGroup });
  if (input.__authenticatedActorId !== undefined && input.__authenticatedActorId !== scope.actorUserId) throw operationAccessDenied();
  const row = await loadTenantFile(db, scope, clip(input.id, 80), true);
  if (!row) throw operationAccessDenied();
  if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== row.updated_at) throw new OperationConflictError();
  const next = { ...row, sensitivity: sensitivity(input.sensitivity ?? row.sensitivity, row.original_name),
    project_id: input.projectId === undefined ? row.project_id : clip(input.projectId, 100), tags: JSON.stringify(input.tags === undefined ? parseTags(row.tags) : tags(input.tags)),
    review_due: input.reviewDue === undefined ? row.review_due : clip(input.reviewDue, 30),
    retention_until: input.retentionUntil === undefined ? row.retention_until : clip(input.retentionUntil, 30), updated_at: new Date().toISOString() };
  next.visibility = visibility(input.visibility ?? row.visibility, next.sensitivity);
  if (row.source_module === "template-instance" && next.project_id !== row.project_id) throw expectedHttpError("invalid_request");
  const checks = [tenantFileCheck(db, scope, row, true), ...await prepareFileSource(db, scope, {
    sourceModule: next.source_module, sourceId: next.source_id, projectId: next.project_id, visibility: next.visibility }, row.source_module === "template-instance")];
  const rev = await revisionVersion(db, scope, row.id); checks.push(rev.check);
  await writeFileChange(db, scope, { id: row.id, projectId: next.project_id }, "update", [db.prepare(`UPDATE forge_files SET sensitivity=?,visibility=?,project_id=?,tags=?,review_due=?,retention_until=?,updated_at=?
    WHERE account_group_id=? AND id=?`).bind(next.sensitivity, next.visibility, next.project_id, next.tags, next.review_due, next.retention_until, next.updated_at, scope.accountGroupId, row.id),
  revision(db, scope, row.id, rev.version, protectedSnapshot(next), "更新文件治理元数据")], checks,
  { before: governanceEntry(row), after: governanceEntry(next) }, row.project_id);
  return true;
}
async function removeFile(id: string, actor: FileActor | undefined, governance: boolean) {
  const db = database(), scope = await operationFileScope(db, actor, governance), row = await loadTenantFile(db, scope, clip(id, 80), true, governance);
  if (!row) throw operationAccessDenied();
  const rev = await revisionVersion(db, scope, row.id);
  const cleanup = await prepareTenantFileCompensationUpsert(db, scope, { kind: "delete-unregistered-object", objectKey: row.object_key,
    domain: "operations", recordId: row.id, reasonCode: "record_deleted_cleanup_pending" });
  await writeFileChange(db, scope, { id: row.id, projectId: row.project_id }, "delete", [
    revision(db, scope, row.id, rev.version, { ...protectedSnapshot(row), deleted: true }, governance ? "由账号治理彻底删除附件" : "删除文件"),
    db.prepare("DELETE FROM forge_files WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, row.id), cleanup.statement],
  [tenantFileCheck(db, scope, row, true, governance), rev.check], { before: governanceEntry(row), after: null });
  // Physical deletion is exclusively performed by the durable reference-checking cleanup worker.
  return { ...row, deleteObject: false, cleanupPending: true };
}
export async function deleteFileRecord(username: string, role: UserRole, id: string, accountGroup?: AccountGroupContext) {
  return removeFile(id, { username, role, accountGroup }, false);
}
export type GlobalAttachmentEntry = {
  id: string; ownerUsername: string; originalName: string; contentType: string; size: number; sensitivity: string;
  visibility: string; sourceModule: string; sourceId: string; projectId: string; extractionStatus: string; createdAt: string; updatedAt: string;
};
function governanceEntry(row: FileRow): GlobalAttachmentEntry {
  return { id: row.id, ownerUsername: row.owner_username, originalName: row.original_name, contentType: row.content_type,
    size: row.size, sensitivity: row.sensitivity, visibility: row.visibility, sourceModule: row.source_module, sourceId: row.source_id,
    projectId: row.project_id, extractionStatus: row.extraction_status, createdAt: row.created_at, updatedAt: row.updated_at };
}
/** The legacy exported name is retained for callers; this is never a global database listing. */
export async function listGlobalAttachmentsForGovernance(actor?: FileActor) {
  const db = database(), scope = await operationFileScope(db, actor, true), access = filePermission(scope, false, true), live = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT f.id,f.owner_username,f.object_key,f.original_name,f.content_type,f.size,f.sensitivity,f.visibility,
    f.source_module,f.source_id,f.project_id,f.extraction_status,f.created_at,f.updated_at
    FROM forge_files f WHERE ${access.sql} AND ${live.sql} ORDER BY f.updated_at DESC,f.id LIMIT 1000`)
    .bind(...access.bindings, ...live.bindings).all<FileRow>();
  const visible = (rows.results ?? []).filter((row) => storedObjectBelongsToGroup(scope.accountGroupId, row.object_key));
  const ids = visible.map((row) => row.id);
  await runTenantTransaction(db, scope, [fileAuditStatement(db, scope, "list_files", "attachments", null, { ids, count: ids.length })],
    { checks: [tenantTransactionCheck(db, `(SELECT count(*) FROM forge_files f WHERE f.id IN(SELECT value FROM json_each(?)) AND ${access.sql})=?`,
      JSON.stringify(ids), ...access.bindings, ids.length)], requiredChanges: [0] });
  return visible.map(governanceEntry);
}
export async function getGlobalAttachmentForGovernance(id: string, actor?: FileActor) {
  const db = database(), scope = await operationFileScope(db, actor, true), row = await loadTenantFile(db, scope, clip(id, 80), false, true);
  await revalidateTenantScope(db, scope);
  return row;
}
export async function deleteGlobalAttachmentForGovernance(id: string, actor?: FileActor) { return removeFile(id, actor, true); }
