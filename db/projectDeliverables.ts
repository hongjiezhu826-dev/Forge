import { env } from "cloudflare:workers";

import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { prepareTenantFileCompensationUpsert, storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope, projectAccessPredicate, type ProjectActor } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareUploadGroup } from "./projectDeliverableGroups";
import { prepareAcceptanceChecklistSnapshot } from "./projectAcceptance";
import { decisionPredicate, predicateCheck, requirePredicate } from "./projectDeliverableLensAccess";

export type DeliverableReview = {
  summary: string;
  readiness: "ready" | "revise" | "blocked";
  checks: Array<{ label: string; status: "pass" | "risk" | "missing"; evidence: string }>;
  gaps: string[];
  suggestions: string[];
  caseDraft?: {
    title: string;
    domain: string;
    summary: string;
    reuse: string;
    boundary: string;
    tags: string[];
  };
};

export type ProjectDeliverable = {
  id: string;
  projectId: string;
  taskId: string;
  uploaderUsername: string;
  note: string;
  sourceName: string;
  sourceObjectKey: string;
  sourceType: string;
  sourceSize: number;
  extractedText: string;
  visibility: "project" | "managers";
  version: number;
  aiStatus: "idle" | "reviewed" | "unavailable";
  aiReview: DeliverableReview | null;
  acceptanceStatus: "pending" | "accepted" | "returned";
  acceptanceNote: string;
  decidedBy: string;
  decidedAt: string;
  createdAt: string;
  updatedAt: string;
};

type Row = {
  id: string; project_id: string; task_id: string; uploader_username: string;
  note: string; source_name: string; source_object_key: string; source_type: string;
  source_size: number; extracted_text: string; visibility: string; version: number;
  ai_status: string; ai_review: string; acceptance_status: string;
  acceptance_note: string; decided_by: string; decided_at: string;
  created_at: string; updated_at: string;
};

function getD1() { return (env as { DB?: D1Database }).DB ?? null; }
function fromRow(row: Row): ProjectDeliverable {
  let aiReview: DeliverableReview | null = null;
  try { aiReview = row.ai_review ? JSON.parse(row.ai_review) as DeliverableReview : null; } catch {}
  return {
    id: row.id, projectId: row.project_id, taskId: row.task_id,
    uploaderUsername: row.uploader_username, note: row.note,
    sourceName: row.source_name, sourceObjectKey: row.source_object_key,
    sourceType: row.source_type, sourceSize: row.source_size,
    extractedText: row.extracted_text,
    visibility: row.visibility === "managers" ? "managers" : "project",
    version: row.version,
    aiStatus: row.ai_status === "reviewed" ? "reviewed" : row.ai_status === "unavailable" ? "unavailable" : "idle",
    aiReview,
    acceptanceStatus:
      row.acceptance_status === "accepted"
        ? "accepted"
        : row.acceptance_status === "returned"
          ? "returned"
          : "pending",
    acceptanceNote: row.acceptance_note,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function deliverableAccessDenied() {
  return new DomainError({ code: "OPERATIONS_ACCESS_DENIED", status: 403,
    publicMessage: "无法访问指定的运营对象。", reasonCode: "current_operation_access_denied" });
}

export function deliverableReadQuery(scope: TenantScope) {
  return { sql: `SELECT d.* FROM project_deliverables d
    JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id AND p.deleted_at=''
    JOIN forge_action_items a ON a.account_group_id=p.account_group_id AND a.project_id=p.id AND a.id=d.task_id
      AND a.deleted_at='' AND a.item_type<>'approval'
    LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
    WHERE d.account_group_id=? AND (?=1 OR (?<>'visitor' AND m.username IS NOT NULL
      AND (d.visibility='project' OR m.project_role IN ('sponsor','pm','pmo'))))`,
    bindings: [scope.actorUsername, scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.effectiveRole] };
}

export async function listProjectDeliverables(projectId: string, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  const query = deliverableReadQuery(scope);
  const rows = await db.prepare(`${query.sql} AND d.project_id=? ORDER BY d.created_at DESC`)
    .bind(...query.bindings, projectId).all<Row>();
  return (rows.results ?? []).filter((row) => storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key)).map(fromRow);
}

export async function getProjectDeliverable(id: string, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  const query = deliverableReadQuery(scope);
  const row = await db.prepare(`${query.sql} AND d.id=?`).bind(...query.bindings, id).first<Row>();
  return row && storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key) ? fromRow(row) : null;
}

