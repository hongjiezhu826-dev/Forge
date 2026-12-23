import { env } from "cloudflare:workers";
import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { findTenantContact, tenantContactCheck } from "./tenantDirectory";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { operationAccessDenied } from "./operationErrors";
import { approvalSubject, assertActiveApprovalTarget, assertApprovalSubjectAccess, assertApprovalSnapshot, prepareApprovalTargetCheck,
  prepareApprovedTargetMutation, resolveApprovalTarget, resolveApprovalRetryTarget,
  type ApprovalRecord, type ApprovalSubject, type CanonicalApprovalTarget } from "./approvalTargets";

const database = () => (env as { DB?: D1Database }).DB;
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const json = (value: unknown) => JSON.stringify(value ?? {});
function record(value: unknown): Record<string, unknown> {
  try { const parsed = JSON.parse(String(value || "{}")); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}
function decisionConflict() {
  return new DomainError({ code: "APPROVAL_DECISION_CONFLICT", status: 409, publicMessage: "该审批已完成最终决定。", reasonCode: "approval_decision_conflict" });
}
async function inputScope(db: D1Database, username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const scope = await projectScope(db, username, context, role);
  if (scope.effectiveRole === "visitor" || (input.__authenticatedActorId !== undefined && input.__authenticatedActorId !== scope.actorUserId)) throw operationAccessDenied();
  return scope;
}
function approvalRecord(row: Record<string, unknown>): ApprovalRecord {
  return { id: String(row.id), requesterUsername: String(row.requester_username), approverUsername: String(row.approver_username),
    projectId: String(row.project_id), entityType: String(row.entity_type), entityId: String(row.entity_id), status: String(row.status),
    decidedAt: String(row.decided_at), snapshotBefore: record(row.snapshot_before), snapshotAfter: record(row.snapshot_after) };
}
async function approvalRow(db: D1Database, scope: TenantScope, id: string) {
  const row = await db.prepare("SELECT * FROM forge_approvals WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, id).first<Record<string, unknown>>();
  if (!row) throw expectedHttpError("resource_not_found");
  return row;
}
function assertQueue(scope: TenantScope, approval: ApprovalRecord) {
  if (!hasOwnerPermissions(scope.effectiveRole) && approval.approverUsername.toLowerCase() !== scope.actorUsername.toLowerCase()) throw operationAccessDenied();
}
async function recipient(db: D1Database, scope: TenantScope, username: string) {
  const contact = await findTenantContact(db, scope, username);
  if (!contact || contact.role === "visitor") return null;
  const row = await db.prepare("SELECT platform_role FROM forge_users WHERE id=?").bind(contact.userId).first<{ platform_role: string }>();
  if (!row) return null;
  const subject: ApprovalSubject = { username: contact.username, role: contact.role, platformRole: row.platform_role };
  return { contact, subject, checks: [tenantContactCheck(db, scope, contact),
    tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM forge_users WHERE id=? AND platform_role=?)", contact.userId, row.platform_role)] };
}
function message(db: D1Database, scope: TenantScope, to: string, approval: { id: string; title: string; projectId: string; sourcePath: string }, content: string) {
  if (to.toLowerCase() === scope.actorUsername.toLowerCase()) return [];
  return [db.prepare(`INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,reference_id,metadata,created_at,read_at,sender_deleted,recipient_deleted)
    VALUES(?,?,?,?,?,'text',?,?,?,'',0,0)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, to, `${content}：${approval.title}`,
      approval.id, json({ kind: "approval", projectId: approval.projectId, sourcePath: approval.sourcePath }), new Date().toISOString())];
}
async function audit(db: D1Database, scope: TenantScope, approval: { id: string; projectId: string; title: string }, action: string, detail: string, snapshot: unknown, contacts: string[]) {
  return [db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    VALUES(?,?,'approval',?,(SELECT COALESCE(MAX(version),0)+1 FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='approval' AND entity_id=?),?,?,?,?)`)
    .bind(scope.accountGroupId, crypto.randomUUID(), approval.id, scope.accountGroupId, approval.id, json(snapshot), detail, scope.actorUsername, new Date().toISOString()),
  ...tenantActivityStatements(db, scope, { projectId: approval.projectId, entityType: "approval", entityId: approval.id, action, summary: approval.title, detail }),
  await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: contacts, projectIds: approval.projectId ? [approval.projectId] : [], includePrivileged: true })];
}

/** Prepared effects for a caller-owned tenant transaction; authorization checks must travel with the statements. */
export async function prepareApprovalCreation(db: D1Database, scope: TenantScope, input: Record<string, unknown>) {
  assertActiveApprovalTarget(clip((input.target as { kind?: unknown } | undefined)?.kind ?? input.kind ?? input.entityType, 50));
  if (input.entityType === 'recruitment-offer' || (input.target as {kind?:unknown}|undefined)?.kind === 'recruitment-offer' || input.kind === 'recruitment-offer') throw expectedHttpError('invalid_request');
  await inputScope(db, scope.actorUsername, scope.effectiveRole, input, scope);
  const target = await resolveApprovalTarget(db, input, scope);
  const assigned = await recipient(db, scope, clip(input.approverUsername, 80) || scope.actorUsername);
  if (!assigned) throw expectedHttpError("resource_not_found");
  await assertApprovalSubjectAccess(db, scope, assigned.subject, target);
  const now = new Date().toISOString();
  const approval = { id: crypto.randomUUID(), requesterUsername: scope.actorUsername, approverUsername: assigned.contact.username,
    projectId: target.projectId, entityType: target.kind, entityId: target.id, sourcePath: target.sourcePath,
    title: clip(input.title, 180) || `审批：${target.title}`, status: "pending", snapshotBefore: target.snapshotBefore, snapshotAfter: target.snapshotAfter,
    evidence: clip(input.evidence, 4000), comment: "", dueAt: clip(input.dueAt, 30), decidedAt: "", createdAt: now, updatedAt: now };
  const statements = [
    db.prepare(`INSERT INTO forge_approvals(account_group_id,id,requester_username,approver_username,project_id,entity_type,entity_id,source_path,title,status,snapshot_before,snapshot_after,evidence,comment,due_at,decided_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?,?,'',?,'',?,?)`).bind(scope.accountGroupId, approval.id, scope.actorUsername, approval.approverUsername, target.projectId,
      target.kind, target.id, target.sourcePath, approval.title, json(target.snapshotBefore), json(target.snapshotAfter), approval.evidence, approval.dueAt, now, now),
    db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,metadata,created_at,updated_at)
      VALUES(?,?,?,?,'approval',?,'approval',?,?,?,'high','pending',?,?,?,?)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, approval.approverUsername,
      target.projectId, approval.id, approval.title, approval.evidence, approval.dueAt, json({ approvalId: approval.id, entityType: target.kind, entityId: target.id, projectId: target.projectId }), now, now),
    ...await audit(db, scope, approval, "request", `发起审批；审批人：${approval.approverUsername}`, approval, [scope.actorUsername, approval.approverUsername]),
    ...message(db, scope, approval.approverUsername, approval, "你收到一项审批"),
  ];
  return { approval, statements, requiredChanges: statements.map((_, index) => index).filter((index) => index !== 5),
    checks: [...assigned.checks, prepareApprovalTargetCheck(db, scope, approvalSubject(scope), target), prepareApprovalTargetCheck(db, scope, assigned.subject, target)] };
}

