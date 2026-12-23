import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { assigneeChecks } from "./operationWorkItems";
import { operationAccessDenied } from "./operationErrors";
import { importTargetDenied, loadReadableImport, resolveImportTarget } from "./operationImportAccess";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { prepareImportData } from "../lib/operations/controlledImportData";

export type ControlledImportBatch = { id: string; username: string; destination: string; targetId: string; fileId: string; mapping: unknown;
  preview: unknown[]; validationSummary: unknown; status: string; errorReport: unknown[]; createdAt: string; confirmedAt: string; idempotencyKey: string; replayed: boolean };
type ImportClaim = { request_digest: string; result_id: string };
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function json(value: unknown) {
  const encoded = JSON.stringify(value ?? {});
  if (encoded.length > 350_000) throw expectedHttpError("payload_too_large");
  return encoded;
}
function parse(value: unknown, fallback: unknown) {
  try { return JSON.parse(String(value)); } catch { return fallback; }
}
export function controlledImportIdempotencyKey(value: string | null, keyFactory = () => crypto.randomUUID()) {
  const key = (value ?? keyFactory()).trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/u.test(key)) throw new DomainError({ code: "INVALID_IDEMPOTENCY_KEY", status: 400,
    publicMessage: "导入请求标识无效。", reasonCode: "invalid_idempotency_key" });
  return key;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
async function digest(input: Record<string, unknown>) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json(canonical(input))));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function claim(db: D1Database, scope: TenantScope, key: string) {
  return db.prepare("SELECT request_digest,result_id FROM forge_import_idempotency WHERE account_group_id=? AND actor_id=? AND idempotency_key=?")
    .bind(scope.accountGroupId, scope.actorUserId, key).first<ImportClaim>();
}
async function replay(db: D1Database, scope: TenantScope, previous: ImportClaim, requestDigest: string, key: string): Promise<ControlledImportBatch> {
  await revalidateTenantScope(db, scope);
  const { row } = await loadReadableImport(db, scope, previous.result_id);
  // Even the platform Owner cannot replay a claim pointing at another actor's result.
  if (String(row.username).toLowerCase() !== scope.actorUsername.toLowerCase()) throw importTargetDenied();
  if (previous.request_digest !== requestDigest) throw new DomainError({ code: "IMPORT_IDEMPOTENCY_CONFLICT", status: 409,
    publicMessage: "这个导入请求标识已用于其他内容。", reasonCode: "import_idempotency_conflict" });
  await revalidateTenantScope(db, scope);
  return { id: String(row.id), username: String(row.username), destination: String(row.destination), targetId: String(row.target_id), fileId: String(row.file_id),
    mapping: parse(row.mapping, {}), preview: parse(row.preview, []), validationSummary: parse(row.validation_summary, {}), status: String(row.status),
    errorReport: parse(row.error_report, []), createdAt: String(row.created_at), confirmedAt: String(row.confirmed_at), idempotencyKey: key, replayed: true };
}
function picked(row: Record<string, unknown>, names: string[], max = 4000) {
  for (const name of names) { const value = clip(row[name.toLowerCase()], max); if (value) return value; }
  return "";
}
function importRecords(rows: unknown[], summary: unknown, errors: unknown[], confirmed: boolean, mapping: unknown) {
  const rawHeaders = record(summary).headers;
  const headers = Array.isArray(rawHeaders) ? rawHeaders.map((header) => clip(header, 80)) : [];
  if (rows.length > 1000 || headers.length > 100) throw expectedHttpError("payload_too_large");
  if (rows.some((row) => !Array.isArray(row))) throw expectedHttpError("invalid_request");
  const fields = record(mapping);
  const indices = headers.map((header, index) => Object.keys(fields).length ? fields[header] : index);
  if (indices.some((index) => !Number.isInteger(index) || Number(index) < 0 || Number(index) >= headers.length)
    || new Set(indices).size !== headers.length) throw expectedHttpError("invalid_request");
  const mappedRows = (rows as unknown[][]).map((row) => row.length > headers.length ? row : indices.map((index) => row[Number(index)]));
  const prepared = prepareImportData([headers, ...mappedRows]);
  if (confirmed && (!prepared.records.length || errors.length || prepared.errors.length)) throw expectedHttpError("invalid_request");
  const records = prepared.records.map((row) => Object.fromEntries(headers.map((header, index) => [header.toLowerCase(), row[index]])));
  return { headers, records, prepared };
}