type ProjectDeliverableCreateInput = Omit<ProjectDeliverable, "version" | "aiStatus" | "aiReview" | "acceptanceStatus" | "acceptanceNote" |
  "decidedBy" | "decidedAt" | "createdAt" | "updatedAt"> & {
  actorId: string; actorUsername: string; actorDisplayName: string; actorRole: UserRole; accountGroup?: AccountGroupContext;
  groupId?: string; groupTitle?: string;
};

export async function createProjectDeliverable(value: ProjectDeliverableCreateInput) {
  const db = getD1();
  if (!db) throw new Error("Deliverable storage is unavailable");
  const scope = await projectScope(db, value.actorUsername, value.accountGroup, value.actorRole);
  if (value.actorId !== scope.actorUserId || value.uploaderUsername.toLowerCase() !== scope.actorUsername.toLowerCase()
    || !storedObjectBelongsToGroup(scope.accountGroupId, value.sourceObjectKey)
    || !value.sourceObjectKey.startsWith(`account-groups/${scope.accountGroupId}/project-deliverables/${value.projectId}/${scope.actorUserId}/`))
    throw deliverableAccessDenied();
  const query = `SELECT a.id,m.project_role FROM project_hubs p JOIN forge_action_items a ON a.account_group_id=p.account_group_id
    AND a.project_id=p.id AND a.id=? AND a.deleted_at='' AND a.item_type<>'approval'
    JOIN forge_users u ON u.id=?
    LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND p.status NOT IN ('archived','completed') AND (?=1 OR (
      m.username IS NOT NULL AND ((m.project_role IN ('sponsor','pm','pmo') AND (?<>'admin' OR m.project_role='pm'))
        OR (?<>'admin' AND m.project_role='contributor'
          AND (lower(a.assigned_to)=lower(u.username) OR (u.display_name<>'' AND lower(a.assigned_to)=lower(u.display_name)))))))`;
  const bindings = [value.taskId, scope.actorUserId, scope.actorUsername, scope.accountGroupId, value.projectId,
    hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.effectiveRole, scope.effectiveRole];
  const access = await db.prepare(query).bind(...bindings).first<{ id: string; project_role: string }>();
  if (!access || scope.effectiveRole === "visitor") throw deliverableAccessDenied();
  const visibility = value.visibility === "managers" && (hasOwnerPermissions(scope.effectiveRole) || ["sponsor", "pm", "pmo"].includes(access.project_role)) ? "managers" : "project";
  const now = new Date().toISOString();
  const grouping = prepareUploadGroup(db, scope, {projectId:value.projectId,taskId:value.taskId,deliverableId:value.id,groupId:value.groupId,groupTitle:value.groupTitle}, now);
  const results = await runTenantTransaction(db, scope, [
    db.prepare(`INSERT INTO project_deliverables(account_group_id,id,project_id,task_id,uploader_username,note,source_name,source_object_key,
      source_type,source_size,extracted_text,visibility,version,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,COALESCE(MAX(version),0)+1,?,? FROM project_deliverables
      WHERE account_group_id=? AND project_id=? AND task_id=? RETURNING *`)
      .bind(scope.accountGroupId, value.id, value.projectId, value.taskId, scope.actorUsername, value.note, value.sourceName,
        value.sourceObjectKey, value.sourceType, value.sourceSize, value.extractedText, visibility, now, now,
        scope.accountGroupId, value.projectId, value.taskId),
    ...grouping.statements,
    ...tenantActivityStatements(db, scope, { projectId: value.projectId, entityType: "deliverable", entityId: value.id,
      action: "submit", summary: `提交交付物：${value.sourceName}`, detail: value.note }),
  ], { checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${query}) current WHERE COALESCE(current.project_role,'')=?)`,
    ...bindings, access.project_role ?? ""), tenantObjectKeyReferenceCheck(db, scope, value.sourceObjectKey), ...grouping.checks], requiredChanges: [0] });
  // Return the committed row. A second authorization read could misreport a successful
  // registration as failure and make upload compensation delete its registered object.
  return fromRow(results[0].results[0] as Row);
}

export async function saveDeliverableReview(id: string, review: DeliverableReview, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  const item = await getProjectDeliverable(id, actor);
  if (!item) return null;
  const query = deliverableReadQuery(scope);
  await runTenantTransaction(db, scope, [
    db.prepare("UPDATE project_deliverables SET ai_status='reviewed',ai_review=?,updated_at=? WHERE account_group_id=? AND id=? AND updated_at=?")
      .bind(JSON.stringify(review), new Date().toISOString(), scope.accountGroupId, id, item.updatedAt),
  ], { checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${query.sql} AND d.id=?) current WHERE current.source_object_key=?)`,
    ...query.bindings, id, item.sourceObjectKey)], requiredChanges: [0] });
  return getProjectDeliverable(id, actor);
}

