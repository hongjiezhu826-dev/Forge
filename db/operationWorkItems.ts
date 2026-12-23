import { env } from "cloudflare:workers";
import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { projectScope } from "./projectTenancy";
import { findTenantContact, tenantContactCheck, type TenantContact } from "./tenantDirectory";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { OperationConflictError, operationAccessDenied } from "./operationErrors";
import {completePerformanceInboxAction} from './performance/operationsAccess';
import {ordinaryTaskPredicate} from '../lib/feishu/taskPolicy';
import { workflowWorkItemSources } from "../lib/operations/workItemPolicy";

const workflowSourceSql = workflowWorkItemSources.map(source => `,'${source}'`).join("");
const database = () => (env as { DB?: D1Database }).DB ?? null;
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
function json(value: unknown) {
  const result = JSON.stringify(value ?? {});
  if (result.length > 350_000) throw expectedHttpError("payload_too_large");
  return result;
}

/** Project alias p, same enterprise. Administrative maintenance still requires the project's PM role. */
export function projectPermission(scope: TenantScope, management = false) {
  return { sql: `p.account_group_id=? AND p.deleted_at='' AND ?<>'visitor' AND (?=1 OR EXISTS(
    SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
      ${management ? "AND m.project_role IN ('sponsor','pm','pmo')" : ""}))`,
  bindings: [scope.accountGroupId, scope.effectiveRole, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    scope.actorUsername] };
}

export function workItemPermission(scope: TenantScope, action: "update" | "delete", archived = false) {
  const member = projectPermission(scope, false);
  const manager = projectPermission(scope, true);
  const related = action === "delete" ? "lower(a.created_by)=lower(?)" : "(lower(a.created_by)=lower(?) OR lower(a.assigned_to)=lower(?))";
  const relatedBindings = action === "delete" ? [scope.actorUsername] : [scope.actorUsername, scope.actorUsername];
  return { sql: `a.account_group_id=? AND a.deleted_at${archived ? "<>" : "="}'' AND a.item_type<>'approval'
    AND a.source_type NOT IN('approval','performance'${archived ? "" : workflowSourceSql}) AND ?<>'visitor' AND (
    (a.project_id='' AND (?=1 OR ${related})) OR (a.project_id<>'' AND EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=a.project_id
      AND p.account_group_id=a.account_group_id AND ${member.sql} AND (?=1 OR ${related}${action === "delete" ? ` OR (${manager.sql})` : ""}))))`,
  bindings: [scope.accountGroupId, scope.effectiveRole, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    ...relatedBindings, ...member.bindings, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    ...relatedBindings, ...(action === "delete" ? manager.bindings : [])] };
}

export async function assigneeChecks(db: D1Database, scope: TenantScope, projectId: string, username: string) {
  const contact = await findTenantContact(db, scope, username);
  if (!contact || contact.role === "visitor") throw expectedHttpError("resource_not_found");
  const checks = [tenantContactCheck(db, scope, contact)];
  if (projectId) {
    const predicate = `(?=1 OR EXISTS(SELECT 1 FROM project_members m JOIN project_hubs p ON p.account_group_id=m.account_group_id AND p.id=m.project_id
      WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(?) AND m.status='active' AND p.deleted_at=''))`;
    const bindings = [hasOwnerPermissions(contact.role) && contact.username.toLowerCase() === scope.actorUsername.toLowerCase() ? 1 : 0,
      scope.accountGroupId, projectId, contact.username];
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(...bindings).first()) throw operationAccessDenied();
    checks.push(tenantTransactionCheck(db, predicate, ...bindings));
  }
  return { contact, checks };
}

function sourcePredicate(scope: TenantScope, type: string, id: string, projectId: string) {
  const bindings = [scope.accountGroupId, id, projectId];
  switch (type) {
    case "manual": return { sql: "?=''", bindings: [id] };
    case "project-action": return { sql: "?<>'' AND ?=?", bindings: [projectId, id, projectId] };
    case "cycle": return { sql: "EXISTS(SELECT 1 FROM forge_cycles WHERE account_group_id=? AND id=? AND project_id=? AND status='active')", bindings };
    case "import": return { sql: "EXISTS(SELECT 1 FROM forge_import_batches WHERE account_group_id=? AND id=? AND target_id=? AND destination IN ('project-actions','risk-actions'))", bindings };
    default: return { sql: "0=1", bindings: [] };
  }
}

