import { env } from "cloudflare:workers";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { projectPermission } from "./operationWorkItems";
import { operationAccessDenied } from "./operationErrors";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantActivityStatements } from "./tenantActivity";
import { lifecycleAudit } from "./operationLifecycleAudit";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";

export type AutomationTrigger = "task_overdue" | "deliverable_submitted" | "project_health_risk";
export type AutomationAction = "notify_owner" | "create_approval" | "notify_pm";
export const AUTOMATION_PRESETS: Record<AutomationTrigger, AutomationAction> = {
  task_overdue: "notify_owner", deliverable_submitted: "create_approval", project_health_risk: "notify_pm",
};
export const automationClip = (value: unknown, max = 100) => typeof value === "string" ? value.trim().slice(0, max) : "";
export function automationObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function automationConflict() {
  return new DomainError({ code: "AUTOMATION_STATE_CONFLICT", status: 409,
    publicMessage: "自动化记录或来源已变化，请刷新并重新确认。", reasonCode: "automation_state_conflict" });
}
export async function automationInput(username: string, role: string, input: Record<string, unknown>, context?: AccountGroupContext) {
  const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, context, role);
  if (scope.effectiveRole === "visitor" || (input.__authenticatedActorId !== undefined && input.__authenticatedActorId !== scope.actorUserId)) throw operationAccessDenied();
  return { db, scope };
}

