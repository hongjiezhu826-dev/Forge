import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { projectManager } from "./projectAuthorization";
import { projectPermission, assigneeChecks } from "./operationWorkItems";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { operationAccessDenied } from "./operationErrors";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import type { AutomationTrigger } from "./automations";

type Authorization = { username: string; role: UserRole; accountGroup?: AccountGroupContext };
export type TenantAutomationEvent = { projectId: string; triggerType: AutomationTrigger; triggerEventId: string; triggeredBy: string;
  inputSnapshot: Record<string, unknown>; authorization: Authorization };
const database = () => (env as { DB?: D1Database }).DB;
function object(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function readTenantAutomationSource(db: D1Database, scope: TenantScope, project: Record<string, unknown>, input: Pick<TenantAutomationEvent, "triggerType" | "inputSnapshot">) {
  const id = String(input.inputSnapshot.entityId || "").slice(0, 160), projectId = String(project.id), today = new Date().toISOString().slice(0, 10);
  if (input.triggerType === "task_overdue") {
    const row = await db.prepare(`SELECT * FROM forge_action_items WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='' AND item_type<>'approval' AND source_type<>'approval'`)
      .bind(scope.accountGroupId, projectId, id).first<Record<string, unknown>>();
    if (!row) throw expectedHttpError("resource_not_found");
    if (!row.due_at || String(row.due_at).slice(0, 10) >= today || !["pending", "snoozed"].includes(String(row.status))) return null;
    return { eventKey: `overdue:${id}:${today}`, recipient: String(row.assigned_to), snapshot: { entityType: "work-item", entityId: id, projectId,
      title: String(row.title), dueAt: String(row.due_at) }, checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_action_items
        WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='' AND item_type<>'approval' AND source_type<>'approval'
          AND status=? AND version=? AND assigned_to=? AND due_at=? AND title=? AND updated_at=?)`,
      scope.accountGroupId, projectId, id, row.status, row.version, row.assigned_to, row.due_at, row.title, row.updated_at)] };
  }
  if (input.triggerType === "deliverable_submitted") {
    const visibility = `(d.visibility='project' OR ?='owner' OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id
      AND m.project_id=d.project_id AND lower(m.username)=lower(?) AND m.status='active' AND m.project_role IN ('pm','pmo','sponsor')))`;
    const row = await db.prepare(`SELECT d.* FROM project_deliverables d JOIN forge_action_items a
      ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at='' AND a.item_type<>'approval' AND a.source_type<>'approval'
      WHERE d.account_group_id=? AND d.project_id=? AND d.id=? AND ${visibility}`)
      .bind(scope.accountGroupId, projectId, id, scope.effectiveRole, scope.actorUsername).first<Record<string, unknown>>();
    if (!row || !storedObjectBelongsToGroup(scope.accountGroupId, String(row.source_object_key))) throw expectedHttpError("resource_not_found");
    if (row.acceptance_status !== "pending") return null;
    return { eventKey: `deliverable:${id}`, recipient: "", snapshot: { entityType: "deliverable", entityId: id, projectId, taskId: row.task_id,
      title: row.note || row.source_name, submittedAt: row.created_at }, checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_deliverables d
        JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at='' AND a.item_type<>'approval' AND a.source_type<>'approval'
        WHERE d.account_group_id=? AND d.project_id=? AND d.id=? AND d.updated_at=? AND d.acceptance_status='pending' AND ${visibility}
          AND d.task_id=? AND d.source_object_key=? AND d.visibility=? AND d.note=? AND d.source_name=? AND d.version=?)`,
      scope.accountGroupId, projectId, id, row.updated_at, scope.effectiveRole, scope.actorUsername, row.task_id, row.source_object_key, row.visibility, row.note, row.source_name, row.version)] };
  }
  if (input.triggerType !== "project_health_risk" || id !== projectId) throw expectedHttpError("invalid_request");
  const countsQuery = `SELECT COALESCE(SUM(status='rejected'),0) AS blocked,
    COALESCE(SUM(status IN ('pending','snoozed') AND due_at<>'' AND substr(due_at,1,10)<?),0) AS overdue,
    COALESCE(SUM(assigned_to='' OR due_at=''),0) AS unowned FROM forge_action_items
    WHERE account_group_id=? AND project_id=? AND deleted_at='' AND item_type<>'approval' AND source_type<>'approval' AND status<>'completed'`;
  const counts = await db.prepare(countsQuery)
    .bind(today, scope.accountGroupId, projectId).first<{ blocked: number; overdue: number; unowned: number }>();
  const payload = object(project.payload), verification = object(payload.verification), evidence = Array.isArray(payload.evidence) ? payload.evidence.map(object) : [];
  const score = Number(counts?.blocked || 0) * 2 + Number(counts?.overdue || 0) * 2 + Number(counts?.unowned || 0)
    + (evidence.some((item) => item.state !== "confirmed") ? 1 : 0) + (!verification.reviewDate || String(verification.reviewDate) < today ? 1 : 0);
  if (score < 5) return null;
  return { eventKey: `health-risk:${projectId}:${today}`, recipient: "", snapshot: { entityType: "project", entityId: projectId, projectId, title: project.name, score, ...counts },
    checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${countsQuery}) current WHERE blocked=? AND overdue=? AND unowned=?)`,
      today, scope.accountGroupId, projectId, counts?.blocked || 0, counts?.overdue || 0, counts?.unowned || 0)] };
}

export async function evaluateAutomationEvent(input: TenantAutomationEvent) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.authorization.username, input.authorization.accountGroup, input.authorization.role);
  if (scope.effectiveRole === "visitor") throw operationAccessDenied();
  const access = projectPermission(scope);
  const predicate = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql})`;
  const project = await db.prepare(`SELECT p.* FROM project_hubs p WHERE p.id=? AND ${access.sql}`).bind(input.projectId, ...access.bindings).first<Record<string, unknown>>();
  if (!project) throw operationAccessDenied();
  const source = await readTenantAutomationSource(db, scope, project, input);
  if (!source) return 0;
  const rules = await db.prepare("SELECT id FROM forge_automation_rules WHERE account_group_id=? AND project_id=? AND trigger_type=? AND status='active'")
    .bind(scope.accountGroupId, input.projectId, input.triggerType).all<{ id: string }>();
  if (!rules.results?.length) return 0;
  const recipient = source.recipient || await projectManager(db, input.projectId, input.authorization.accountGroup) || scope.actorUsername;
  const assigned = await assigneeChecks(db, scope, input.projectId, recipient), now = new Date().toISOString();
  const snapshot = JSON.stringify({ ...source.snapshot, recipientUsername: assigned.contact.username });
  const statements = rules.results.map((rule) => db.prepare(`INSERT INTO forge_automation_runs(account_group_id,id,rule_id,project_id,triggered_by,trigger_event_id,status,
    input_snapshot,output_snapshot,reviewed_by,reviewed_at,created_at,updated_at)
    SELECT ?,?,r.id,r.project_id,?,?,'pending',?,'{}','','',?,? FROM forge_automation_rules r
    WHERE r.account_group_id=? AND r.id=? AND r.project_id=? AND r.trigger_type=? AND r.status='active'
    ON CONFLICT(account_group_id,rule_id,trigger_event_id) DO NOTHING RETURNING id`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername,
    source.eventKey, snapshot, now, now, scope.accountGroupId, rule.id, input.projectId, input.triggerType));
  const results = await runTenantTransaction(db, scope, [...statements,
    await prepareTenantUserSummaryInvalidation(db, scope, {
      projectIds: [input.projectId],
      directUsernames: [recipient],
      includePrivileged: true,
    })], {
    checks: [tenantTransactionCheck(db, predicate, input.projectId, ...access.bindings),
      tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM project_hubs WHERE account_group_id=? AND id=? AND version=?)", scope.accountGroupId, input.projectId, project.version),
      ...source.checks, ...assigned.checks],
  });
  return results.slice(0, statements.length).reduce((sum, r) => sum + r.results.length, 0);
}