async function writeAudit(db: D1Database, scope: TenantScope, item: Record<string, unknown>, action: "create" | "update" | "delete", detail: string, contacts: string[]) {
  const id = String(item.id);
  const projectId = String(item.projectId ?? item.project_id ?? "");
  const verb = action === "create" ? "创建" : action === "update" ? "更新" : "删除";
  return [db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    VALUES(?,?,'work-item',?,(SELECT COALESCE(MAX(version),0)+1 FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='work-item' AND entity_id=?),?,?,?,?)`)
    .bind(scope.accountGroupId, crypto.randomUUID(), id, scope.accountGroupId, id, json(item), detail, scope.actorUsername, new Date().toISOString()),
  ...(projectId ? tenantActivityStatements(db, scope, { projectId, entityType: "work-item", entityId: id, action,
    summary: `${verb}任务：${String(item.title || "未命名事项")}`, detail }) : []),
  await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: contacts, projectIds: projectId ? [projectId] : [] })];
}

function assignmentMessage(db: D1Database, scope: TenantScope, item: { id: string; title: string; projectId: string; assignedTo: string }, transfer = false) {
  if (item.assignedTo.toLowerCase() === scope.actorUsername.toLowerCase()) return [];
  // Assignee membership and project access are checked by the same task transaction.
  return [db.prepare(`INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,reference_id,metadata,created_at,read_at,sender_deleted,recipient_deleted)
    VALUES(?,?,?,?,?,'text',?,?,?,'',0,0)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, item.assignedTo,
      `${transfer ? "一项工作已转交给你" : "你收到一项新工作"}：${item.title}`, item.id, json({ kind: "work-item", projectId: item.projectId }), new Date().toISOString())];
}

async function inputScope(db: D1Database, username: string, role: UserRole, accountGroup?: AccountGroupContext, actorId?: string) {
  const scope = await projectScope(db, username, accountGroup, role);
  if (actorId && actorId !== scope.actorUserId) throw operationAccessDenied();
  if (scope.effectiveRole === "visitor") throw operationAccessDenied();
  return scope;
}

export async function createWorkItem(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await inputScope(db, username, role, accountGroup, clip(input.__authenticatedActorId, 128));
  const projectId = clip(input.projectId, 100);
  const assigned = await assigneeChecks(db, scope, projectId, clip(input.assignedTo, 80) || scope.actorUsername);
  const checks = [...assigned.checks];
  if (projectId) {
    const access = projectPermission(scope, assigned.contact.username.toLowerCase() !== scope.actorUsername.toLowerCase());
    const predicate = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql})`;
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(projectId, ...access.bindings).first()) throw operationAccessDenied();
    checks.push(tenantTransactionCheck(db, predicate, projectId, ...access.bindings));
  }
  const now = new Date().toISOString();
  const item = { id: crypto.randomUUID(), createdBy: scope.actorUsername, assignedTo: assigned.contact.username,
    itemType: clip(input.itemType, 40) || "task", projectId, sourceType: clip(input.sourceType, 40) || "manual", sourceId: clip(input.sourceId, 160),
    title: clip(input.title, 180) || "未命名事项", detail: clip(input.detail, 2000), priority: ["low", "medium", "high", "urgent"].includes(String(input.priority)) ? String(input.priority) : "medium",
    status: "pending", dueAt: clip(input.dueAt, 30), snoozedUntil: "", deletedAt: "", metadata: input.metadata ?? {}, version: 1, createdAt: now, updatedAt: now };
  if (item.itemType === "approval") throw expectedHttpError("invalid_request");
  const source = sourcePredicate(scope, item.sourceType, item.sourceId, projectId);
  if (!await db.prepare(`SELECT 1 WHERE ${source.sql}`).bind(...source.bindings).first()) throw expectedHttpError("resource_not_found");
  checks.push(tenantTransactionCheck(db, source.sql, ...source.bindings));
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,snoozed_until,deleted_at,metadata,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?,'','',?,?,?)`).bind(scope.accountGroupId, item.id, item.createdBy, item.assignedTo, item.itemType, projectId, item.sourceType,
      item.sourceId, item.title, item.detail, item.priority, item.dueAt, json(item.metadata), now, now),
  ...await writeAudit(db, scope, item, "create", `创建待办；负责人：${item.assignedTo}`, [item.assignedTo]),
  ...(projectId ? [
    db.prepare("UPDATE project_hubs SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(now, scope.accountGroupId, projectId),
    tenantRequireChanges(db),
  ] : []),
  ...assignmentMessage(db, scope, item)], { checks, requiredChanges: [0, 1] });
  return item;
}