const RULE_FINGERPRINT = "json_array(r.id,r.project_id,r.owner_username,r.name,r.trigger_type,r.action_type,r.action_config,r.requires_confirmation,r.status,r.created_at,r.updated_at)";
const RUN_FINGERPRINT = "json_array(x.id,x.rule_id,x.project_id,x.triggered_by,x.trigger_event_id,x.status,x.input_snapshot,x.output_snapshot,x.reviewed_by,x.reviewed_at,x.created_at,x.updated_at)";
type AutomationRow = Record<string, unknown> & { id: string; project_id: string; status: string; fingerprint: string };
export async function automationProject(db: D1Database, scope: TenantScope, id: string) {
  const access = projectPermission(scope, true);
  const row = await db.prepare(`SELECT p.* FROM project_hubs p WHERE p.id=? AND ${access.sql}`).bind(id, ...access.bindings).first<Record<string, unknown>>();
  if (!row) throw operationAccessDenied();
  return { row, check: tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql}
    AND p.version=? AND p.updated_at=? AND p.payload=?)`, id, ...access.bindings, row.version, row.updated_at, row.payload) };
}
export async function automationRule(db: D1Database, scope: TenantScope, id: string) {
  const row = await db.prepare(`SELECT r.*,${RULE_FINGERPRINT} AS fingerprint FROM forge_automation_rules r WHERE r.account_group_id=? AND r.id=?`)
    .bind(scope.accountGroupId, id).first<AutomationRow>();
  if (!row) throw operationAccessDenied();
  const project = await automationProject(db, scope, row.project_id);
  return { row, project: project.row, checks: [project.check, tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM forge_automation_rules r WHERE r.account_group_id=? AND r.id=? AND ${RULE_FINGERPRINT}=?)`, scope.accountGroupId, id, row.fingerprint)] };
}
export async function automationRun(db: D1Database, scope: TenantScope, id: string) {
  const row = await db.prepare(`SELECT x.*,${RUN_FINGERPRINT} AS fingerprint FROM forge_automation_runs x
    WHERE x.account_group_id=? AND x.id=?`).bind(scope.accountGroupId, id).first<AutomationRow>();
  if (!row) throw operationAccessDenied();
  const rule = await automationRule(db, scope, String(row.rule_id));
  if (row.project_id !== rule.row.project_id) throw operationAccessDenied();
  return { row, rule: rule.row, project: rule.project, checks: [...rule.checks, tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM forge_automation_runs x WHERE x.account_group_id=? AND x.id=? AND ${RUN_FINGERPRINT}=?)`, scope.accountGroupId, id, row.fingerprint)] };
}
export function automationAudit(db: D1Database, scope: TenantScope, target: { id: string; projectId: string; type: string }, action: string, before: unknown, after: unknown) {
  return [...tenantActivityStatements(db, scope, { projectId: target.projectId, entityType: target.type, entityId: target.id,
    action, summary: target.type === "automation-rule" ? "自动化规则已更新" : "自动化运行状态已更新", detail: "请在自动化队列查看当前记录。" }),
  lifecycleAudit(db, scope, action, target.type, target.id, before, after)];
}
export async function commitAutomationChange(db: D1Database, scope: TenantScope, target: { id: string; projectId: string; type: string },
  mutation: D1PreparedStatement, checks: D1PreparedStatement[], action: string, before: unknown, after: unknown) {
  try {
    await runTenantTransaction(db, scope, [mutation, ...automationAudit(db, scope, target, action, before, after),
      await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [target.projectId], includePrivileged: true })], { checks, requiredChanges: [0, 1, 2, 3] });
  } catch (error) {
    // A manager can be removed after the initial read but before the atomic write. Normalize that
    // race to the same non-enumerating access denial returned by the initial authorization check.
    try {
      await automationProject(db, scope, target.projectId);
    } catch (accessError) {
      if (accessError instanceof DomainError && accessError.status === 403) throw accessError;
    }
    throw error;
  }
}

export async function createAutomationRule(username: string, role: string, input: Record<string, unknown>, context?: AccountGroupContext) {
  const { db, scope } = await automationInput(username, role, input, context);
  const projectId = automationClip(input.projectId), triggerType = automationClip(input.triggerType) as AutomationTrigger;
  if (!projectId || !Object.hasOwn(AUTOMATION_PRESETS, triggerType)) throw expectedHttpError("invalid_request");
  const project = await automationProject(db, scope, projectId), now = new Date().toISOString();
  const rule = { id: crypto.randomUUID(), ownerUsername: scope.actorUsername, projectId, name: automationClip(input.name, 160) || "未命名规则",
    triggerType, actionType: AUTOMATION_PRESETS[triggerType], actionConfig: {}, requiresConfirmation: 1, status: "active", createdAt: now, updatedAt: now };
  await commitAutomationChange(db, scope, { id: rule.id, projectId, type: "automation-rule" },
    db.prepare(`INSERT INTO forge_automation_rules(account_group_id,id,owner_username,project_id,name,trigger_type,action_type,action_config,requires_confirmation,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,'{}',1,'active',?,?)`).bind(scope.accountGroupId, rule.id, scope.actorUsername, projectId, rule.name, triggerType, rule.actionType, now, now),
    [project.check], "create", null, rule);
  return rule;
}
export async function updateAutomationRule(username: string, role: string, input: Record<string, unknown>, context?: AccountGroupContext) {
  const { db, scope } = await automationInput(username, role, input, context);
  if (!["paused", "active"].includes(String(input.status))) throw expectedHttpError("invalid_request");
  const { row, checks } = await automationRule(db, scope, automationClip(input.id));
  if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== row.updated_at) throw automationConflict();
  await commitAutomationChange(db, scope, { id: row.id, projectId: row.project_id, type: "automation-rule" },
    db.prepare("UPDATE forge_automation_rules SET status=?,updated_at=? WHERE account_group_id=? AND id=?")
      .bind(input.status, new Date().toISOString(), scope.accountGroupId, row.id), checks, "update", { status: row.status }, { status: input.status });
  return true;
}

export async function manageAutomationRun(username: string, role: string, input: Record<string, unknown>, context?: AccountGroupContext) {
  const { db, scope } = await automationInput(username, role, input, context);
  const action = automationClip(input.action), { row, checks } = await automationRun(db, scope, automationClip(input.id));
  // Revalidate before inspecting legacy execution state so a concurrent revocation cannot turn an
  // authorization race into a state oracle.
  await automationProject(db, scope, row.project_id);
  if (!["cancel", "retry"].includes(action)) throw expectedHttpError("invalid_request");
  if (action === "cancel" ? row.status !== "pending" : !["failed", "rejected", "canceled"].includes(row.status)) throw automationConflict();
  // Old executions may already have created an effect outside their transaction. They cannot be safely replayed.
  const output = automationObject(row.output_snapshot);
  if (action === "retry" && row.status === "failed" && output.executionProtocol !== 2) throw automationConflict();
  const now = new Date().toISOString(), status = action === "retry" ? "pending" : "canceled";
  await commitAutomationChange(db, scope, { id: row.id, projectId: row.project_id, type: "automation" },
    db.prepare("UPDATE forge_automation_runs SET status=?,output_snapshot=?,reviewed_by=?,reviewed_at=?,updated_at=? WHERE account_group_id=? AND id=?")
      .bind(status, action === "retry" ? "{}" : JSON.stringify({ canceledBy: scope.actorUsername, canceledAt: now }),
        action === "retry" ? "" : scope.actorUsername, action === "retry" ? "" : now, now, scope.accountGroupId, row.id), checks, action, { status: row.status }, { status });
  return { id: row.id, action, projectId: row.project_id, previousStatus: row.status };
}
