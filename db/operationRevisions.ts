import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { lifecycleClip as clip, lifecycleScope, lifecycleType, loadLifecycleRow, lifecycleSnapshot, lifecycleRevision, nextLifecycleVersion, type LifecycleRow } from "./operationLifecycleAccess";
import { operationAccessDenied, OperationConflictError } from "./operationErrors";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { projectPermission, assigneeChecks } from "./operationWorkItems";
import { lifecycleAudit } from "./operationLifecycleAudit";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";

function snapshotObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { throw expectedHttpError("invalid_request"); } }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw expectedHttpError("invalid_request");
  return value as Record<string, unknown>;
}
function json(value: unknown) {
  const result = JSON.stringify(value);
  if (result.length > 350_000) throw expectedHttpError("payload_too_large");
  return result;
}
function date(value: unknown, required = false) {
  const text = clip(value, 30);
  if (!text && !required) return "";
  const parsed = new Date(text);
  if (!text || Number.isNaN(parsed.valueOf())) throw expectedHttpError("invalid_request");
  return parsed.toISOString();
}
async function checkAssignment(db: D1Database, scope: TenantScope, projectId: string, previous: string, requested: string) {
  const assigned = await assigneeChecks(db, scope, projectId, requested);
  if (projectId && requested.toLowerCase() !== previous.toLowerCase()) {
    const manager = projectPermission(scope, true), predicate = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${manager.sql})`;
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(projectId, ...manager.bindings).first()) throw operationAccessDenied();
    assigned.checks.push(tenantTransactionCheck(db, predicate, projectId, ...manager.bindings));
  }
  return assigned;
}
function validateIdentity(scope: TenantScope, row: LifecycleRow, snapshot: Record<string, unknown>) {
  const pairs: Array<[unknown, unknown]> = [
    [snapshot.accountGroupId ?? snapshot.account_group_id, scope.accountGroupId], [snapshot.id, row.id],
    [snapshot.projectId ?? snapshot.project_id, row.project_id], [snapshot.ownerUsername ?? snapshot.owner_username, row.owner_username],
    [snapshot.createdBy ?? snapshot.created_by, row.created_by], [snapshot.sourceType ?? snapshot.source_type, row.source_type],
    [snapshot.sourceId ?? snapshot.source_id, row.source_id], [snapshot.itemType ?? snapshot.item_type, row.item_type],
  ];
  if (pairs.some(([historic, current]) => historic !== undefined && historic !== current)) throw expectedHttpError("state_conflict");
}
export async function restoreRevision(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError();
  const scope = await lifecycleScope(db, username, role, input, context), revisionId = clip(input.revisionId, 80);
  const source = await db.prepare("SELECT * FROM forge_entity_revisions WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, revisionId)
    .first<{ id: string; entity_type: string; entity_id: string; version: number; snapshot: string; created_by: string; created_at: string }>();
  if (!source) throw operationAccessDenied();
  const type = lifecycleType(source.entity_type), { row, check } = await loadLifecycleRow(db, scope, type, source.entity_id, false);
  const snapshot = snapshotObject(source.snapshot); validateIdentity(scope, row, snapshot);
  if (input.expectedVersion !== undefined && Number(input.expectedVersion) !== Number(row.version)) throw new OperationConflictError();
  if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== row.updated_at) throw new OperationConflictError();
  const version = await nextLifecycleVersion(db, scope, type, row), now = new Date().toISOString(), projectId = String(row.project_id || "");
  const checks = [check, version.check, tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_entity_revisions WHERE account_group_id=? AND id=?
    AND entity_type=? AND entity_id=? AND version=? AND snapshot=? AND created_by=? AND created_at=?)`, scope.accountGroupId, revisionId,
    source.entity_type, source.entity_id, source.version, source.snapshot, source.created_by, source.created_at)];
  const next: Record<string, unknown> = { ...lifecycleSnapshot(row), updated_at: now };
  const messages: D1PreparedStatement[] = [];
  let mutation: D1PreparedStatement;
  const recipients = [String(row.assigned_to || row.owner_username || username)];
  if (type === "work-item") {
    const requested = clip(snapshot.assignedTo ?? snapshot.assigned_to, 80) || String(row.assigned_to);
    if (requested) {
      const assigned = await checkAssignment(db, scope, projectId, String(row.assigned_to), requested);
      checks.push(...assigned.checks); next.assigned_to = assigned.contact.username; recipients.push(assigned.contact.username);
    }
    const status = ["pending", "snoozed", "completed", "rejected"].includes(String(snapshot.status)) ? String(snapshot.status) : String(row.status);
    Object.assign(next, { title: clip(snapshot.title, 180) || row.title, detail: snapshot.detail === undefined ? row.detail : clip(snapshot.detail, 2000), status,
      due_at: snapshot.dueAt === undefined && snapshot.due_at === undefined ? row.due_at : clip(snapshot.dueAt ?? snapshot.due_at, 30),
      priority: ["low", "medium", "high", "urgent"].includes(String(snapshot.priority)) ? snapshot.priority : row.priority,
      snoozed_until: status === "snoozed" ? date(snapshot.snoozedUntil ?? snapshot.snoozed_until ?? row.snoozed_until, true) : "", version: Number(row.version) + 1 });
    if (status !== row.status) next.completed_at = status === "completed" ? now : "";
    mutation = db.prepare(`UPDATE forge_action_items SET assigned_to=?,title=?,detail=?,status=?,due_at=?,priority=?,snoozed_until=?,version=version+1,updated_at=?
      WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''`).bind(next.assigned_to, next.title, next.detail, next.status, next.due_at,
        next.priority, next.snoozed_until, now, scope.accountGroupId, row.id, row.version);
    if (next.assigned_to !== row.assigned_to && String(next.assigned_to).toLowerCase() !== scope.actorUsername.toLowerCase()) messages.push(
      db.prepare(`INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,reference_id,metadata,created_at,read_at,sender_deleted,recipient_deleted)
        VALUES(?,?,?,?,?,'text',?,?,?,'',0,0)`).bind(scope.accountGroupId, crypto.randomUUID(), username, next.assigned_to,
          `历史版本恢复后，一项工作已转交给你：${next.title}`, row.id, json({ kind: "work-item", projectId }), now));
  } else if (type === "template") {
    Object.assign(next, { name: clip(snapshot.name, 180) || row.name, description: snapshot.description === undefined ? row.description : clip(snapshot.description, 800),
      scope: snapshot.scope === "shared" || snapshot.scope === "personal" ? snapshot.scope : row.scope,
      payload: snapshot.payload === undefined ? row.payload : json(snapshotObject(snapshot.payload)), version: version.version });
    mutation = db.prepare("UPDATE forge_templates SET name=?,description=?,scope=?,payload=?,version=?,updated_at=? WHERE account_group_id=? AND id=? AND status<>'archived'")
      .bind(next.name, next.description, next.scope, next.payload, next.version, now, scope.accountGroupId, row.id);
  } else {
    const payload = snapshot.payload === undefined ? snapshotObject(row.payload) : snapshotObject(snapshot.payload);
    const previous = snapshotObject(row.payload), assigned = await checkAssignment(db, scope, projectId,
      clip(previous.assignedTo, 80) || String(row.owner_username), clip(payload.assignedTo, 80) || String(row.owner_username));
    checks.push(...assigned.checks); payload.assignedTo = assigned.contact.username; recipients.push(assigned.contact.username);
    const recurrence = snapshot.recurrence ?? row.recurrence;
    if (!["weekly", "monthly", "quarterly", "yearly"].includes(String(recurrence))) throw expectedHttpError("invalid_request");
    Object.assign(next, { title: clip(snapshot.title, 180) || row.title, recurrence,
      next_run_at: date(snapshot.nextRunAt ?? snapshot.next_run_at ?? row.next_run_at, true), stop_at: date(snapshot.stopAt ?? snapshot.stop_at ?? row.stop_at),
      payload: json(payload), status: "paused" });
    // A historical schedule must be confirmed before automatic generation resumes.
    mutation = db.prepare("UPDATE forge_cycles SET title=?,recurrence=?,next_run_at=?,stop_at=?,status='paused',payload=?,updated_at=? WHERE account_group_id=? AND id=? AND status<>'archived'")
      .bind(next.title, next.recurrence, next.next_run_at, next.stop_at, next.payload, now, scope.accountGroupId, row.id);
  }
  const statements = [mutation, lifecycleRevision(db, scope, type, row.id, version.version, next, `恢复版本 ${source.version}`),
    ...messages, ...tenantActivityStatements(db, scope, { projectId, entityType: type, entityId: row.id, action: "restore-version", summary: "恢复企业记录历史版本", detail: "" }),
    lifecycleAudit(db, scope, "restore_revision", type, row.id, lifecycleSnapshot(row), { ...next, restoredFromRevisionId: source.id })];
  const requiredChanges = statements.map((_, i) => i);
  statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: recipients, projectIds: projectId ? [projectId] : [], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks, requiredChanges });
  return true;
}