async function createApprovalInternal(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await inputScope(db, username, role, input, context);
  const prepared = await prepareApprovalCreation(db, scope, input);
  await runTenantTransaction(db, scope, prepared.statements, prepared);
  return prepared.approval;
}

function result(row: Record<string, unknown>, target: CanonicalApprovalTarget, status: string) {
  return { id: String(row.id), status, title: String(row.title), projectId: target.projectId, requesterUsername: String(row.requester_username), sourcePath: target.sourcePath };
}
async function replay(db: D1Database, scope: TenantScope, id: string, status: string) {
  await revalidateTenantScope(db, scope);
  const claim = await db.prepare(`SELECT c.decision FROM forge_approval_decision_claims c JOIN forge_approvals a
    ON a.account_group_id=c.account_group_id AND a.id=c.approval_id AND a.status=c.decision AND a.decided_at=c.decided_at
    WHERE c.account_group_id=? AND c.approval_id=? AND c.result_id=a.id`).bind(scope.accountGroupId, id).first<{ decision: string }>();
  if (!claim) return null;
  const row = await approvalRow(db, scope, id); const approval = approvalRecord(row);

  assertQueue(scope, approval);
  const target = await resolveApprovalRetryTarget(db, approval, claim.decision, scope);
  if (claim.decision !== status) throw decisionConflict();
  // Canonical fields only: persisted result_metadata is not an authority or a response cache.
  await revalidateTenantScope(db, scope);
  return result(row, target, claim.decision);
}