type DeliverableDecisionActor = { username: string; actorId: string; actorRole: UserRole; deliverableId: string; accountGroup?: AccountGroupContext };

function deliverableDecisionQuery(scope: TenantScope) {
  return { sql: `SELECT a.*,d.id AS deliverable_id,d.project_id AS deliverable_project_id,d.task_id AS deliverable_task_id,
    d.source_name,d.uploader_username,d.ai_review,d.updated_at AS deliverable_updated_at,p.name AS project_name
    FROM project_deliverables d JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.id=d.task_id
      AND a.project_id=d.project_id AND a.deleted_at='' AND a.item_type<>'approval'
    JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id AND p.deleted_at=''
    WHERE d.account_group_id=? AND (?=1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id
      AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active' AND m.project_role IN ('pm','pmo')
      AND (?<>'admin' OR m.project_role='pm')))`,
    bindings: [scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.effectiveRole] };
}

export async function assertDeliverableDecisionAccess(input: DeliverableDecisionActor) {
  const db = getD1();
  if (!db) throw deliverableAccessDenied();
  const scope = await projectScope(db, input.username, input.accountGroup, input.actorRole);
  if (input.actorId !== scope.actorUserId || scope.effectiveRole === "visitor") throw deliverableAccessDenied();
  const query = deliverableDecisionQuery(scope);
  await requirePredicate(db, decisionPredicate(scope, input.deliverableId), true);
  const item = await db.prepare(`${query.sql} AND d.id=?`).bind(...query.bindings, input.deliverableId).first<Record<string, unknown>>();
  if (!item) throw deliverableAccessDenied();
  return { item, deliverableId: String(item.deliverable_id), projectId: String(item.deliverable_project_id),
    taskId: String(item.deliverable_task_id), projectName: String(item.project_name), taskName: String(item.title || "历史任务") };
}