export async function updateWorkItem(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await inputScope(db, username, role, accountGroup, clip(input.__authenticatedActorId, 128));
  return updateWorkItemWithDb(db, scope, input);
}

export async function updateWorkItemWithDb(db: D1Database, scope: TenantScope, input: Record<string, unknown>, extraStatements: D1PreparedStatement[] = [], options: { checks?: D1PreparedStatement[]; claim?: boolean; now?: string; ordinaryOnly?: boolean } = {}) {
  if(typeof input.id!=='string'||!input.id||input.id!==input.id.trim()||input.id.length>512||/[\u0000-\u001f\u007f]/u.test(input.id))throw expectedHttpError('invalid_request');
  const id = input.id;
  const performanceItem=await db.prepare("SELECT id,title,assigned_to,due_at FROM forge_action_items WHERE account_group_id=? AND id=? AND source_type='performance' AND project_id='' AND deleted_at=''")
    .bind(scope.accountGroupId,id).first<{id:string;title:string;assigned_to:string;due_at:string}>();
  if(performanceItem){if(options.ordinaryOnly)throw operationAccessDenied();return completePerformanceInboxAction(db,scope,input,performanceItem);}
  const projectAccess = projectPermission(scope);
  const access = options.claim ? { sql: `a.account_group_id=? AND a.deleted_at='' AND a.assigned_to='' AND a.status IN ('pending','rejected','snoozed') AND a.project_id<>'' AND EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=a.project_id AND ${projectAccess.sql})`, bindings: [scope.accountGroupId,...projectAccess.bindings] } : workItemPermission(scope, "update");
  if(options.ordinaryOnly)access.sql+=` AND ${ordinaryTaskPredicate}`;
  const existing = await db.prepare(`SELECT a.* FROM forge_action_items a WHERE a.id=? AND ${access.sql}`).bind(id, ...access.bindings).first<Record<string, unknown>>();
  if (!existing) throw operationAccessDenied();
  const expectedVersion = Math.max(1, Number(input.expectedVersion) || Number(existing.version) || 1);
  if (Number(existing.version) !== expectedVersion) throw new OperationConflictError();
  const projectId = String(existing.project_id || "");
  const requestedAssignee = clip(input.assignedTo, 80) || String(existing.assigned_to);
  const reassign = requestedAssignee.toLowerCase() !== String(existing.assigned_to).toLowerCase();
  const checks = [...options.checks ?? [], tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_action_items a WHERE a.id=? AND a.version=? AND ${access.sql})`, id, expectedVersion, ...access.bindings)];
  let contact: TenantContact | undefined;
  if (reassign) {
    if (options.claim && requestedAssignee.toLowerCase() !== scope.actorUsername.toLowerCase()) throw operationAccessDenied();
    if (projectId && !options.claim) {
      const manager = projectPermission(scope, true);
      if (!await db.prepare(`SELECT 1 FROM project_hubs p WHERE p.id=? AND ${manager.sql}`).bind(projectId, ...manager.bindings).first()) throw operationAccessDenied();
      checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${manager.sql})`, projectId, ...manager.bindings));
    }
    const assigned = await assigneeChecks(db, scope, projectId, requestedAssignee);
    contact = assigned.contact; checks.push(...assigned.checks);
  }
  const assignedTo = contact?.username || String(existing.assigned_to);
  const status = ["pending", "snoozed", "completed", "rejected"].includes(String(input.status)) ? String(input.status) : String(existing.status);
  const snoozedUntil = status === "snoozed"
    ? input.snoozedUntil === undefined ? String(existing.snoozed_until) : clip(input.snoozedUntil, 30)
    : "";
  const title = clip(input.title, 180) || String(existing.title);
  const detail = input.detail === undefined ? String(existing.detail) : clip(input.detail, 2000);
  const dueAt = input.dueAt === undefined ? String(existing.due_at) : clip(input.dueAt, 30);
  const priority = ["low", "medium", "high", "urgent"].includes(String(input.priority)) ? String(input.priority) : String(existing.priority);
  const now = options.now ?? new Date().toISOString();
  let metadata = String(existing.metadata || '{}');
  const projectStatements: D1PreparedStatement[] = [];
  if (projectId) {
    const project = await db.prepare('SELECT version,payload FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at=\'\'').bind(scope.accountGroupId,projectId).first<{version:number;payload:string}>();
    if (!project) throw operationAccessDenied();
    checks.push(tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM project_hubs WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')",scope.accountGroupId,projectId,project.version));
    if (status !== existing.status && (status === "completed" || (status === "pending" && existing.status === "completed"))) {
      metadata = JSON.stringify({ ...JSON.parse(metadata), progress: status === "completed" ? 100 : 0 });
    }
    projectStatements.push(db.prepare('UPDATE project_hubs SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?').bind(now,scope.accountGroupId,projectId,project.version),
      tenantTransactionCheck(db,'changes()=1'),
      db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at) SELECT ?,?,'project',?,COALESCE(MAX(version),0)+1,?,?,?,? FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='project' AND entity_id=?`)
       .bind(scope.accountGroupId,crypto.randomUUID(),projectId,project.payload,`更新项目任务：${title}`,scope.actorUsername,now,scope.accountGroupId,projectId));
  }
  const snapshot: Record<string, unknown> = { ...existing, metadata, status, snoozed_until: snoozedUntil, assigned_to: assignedTo, title, detail, due_at: dueAt, priority, updated_at: now, version: expectedVersion + 1 };
  if (status !== existing.status) snapshot.completed_at = status === "completed" ? now : "";
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE forge_action_items SET status=?,snoozed_until=?,assigned_to=?,title=?,detail=?,due_at=?,priority=?,updated_at=?,metadata=?,version=version+1
    WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''`).bind(status, snoozedUntil, assignedTo, title, detail, dueAt, priority, now, metadata, scope.accountGroupId, id, expectedVersion),
  ...await writeAudit(db, scope, snapshot, "update", clip(input.changeNote, 320) || `状态变更为 ${status}`, [String(existing.assigned_to), assignedTo]),
  ...(reassign ? assignmentMessage(db, scope, { id, title, projectId, assignedTo }, true) : []), ...projectStatements, ...extraStatements],
  { checks, requiredChanges: [0, 1] });
  return { id, previousAssignee: String(existing.assigned_to), assignedTo, projectId, title, dueAt, status, version: expectedVersion + 1 };
}