export async function createImportBatchWithDb(db: D1Database, username: string, role: UserRole, input: Record<string, unknown>,
  idempotency: string, actorId?: string, context?: AccountGroupContext): Promise<ControlledImportBatch> {
  if (clip(input.destination, 60) === "compensation") throw new DomainError({ code: "MODULE_REMOVED", status: 410,
    publicMessage: "该模块已移除。", reasonCode: "module_removed" });
  const scope = await projectScope(db, username, context, role);
  if (scope.effectiveRole === "visitor" || (actorId !== undefined && actorId !== scope.actorUserId)
    || (input.__authenticatedActorId !== undefined && input.__authenticatedActorId !== scope.actorUserId)) throw operationAccessDenied();
  const key = controlledImportIdempotencyKey(idempotency);
  const requestDigest = await digest(input);
  const previous = await claim(db, scope, key);
  if (previous) return replay(db, scope, previous, requestDigest, key);
  const target = await resolveImportTarget(db, scope, clip(input.destination, 60) || "knowledge", clip(input.targetId, 100));
  const confirmed = input.confirmed === true;
  const now = new Date().toISOString();
  const batch: ControlledImportBatch = { id: crypto.randomUUID(), username: scope.actorUsername, destination: target.destination, targetId: target.targetId,
    // fileId is a source filename label from the import wizard, never an attachment lookup or object key.
    fileId: clip(input.fileId, 100), mapping: input.mapping ?? {}, preview: Array.isArray(input.preview) ? input.preview : [],
    validationSummary: input.validationSummary ?? {}, status: confirmed ? "confirmed" : "staged", errorReport: Array.isArray(input.errorReport) ? input.errorReport.slice(0, 500) : [],
    createdAt: now, confirmedAt: confirmed ? now : "", idempotencyKey: key, replayed: false };
  const fullRows = Array.isArray(input.records) ? input.records : batch.preview;
  if (!Array.isArray(input.records) && Number(record(batch.validationSummary).total ?? fullRows.length) !== fullRows.length) throw expectedHttpError("invalid_request");
  const { records, prepared } = importRecords(fullRows, batch.validationSummary, batch.errorReport, confirmed, batch.mapping);
  if (Array.isArray(input.records)) {
    batch.preview = prepared.preview;
    batch.errorReport = prepared.errors;
    batch.validationSummary = { ...prepared.summary, successful: confirmed ? records.length : 0, failed: prepared.summary.invalid };
  }
  const checks = [tenantTransactionCheck(db, target.sql, ...target.bindings)];
  const contacts = new Set([scope.actorUsername]);
  const statements = [
    db.prepare(`INSERT INTO forge_import_idempotency(account_group_id,id,actor_id,idempotency_key,request_digest,result_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUserId, key, requestDigest, batch.id, now, now),
    db.prepare(`INSERT INTO forge_import_batches(account_group_id,id,username,destination,target_id,file_id,mapping,preview,validation_summary,status,error_report,created_at,confirmed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, batch.id, scope.actorUsername, batch.destination, batch.targetId, batch.fileId, json(batch.mapping),
      json(batch.preview), json(batch.validationSummary), batch.status, json(batch.errorReport), now, batch.confirmedAt),
  ];
  const requiredChanges = [0, 1];
  if (confirmed && target.destination === "knowledge") {
    for (const [index, row] of records.entries()) {
      const title = picked(row, ["title", "标题", "名称"], 180) || clip(Object.values(row)[0], 180) || `导入知识 ${index + 1}`;
      const tags = picked(row, ["tags", "标签"]).split(/[,，]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
      requiredChanges.push(statements.length);
      statements.push(db.prepare(`INSERT INTO knowledge_candidates(account_group_id,id,source_name,source_object_key,source_type,source_size,source_locations,submitted_by,kind,title,domain,summary,
        reuse_rule,boundary,evidence_grade,visibility,review_due,source_anchor,tags,status,extraction_mode,created_at,reviewed_at,reviewer,review_note,library_scope)
        VALUES(?,?,?,'','structured-import',0,'[]',?,'case',?,?,?,'','批量导入内容，需人工复核后方可进入共享库','E4','owner','',?,?,'pending','structured-import',?,'','','','shared')`)
        .bind(scope.accountGroupId, crypto.randomUUID(), batch.fileId || "批量导入", scope.actorUsername, title,
          picked(row, ["domain", "领域", "模块"]) || "HR数字化与运营", picked(row, ["summary", "摘要", "内容", "description", "说明"]) || "待人工补充摘要",
          `第 ${prepared.recordRows[index]} 行`, json(tags), now));
    }
  } else if (confirmed && (target.destination === "project-actions" || target.destination === "risk-actions")) {
    const assignedCache = new Map<string, Awaited<ReturnType<typeof assigneeChecks>>>();
    let needsManagement = false;
    for (const [index, row] of records.entries()) {
      const requested = picked(row, ["owner", "负责人", "assignedto", "执行人"], 80) || scope.actorUsername;
      let assigned = assignedCache.get(requested.toLowerCase());
      if (!assigned) {
        assigned = await assigneeChecks(db, scope, target.projectId, requested); assignedCache.set(requested.toLowerCase(), assigned);
        checks.push(...assigned.checks); contacts.add(assigned.contact.username);
      }
      const other = assigned.contact.username.toLowerCase() !== scope.actorUsername.toLowerCase();
      needsManagement ||= other;
      const taskId = crypto.randomUUID();
      const title = picked(row, ["task", "任务", "title", "标题", "风险"], 180) || clip(Object.values(row)[0], 180) || `导入事项 ${index + 1}`;
      requiredChanges.push(statements.length);
      statements.push(db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,metadata,created_at,updated_at)
        VALUES(?,?,?,?,?,?,'import',?,?,?,?,'pending',?,?,?,?)`).bind(scope.accountGroupId, taskId, scope.actorUsername, assigned.contact.username,
        target.destination === "risk-actions" ? "risk" : "task", target.projectId, batch.id, title, picked(row, ["detail", "说明", "deliverable", "交付物", "措施"], 2000),
        target.destination === "risk-actions" ? "high" : "medium", picked(row, ["duedate", "截止日期", "ddl", "期限"], 30),
        json({ importBatchId: batch.id, row: prepared.recordRows[index], projectId: target.projectId }), now, now));
      if (other) {
        requiredChanges.push(statements.length);
        statements.push(db.prepare(`INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,reference_id,metadata,created_at,read_at,sender_deleted,recipient_deleted)
          VALUES(?,?,?,?,?,'text',?,?,?,'',0,0)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, assigned.contact.username,
          `你收到一项新工作：${title}`, taskId, json({ kind: "work-item", projectId: target.projectId }), now));
      }
    }
    if (needsManagement) {
      const management = await resolveImportTarget(db, scope, target.destination, target.targetId, true);
      checks.push(tenantTransactionCheck(db, management.sql, ...management.bindings));
    }
  }
  requiredChanges.push(statements.length, statements.length + 1, statements.length + 2);
  statements.push(db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at) VALUES(?,?,'import',?,1,?,?,?,?)`)
    .bind(scope.accountGroupId, crypto.randomUUID(), batch.id, json(Array.isArray(input.records) ? { ...batch, sourceRecords: fullRows } : batch), confirmed ? "确认导入批次" : "暂存导入批次", scope.actorUsername, now),
  ...tenantActivityStatements(db, scope, { projectId: target.projectId, entityType: "import", entityId: batch.id, action: "import",
    summary: confirmed ? "确认导入批次" : "暂存导入批次", detail: batch.fileId }),
  await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [...contacts], projectIds: target.projectId ? [target.projectId] : [], includePrivileged: true }));
  try { await runTenantTransaction(db, scope, statements, { checks, requiredChanges }); }
  catch (cause) {
    await revalidateTenantScope(db, scope);
    const committed = await claim(db, scope, key);
    if (committed) return replay(db, scope, committed, requestDigest, key);
    throw cause;
  }
  return batch;
}

export async function createImportBatch(username: string, role: UserRole, input: Record<string, unknown>, idempotency = crypto.randomUUID(), actorId?: string, context?: AccountGroupContext) {
  const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError();
  return createImportBatchWithDb(db, username, role, input, idempotency, actorId, context);
}