export async function applyDeliverableDecisionToWorkItem(input: DeliverableDecisionActor & { decision: "accepted" | "returned"; note: string }) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, input.username, input.accountGroup, input.actorRole);
  const context = await assertDeliverableDecisionAccess(input);
  const { item, projectId, taskId } = context;
  if (!["accepted", "returned"].includes(input.decision)) throw expectedHttpError("invalid_request");
  if (!item.ai_review) throw expectedHttpError("state_conflict");
  const note = input.note.trim().slice(0, 2000);
  if (input.decision === "returned" && !note) throw expectedHttpError("invalid_request");
  const status = input.decision === "accepted" ? "completed" : "rejected";
  const now = new Date().toISOString();
  const query = deliverableDecisionQuery(scope);
  const accepted = input.decision === "accepted";
  const snapshot: Record<string, unknown> = { ...item, status, acceptanceNote: note, updatedAt: now };
  if (status !== item.status) snapshot.completed_at = accepted ? now : "";
  const message = accepted ? `${scope.actorUsername} 已接收 ${item.source_name}${note ? `：${note}` : "。"}`
    : `${scope.actorUsername} 退回了 ${item.source_name}。修改要求：${note}`;
  await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE project_deliverables SET acceptance_status=?,acceptance_note=?,decided_by=?,decided_at=?,updated_at=?
      WHERE account_group_id=? AND id=? AND project_id=? AND task_id=? AND updated_at=?`)
      .bind(input.decision, note, scope.actorUsername, now, now, scope.accountGroupId, input.deliverableId, projectId, taskId, item.deliverable_updated_at),
    db.prepare("UPDATE forge_action_items SET status=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND project_id=? AND version=? AND deleted_at=''")
      .bind(status, now, scope.accountGroupId, taskId, projectId, item.version),
    prepareAcceptanceChecklistSnapshot(db, scope, input.deliverableId, input.decision, now),
    db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
      SELECT ?,?,'work-item',?,COALESCE(MAX(version),0)+1,?,?,?,? FROM forge_entity_revisions
      WHERE account_group_id=? AND entity_type='work-item' AND entity_id=?`)
      .bind(scope.accountGroupId, crypto.randomUUID(), taskId, JSON.stringify(snapshot),
        accepted ? "交付验收通过并完成任务" : "交付退回并标记受阻", scope.actorUsername, now, scope.accountGroupId, taskId),
    ...tenantActivityStatements(db, scope, { projectId, entityType: "deliverable", entityId: input.deliverableId,
      action: input.decision, summary: `${accepted ? "接收" : "退回"}交付物：${item.source_name}`, detail: note }),
    db.prepare(`INSERT INTO project_notifications(account_group_id,id,project_id,recipient_username,actor_username,notification_type,title,message,deliverable_id,read_at,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,'',? WHERE EXISTS(SELECT 1 FROM forge_users u WHERE lower(u.username)=lower(?) AND u.status='active'
        AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships gm
          WHERE gm.user_id=u.id AND gm.account_group_id=? AND gm.status='active' AND gm.role<>'visitor'))
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`)
      .bind(scope.accountGroupId, `PN-${crypto.randomUUID()}`, projectId, item.uploader_username, scope.actorUsername,
        accepted ? "deliverable_accepted" : "deliverable_returned", `交付物已${accepted ? "接收" : "退回"}｜${context.taskName}`,
        message, input.deliverableId, now, item.uploader_username, scope.accountGroupId),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [String(item.uploader_username)], projectIds: [projectId], includePrivileged: true }),
  ], { requiredChanges: [0, 1], checks: [predicateCheck(db, decisionPredicate(scope, input.deliverableId)), tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM (${query.sql} AND d.id=?) current WHERE current.deliverable_project_id=? AND current.deliverable_task_id=? AND current.ai_review=?)`,
    ...query.bindings, input.deliverableId, projectId, taskId, item.ai_review)] });
  return { projectName: context.projectName, taskName: context.taskName };
}

export async function decideProjectDeliverable(input: { id: string; decision: "accepted" | "returned"; note: string; decidedBy: string; accountGroup?: AccountGroupContext }) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, input.decidedBy, input.accountGroup);
  await applyDeliverableDecisionToWorkItem({ username: input.decidedBy, actorId: scope.actorUserId, actorRole: scope.effectiveRole,
    accountGroup: scope, deliverableId: input.id, decision: input.decision, note: input.note });
  return getProjectDeliverable(input.id, { username: input.decidedBy, role: scope.effectiveRole, accountGroup: scope });
}

export async function deleteProjectDeliverable(id: string, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  const item = await getProjectDeliverable(id, actor);
  if (!item) return false;
  const access = projectAccessPredicate(scope, true);
  const allowed = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    AND (${access.sql} OR lower(?)=lower(?)))`;
  const bindings = [scope.accountGroupId, item.projectId, ...access.bindings, item.uploaderUsername, scope.actorUsername];
  if (!await db.prepare(`SELECT 1 WHERE ${allowed}`).bind(...bindings).first()) throw deliverableAccessDenied();
  const claim = await prepareTenantFileCompensationUpsert(db, scope, { kind: "delete-unregistered-object",
    objectKey: item.sourceObjectKey, domain: "deliverable", recordId: id, reasonCode: "deliverable_deleted" });
  const read = deliverableReadQuery(scope);
  const result = await runTenantTransaction(db, scope, [
    claim.statement,
    db.prepare("DELETE FROM project_notifications WHERE account_group_id=? AND project_id=? AND deliverable_id=?")
      .bind(scope.accountGroupId, item.projectId, id),
    db.prepare("DELETE FROM project_deliverables WHERE account_group_id=? AND id=? AND source_object_key=? AND updated_at=?")
      .bind(scope.accountGroupId, id, item.sourceObjectKey, item.updatedAt),
    ...tenantActivityStatements(db, scope, { projectId: item.projectId, entityType: "deliverable", entityId: id,
      action: "delete", summary: `删除交付物：${item.sourceName}`, detail: "" }),
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [item.projectId], includePrivileged: true }),
  ], { requiredChanges: [0, 2], checks: [tenantTransactionCheck(db, allowed, ...bindings),
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${read.sql} AND d.id=?) current)`, ...read.bindings, id)] });
  return Number(result[2]?.meta.changes ?? 0) > 0;
}