export async function materializeAutomationCandidates(username: string, role: UserRole, accountGroup?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, accountGroup, role);
  if (scope.effectiveRole === "visitor") return 0;
  const access = projectPermission(scope), today = new Date().toISOString().slice(0, 10);
  const projects = await db.prepare(`SELECT p.id FROM project_hubs p WHERE ${access.sql} AND EXISTS(SELECT 1 FROM forge_automation_rules r
    WHERE r.account_group_id=p.account_group_id AND r.project_id=p.id AND r.status='active') ORDER BY p.updated_at DESC LIMIT 120`).bind(...access.bindings).all<{ id: string }>();
  let created = 0;
  for (const project of projects.results ?? []) {
    const subjects = await db.prepare(`SELECT a.id,'task_overdue' AS trigger_type FROM forge_action_items a
      WHERE a.account_group_id=? AND a.project_id=? AND a.deleted_at='' AND a.item_type<>'approval' AND a.status IN ('pending','snoozed') AND a.due_at<>'' AND substr(a.due_at,1,10)<?
      UNION ALL SELECT d.id,'deliverable_submitted' AS trigger_type FROM project_deliverables d JOIN forge_action_items a
        ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at=''
      WHERE d.account_group_id=? AND d.project_id=? AND d.acceptance_status='pending' LIMIT 240`)
      .bind(scope.accountGroupId, project.id, today, scope.accountGroupId, project.id).all<{ id: string; trigger_type: AutomationTrigger }>();
    for (const subject of [...(subjects.results ?? []), { id: project.id, trigger_type: "project_health_risk" as const }]) {
      try {
        created += await evaluateAutomationEvent({ projectId: project.id, triggerType: subject.trigger_type, triggerEventId: "derived", triggeredBy: scope.actorUsername,
          inputSnapshot: { entityId: subject.id }, authorization: { username, role, accountGroup } });
      } catch (error) {
        // A stale/deleted source or departed assignee must not stop other local candidates. A revoked actor still fails the entire request.
        await revalidateTenantScope(db, scope);
        if (!(error instanceof DomainError && [403, 404, 409].includes(error.status))) throw error;
      }
    }
  }
  await revalidateTenantScope(db, scope);
  return created;
}