export async function deleteWorkItem(username: string, role: UserRole, idValue: unknown, actorId?: string, accountGroup?: AccountGroupContext) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await inputScope(db, username, role, accountGroup, actorId);
  const id = clip(idValue, 80);
  const access = workItemPermission(scope, "delete");
  const existing = await db.prepare(`SELECT a.* FROM forge_action_items a WHERE a.id=? AND ${access.sql}`).bind(id, ...access.bindings).first<Record<string, unknown>>();
  if (!existing) throw operationAccessDenied();
  const now = new Date().toISOString(), projectId = String(existing.project_id || "");
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE forge_action_items SET deleted_at=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''`)
    .bind(now, now, scope.accountGroupId, id, existing.version),
  ...await writeAudit(db, scope, { ...existing, deleted_at: now, updated_at: now, version: Number(existing.version) + 1 }, "delete", "移入回收站", [String(existing.assigned_to)]),
  ...(projectId ? [
    db.prepare("UPDATE project_hubs SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(now, scope.accountGroupId, projectId),
    tenantRequireChanges(db),
  ] : [])], {
    checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_action_items a WHERE a.id=? AND a.version=? AND ${access.sql})`, id, existing.version, ...access.bindings)],
    requiredChanges: [0, 1],
  });
  return { id, projectId, title: String(existing.title || "") };
}