async function decideApprovalInternal(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await inputScope(db, username, role, input, context);
  const id = clip(input.id, 80); const status = String(input.status);
  if (!["approved", "rejected", "returned"].includes(status)) throw expectedHttpError("invalid_request");
  const row = await approvalRow(db, scope, id); const approval = approvalRecord(row);
  assertActiveApprovalTarget(approval.entityType);
  if (approval.entityType === 'recruitment-offer') {
    const {decideOfferApproval}=await import('./recruitment/offerApprovals');
    return decideOfferApproval(db,scope,{approvalId:id,expectedVersion:Number(input.expectedVersion),decision:status as 'approved'|'returned'|'rejected',comment:typeof input.comment==='string'?input.comment:'',requestKey:typeof input.requestKey==='string'?input.requestKey:''});
  }
  assertQueue(scope, approval);
  const previous = await replay(db, scope, id, status);
  if (previous) return previous;
  if (approval.status !== "pending") throw decisionConflict();
  const target = await resolveApprovalTarget(db, { kind: approval.entityType, id: approval.entityId }, scope);
  assertApprovalSnapshot(approval, target);
  const now = new Date().toISOString(); const output = result(row, target, status);
  const checks = [prepareApprovalTargetCheck(db, scope, approvalSubject(scope), target),
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_approvals WHERE account_group_id=? AND id=? AND status='pending'
      AND project_id=? AND entity_type=? AND entity_id=? AND approver_username=? AND requester_username=? AND snapshot_before=? AND updated_at=?)`,
    scope.accountGroupId, id, target.projectId, target.kind, target.id, approval.approverUsername, approval.requesterUsername, row.snapshot_before, row.updated_at),
    tenantTransactionCheck(db, `(SELECT COUNT(*) FROM forge_action_items WHERE account_group_id=? AND source_type='approval' AND source_id=? AND project_id=?
      AND assigned_to=? AND item_type='approval' AND status<>'completed' AND deleted_at='')=1`, scope.accountGroupId, id, target.projectId, approval.approverUsername)];
  const notifications: D1PreparedStatement[] = [];
  const requester = await recipient(db, scope, approval.requesterUsername);
  if (requester) {
    try {
      await assertApprovalSubjectAccess(db, scope, requester.subject, target);
      checks.push(...requester.checks, prepareApprovalTargetCheck(db, scope, requester.subject, target));
      notifications.push(...message(db, scope, requester.contact.username, output, status === "approved" ? "审批已通过" : status === "returned" ? "审批已退回" : "审批未通过"));
    } catch (cause) {
      if (!(cause instanceof DomainError && cause.status === 403)) throw cause;
      // A requester who lost access must not receive new target details.
    }
  }
  try {
    await runTenantTransaction(db, scope, [
      db.prepare(`INSERT INTO forge_approval_decision_claims(account_group_id,approval_id,decision,result_id,result_metadata,decided_by,decided_at,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, id, status, id, json(output), scope.actorUsername, now, now, now),
      prepareApprovedTargetMutation(db, scope, { ...approval, decision: status, decidedBy: scope.actorUsername }, target, now),
      db.prepare(`UPDATE forge_approvals SET status=?,comment=?,decided_at=?,updated_at=? WHERE account_group_id=? AND id=? AND status='pending'`)
        .bind(status, clip(input.comment, 2000), now, now, scope.accountGroupId, id),
      db.prepare(`UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1 WHERE account_group_id=? AND source_type='approval'
        AND source_id=? AND project_id=? AND assigned_to=? AND item_type='approval' AND status<>'completed' AND deleted_at=''`).bind(now, scope.accountGroupId, id, target.projectId, approval.approverUsername),
      ...await audit(db, scope, output, status, `审批${status}`, { ...output, comment: clip(input.comment, 2000), decidedAt: now }, [approval.requesterUsername, approval.approverUsername]),
      ...notifications,
    ], { checks, requiredChanges: [0, 1, 2, 3, 4] });
  } catch (cause) {
    const completed = await replay(db, scope, id, status);
    if (completed) return completed;
    throw cause;
  }
  return output;
}

async function operationResult<T>(pending: Promise<T>): Promise<T> {
  try { return await pending; }
  catch (cause) {
    if (cause instanceof DomainError && cause.code === "APPROVAL_TARGET_ACCESS_DENIED") throw operationAccessDenied();
    throw cause;
  }
}
export function createApproval(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  return operationResult(createApprovalInternal(username, role, input, context));
}
export function decideApproval(username: string, role: UserRole, input: Record<string, unknown>, context?: AccountGroupContext) {
  return operationResult(decideApprovalInternal(username, role, input, context));
}
