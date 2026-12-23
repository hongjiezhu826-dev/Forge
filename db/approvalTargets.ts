import { hasCompensationPermissions, hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import { tenantTransactionCheck } from "./tenantTransactions";

export type ApprovalTargetKind = "project" | "knowledge" | "compensation-model" | "deliverable" | "recruitment-offer";
export type ApprovalActor = { actorId: string; username: string; role: UserRole; accountGroup?: AccountGroupContext };
export type ApprovalSubject = { username: string; role: UserRole; platformRole?: string };
export type CanonicalApprovalTarget = {
  accountGroupId?: string; kind: ApprovalTargetKind; id: string; projectId: string; ownerUsername: string;
  title: string; sourcePath: string; status: string; snapshotBefore?: Record<string, unknown>;
  snapshotAfter?: Record<string, unknown>; version?: number; relationId?: string; visibility?: string;
  updatedAt?: string; objectKey?: string;
};
export type ApprovalRecord = {
  id: string; requesterUsername: string; approverUsername: string; projectId: string;
  entityType: string; entityId: string; status: string; decidedAt?: string;
  snapshotBefore?: Record<string, unknown>; snapshotAfter?: Record<string, unknown>;
};
type TargetInput = Record<string, unknown> & { target?: { kind?: unknown; id?: unknown } };
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const record = (value: unknown): Record<string, unknown> => {
  try { const parsed = JSON.parse(String(value || "{}")); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
};
export function approvalTargetInvalid() {
  return new DomainError({ code: "APPROVAL_TARGET_INVALID", status: 400, publicMessage: "无法确认指定的审批对象。", reasonCode: "approval_target_invalid" });
}
export function approvalTargetUnavailable() {
  return new DomainError({ code: "APPROVAL_TARGET_UNAVAILABLE", status: 409, publicMessage: "审批对象已变更，请刷新并重新发起审批。", reasonCode: "approval_target_unavailable" });
}
function targetAccessDenied() {
  return new DomainError({ code: "APPROVAL_TARGET_ACCESS_DENIED", status: 403, publicMessage: "无法访问指定的审批对象。", reasonCode: "approval_target_access_denied" });
}
export function assertActiveApprovalTarget(kind: string) {
  if (kind === "compensation-model") throw new DomainError({ code: "MODULE_REMOVED", status: 410,
    publicMessage: "该模块已移除。", reasonCode: "module_removed" });
}
export function canManageCompensationModels(role: UserRole) {
  return hasCompensationPermissions(role);
}
export function canAccessCompensationModels(role: UserRole) { return hasCompensationPermissions(role); }
export function approvalSubject(scope: TenantScope): ApprovalSubject {
  return { username: scope.actorUsername, role: scope.effectiveRole, platformRole: scope.platformRole };
}

/** Pure policy only; all persisted access also checks current enterprise and canonical parents. */
export function canManageApprovalTarget(actor: ApprovalSubject, target: CanonicalApprovalTarget, projectRole: string | null) {
  if (!actor.username.trim() || actor.role === "visitor") return false;
  const own = target.ownerUsername.toLowerCase() === actor.username.toLowerCase();
  if (target.kind === "knowledge") return actor.platformRole === "platform_owner"
    || (target.visibility === "personal" ? own : own || hasOwnerPermissions(actor.role));
  if (target.kind === "compensation-model") return false;
  if (target.kind === "project") return hasOwnerPermissions(actor.role) || Boolean(projectRole);
  if (hasOwnerPermissions(actor.role)) return true;
  if (!projectRole || (actor.role === "admin" && projectRole !== "pm")) return false;
  const manager = ["sponsor", "pm", "pmo"].includes(projectRole);
  return (target.visibility === "project" || manager) && (manager || own);
}

export async function resolveApprovalTarget(db: D1Database, input: TargetInput, accountGroup?: AccountGroupContext, allowFinalized = false): Promise<CanonicalApprovalTarget> {
  const scope = await projectScope(db, undefined, accountGroup);
  const kind = clip(input.target?.kind ?? input.kind ?? input.entityType, 50);
  const id = clip(input.target?.id ?? input.id ?? input.entityId, 160);
  if (!id || !["project", "knowledge", "compensation-model", "deliverable"].includes(kind)) throw approvalTargetInvalid();
  let row: Record<string, unknown> | null;
  let target: CanonicalApprovalTarget;
  if (kind === "project") {
    row = await db.prepare("SELECT id,name,status,version,updated_at FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(scope.accountGroupId, id).first<Record<string, unknown>>();
    if (!row) throw expectedHttpError("resource_not_found");
    target = { kind, id, projectId: id, ownerUsername: "", title: String(row.name),
      sourcePath: `/projects?id=${encodeURIComponent(id)}`, status: String(row.status), version: Number(row.version) || 1 };
  } else if (kind === "knowledge") {
    row = await db.prepare(`SELECT k.* FROM knowledge_items k WHERE k.account_group_id=? AND k.id=?
      AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=k.account_group_id AND z.id=k.id)`)
      .bind(scope.accountGroupId, id).first<Record<string, unknown>>();
    if (!row) throw expectedHttpError("resource_not_found");
    target = { kind, id, projectId: "", ownerUsername: String(row.owner_username), title: String(row.title),
      sourcePath: `/knowledge?focus=${encodeURIComponent(id)}`, status: String(row.status), visibility: String(row.visibility) };
  } else if (kind === "deliverable") {
    row = await db.prepare(`SELECT d.* FROM project_deliverables d
      JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id AND p.deleted_at=''
      JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.id=d.task_id AND a.project_id=p.id AND a.deleted_at='' AND a.item_type<>'approval'
      WHERE d.account_group_id=? AND d.id=?`).bind(scope.accountGroupId, id).first<Record<string, unknown>>();
    if (!row || !storedObjectBelongsToGroup(scope.accountGroupId, String(row.source_object_key))) throw expectedHttpError("resource_not_found");
    target = { kind, id, projectId: String(row.project_id), ownerUsername: String(row.uploader_username), title: String(row.source_name),
      sourcePath: `/projects?id=${encodeURIComponent(String(row.project_id))}&deliverable=${encodeURIComponent(id)}`,
      status: String(row.acceptance_status), version: Number(row.version) || 1, visibility: String(row.visibility), relationId: String(row.task_id),
      objectKey: String(row.source_object_key) };
  } else {
    row = await db.prepare(`SELECT m.* FROM compensation_models m JOIN project_hubs p ON p.account_group_id=m.account_group_id AND p.id=m.project_id AND p.deleted_at=''
      WHERE m.account_group_id=? AND m.id=?`).bind(scope.accountGroupId, id).first<Record<string, unknown>>();
    if (!row) throw expectedHttpError("resource_not_found");
    target = { kind: "compensation-model", id, projectId: String(row.project_id), ownerUsername: String(row.username), title: String(row.name),
      sourcePath: `/compensation?focus=${encodeURIComponent(id)}`, status: String(row.status), version: Number(row.version) || 1 };
  }
  target.accountGroupId = scope.accountGroupId;
  target.updatedAt = String(row.updated_at);
  target.snapshotBefore = { ...(target.kind === "deliverable" ? { acceptanceStatus: target.status } : { status: target.status }),
    ...(target.version !== undefined ? { version: target.version } : {}), ...(target.visibility ? { visibility: target.visibility } : {}),
    ...(target.relationId ? { relationId: target.relationId } : {}),
    ...(target.kind === "compensation-model" ? { parameters: record(row.parameters) } : {}), updatedAt: target.updatedAt };
  target.snapshotAfter = target.kind === "project" ? {} : target.kind === "deliverable" ? { acceptanceStatus: "accepted" }
    : { status: target.kind === "knowledge" ? "approved" : "active" };
  await assertApprovalSubjectAccess(db, scope, approvalSubject(scope), target);
  if ((target.kind === "deliverable" && !allowFinalized && target.status !== "pending")
    || (target.kind === "compensation-model" && target.status === "archived")) throw approvalTargetUnavailable();
  await revalidateTenantScope(db, scope);
  return target;
}

/** Built only with a verified current actor or a canonical tenant contact; never with client-supplied roles. */
function targetGuard(scope: TenantScope, actor: ApprovalSubject, target: CanonicalApprovalTarget) {
  if (target.accountGroupId !== scope.accountGroupId || actor.role === "visitor") return { sql: "0=1", bindings: [] };
  const member = `EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=t.account_group_id AND m.project_id=t.id AND lower(m.username)=lower(?) AND m.status='active')`;
  if (target.kind === "project") return {
    sql: `EXISTS(SELECT 1 FROM project_hubs t WHERE t.account_group_id=? AND t.id=? AND t.deleted_at='' AND t.version=? AND t.status=? AND t.updated_at=? AND (?=1 OR ${member}))`,
    bindings: [scope.accountGroupId, target.id, target.version, target.status, target.updatedAt, hasOwnerPermissions(actor.role) ? 1 : 0, actor.username],
  };
  if (target.kind === "knowledge") return {
    sql: `EXISTS(SELECT 1 FROM knowledge_items t WHERE t.account_group_id=? AND t.id=? AND t.owner_username=? AND t.visibility=? AND t.status=? AND t.updated_at=?
      AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=t.account_group_id AND z.id=t.id)
      AND (?=1 OR lower(t.owner_username)=lower(?) OR (?=1 AND t.visibility<>'personal')))`,
    bindings: [scope.accountGroupId, target.id, target.ownerUsername, target.visibility, target.status, target.updatedAt,
      actor.platformRole === "platform_owner" ? 1 : 0, actor.username, hasOwnerPermissions(actor.role) ? 1 : 0],
  };
  if (target.kind === "deliverable") return {
    sql: `EXISTS(SELECT 1 FROM project_deliverables t
      JOIN project_hubs p ON p.account_group_id=t.account_group_id AND p.id=t.project_id AND p.deleted_at=''
      JOIN forge_action_items a ON a.account_group_id=t.account_group_id AND a.id=t.task_id AND a.project_id=p.id AND a.deleted_at='' AND a.item_type<>'approval'
      LEFT JOIN project_members m ON m.account_group_id=t.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
      WHERE t.account_group_id=? AND t.id=? AND t.project_id=? AND t.task_id=? AND t.uploader_username=? AND t.version=? AND t.acceptance_status=? AND t.visibility=?
        AND t.source_object_key=? AND t.updated_at=? AND (?=1 OR (m.username IS NOT NULL
          AND (?<>'admin' OR m.project_role='pm')
          AND (t.visibility='project' OR m.project_role IN ('sponsor','pm','pmo'))
          AND (m.project_role IN ('sponsor','pm','pmo') OR lower(t.uploader_username)=lower(?)))))`,
    bindings: [actor.username, scope.accountGroupId, target.id, target.projectId, target.relationId, target.ownerUsername, target.version, target.status,
      target.visibility, target.objectKey, target.updatedAt, hasOwnerPermissions(actor.role) ? 1 : 0, actor.role, actor.username],
  };
  return {
    sql: `EXISTS(SELECT 1 FROM compensation_models t
      JOIN project_hubs p ON p.account_group_id=t.account_group_id AND p.id=t.project_id AND p.deleted_at=''
      LEFT JOIN project_members m ON m.account_group_id=t.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
      WHERE t.account_group_id=? AND t.id=? AND t.project_id=? AND t.username=? AND t.version=? AND t.status=? AND t.updated_at=?
        AND ?=1 AND (?=1 OR lower(t.username)=lower(?) OR m.username IS NOT NULL))`,
    bindings: [actor.username, scope.accountGroupId, target.id, target.projectId, target.ownerUsername, target.version, target.status, target.updatedAt,
      canManageCompensationModels(actor.role) ? 1 : 0, hasOwnerPermissions(actor.role) ? 1 : 0, actor.username],
  };
}
export function prepareApprovalTargetCheck(db: D1Database, scope: TenantScope, actor: ApprovalSubject, target: CanonicalApprovalTarget) {
  const guard = targetGuard(scope, actor, target);
  return tenantTransactionCheck(db, guard.sql, ...guard.bindings);
}
export async function assertApprovalSubjectAccess(db: D1Database, scope: TenantScope, actor: ApprovalSubject, target: CanonicalApprovalTarget) {
  const guard = targetGuard(scope, actor, target);
  if (!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw targetAccessDenied();
}
export async function assertApprovalRequestAccess(db: D1Database, actor: ApprovalActor, target: CanonicalApprovalTarget) {
  const scope = await projectScope(db, actor.username, actor.accountGroup, actor.role);
  if (actor.actorId !== scope.actorUserId) throw targetAccessDenied();
  await assertApprovalSubjectAccess(db, scope, approvalSubject(scope), target);
}
export async function assertApprovalDecisionAccess(db: D1Database, actor: ApprovalActor, approval: ApprovalRecord, target: CanonicalApprovalTarget) {
  if (approval.entityType !== target.kind || approval.entityId !== target.id || approval.projectId !== target.projectId) throw approvalTargetInvalid();
  await assertApprovalRequestAccess(db, actor, target);
  if (!hasOwnerPermissions(actor.role) && approval.approverUsername.toLowerCase() !== actor.username.toLowerCase()) throw targetAccessDenied();
}

export function assertApprovalSnapshot(approval: ApprovalRecord, target: CanonicalApprovalTarget, decision?: string) {
  if (approval.entityType !== target.kind || approval.entityId !== target.id || approval.projectId !== target.projectId) throw approvalTargetInvalid();
  const before = approval.snapshotBefore ?? {};
  const originalStatus = String(target.kind === "deliverable" ? before.acceptanceStatus : before.status);
  const expected = !decision || target.kind === "project" ? originalStatus : target.kind === "deliverable"
    ? decision === "approved" ? "accepted" : "returned"
    : target.kind === "compensation-model" ? decision === "approved" ? "active" : "draft"
      : decision === "approved" ? "approved" : originalStatus;
  if (target.status !== expected || (target.version !== undefined && Number(before.version) !== target.version)
    || (before.visibility !== undefined && before.visibility !== target.visibility)
    || (before.relationId !== undefined && before.relationId !== target.relationId)
    || (before.updatedAt !== undefined && target.updatedAt !== (decision && target.kind !== "project" ? approval.decidedAt : before.updatedAt))) throw approvalTargetUnavailable();
}
export async function resolveApprovalRetryTarget(db: D1Database, approval: ApprovalRecord, decision: string, accountGroup?: AccountGroupContext) {
  if (approval.status !== decision) throw approvalTargetUnavailable();
  const target = await resolveApprovalTarget(db, { kind: approval.entityType, id: approval.entityId }, accountGroup, true);
  assertApprovalSnapshot(approval, target, decision);
  return target;
}
export function prepareApprovedTargetMutation(db: D1Database, scope: TenantScope, approval: ApprovalRecord & { decision: string; decidedBy: string }, target: CanonicalApprovalTarget, now: string) {
  assertActiveApprovalTarget(target.kind);
  if (target.kind === "knowledge") return db.prepare(`UPDATE knowledge_items SET status=?,updated_at=? WHERE account_group_id=? AND id=? AND status=? AND updated_at=?
    AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=knowledge_items.account_group_id AND z.id=knowledge_items.id)`)
    .bind(approval.decision === "approved" ? "approved" : target.status, now, scope.accountGroupId, target.id, target.status, target.updatedAt);
  if (target.kind === "deliverable") return db.prepare(`UPDATE project_deliverables SET acceptance_status=?,acceptance_note='',decided_by=?,decided_at=?,updated_at=?
    WHERE account_group_id=? AND id=? AND project_id=? AND task_id=? AND version=? AND acceptance_status=? AND updated_at=?`)
    .bind(approval.decision === "approved" ? "accepted" : "returned", approval.decidedBy, now, now, scope.accountGroupId, target.id, target.projectId, target.relationId, target.version, target.status, target.updatedAt);
  return db.prepare("UPDATE project_hubs SET updated_at=updated_at WHERE account_group_id=? AND id=? AND deleted_at='' AND version=? AND status=? AND updated_at=?")
    .bind(scope.accountGroupId, target.id, target.version, target.status, target.updatedAt);
}
