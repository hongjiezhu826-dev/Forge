import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { assigneeChecks } from "./operationWorkItems";
import { projectManager } from "./projectAuthorization";
import { readTenantAutomationSource } from "./automationCandidates";
import { prepareApprovalCreation } from "./operationApprovals";
import { prepareProjectNotification } from "./projectNotifications";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { expectedHttpError } from "../lib/server/httpErrors";
import { AUTOMATION_PRESETS, automationAudit, automationClip, automationConflict, automationInput, automationObject, automationRun,
  commitAutomationChange, type AutomationAction, type AutomationTrigger } from "./automationManagement";

export type AutomationExecutionCapability = { runId: string; reviewer: string; lease: string; token: string; accountGroup?: AccountGroupContext };
const json = (value: unknown) => JSON.stringify(value);
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
type Run = Awaited<ReturnType<typeof automationRun>>;
async function sourceForRun(db: D1Database, scope: TenantScope, run: Run) {
  const trigger = String(run.rule.trigger_type) as AutomationTrigger;
  if (run.rule.status !== "active" || !Object.hasOwn(AUTOMATION_PRESETS, trigger)
    || run.rule.action_type !== AUTOMATION_PRESETS[trigger] || run.rule.requires_confirmation !== 1) throw automationConflict();
  const input = automationObject(run.row.input_snapshot);
  const type = trigger === "task_overdue" ? "work-item" : trigger === "deliverable_submitted" ? "deliverable" : "project";
  if (input.entityType !== type || (input.projectId !== undefined && input.projectId !== run.row.project_id)) throw automationConflict();
  const source = await readTenantAutomationSource(db, scope, run.project, { triggerType: trigger, inputSnapshot: input });
  if (!source) throw automationConflict();
  const assigned = await assigneeChecks(db, scope, run.row.project_id,
    source.recipient || await projectManager(db, run.row.project_id, scope) || scope.actorUsername);
  return { snapshot: { ...source.snapshot, recipientUsername: assigned.contact.username }, checks: [...source.checks, ...assigned.checks] };
}

export async function claimAutomationRun(username: string, role: string, input: Record<string, unknown>, context?: AccountGroupContext) {
  const { db, scope } = await automationInput(username, role, input, context);
  if (!["confirm", "reject"].includes(String(input.decision))) throw expectedHttpError("invalid_request");
  const run = await automationRun(db, scope, automationClip(input.id)), { row } = run;
  if (row.status !== "pending") throw automationConflict();
  const now = new Date().toISOString(), target = { id: row.id, projectId: row.project_id, type: "automation" };
  if (input.decision === "reject") {
    await commitAutomationChange(db, scope, target,
      db.prepare("UPDATE forge_automation_runs SET status='rejected',reviewed_by=?,reviewed_at=?,updated_at=? WHERE account_group_id=? AND id=? AND status='pending'")
        .bind(scope.actorUsername, now, now, scope.accountGroupId, row.id), run.checks, "reject", { status: "pending" }, { status: "rejected" });
    return { rejected: true as const };
  }
  const source = await sourceForRun(db, scope, run), token = crypto.randomUUID(), lease = crypto.randomUUID();
  const claim = { executionProtocol: 2, executionClaimDigest: await digest(token), executionLease: lease, executionScope: scope,
    executionRule: run.rule.fingerprint, executionExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
  await commitAutomationChange(db, scope, target,
    db.prepare(`UPDATE forge_automation_runs SET status='running',input_snapshot=?,output_snapshot=?,reviewed_by=?,reviewed_at=?,updated_at=?
      WHERE account_group_id=? AND id=? AND status='pending'`).bind(json(source.snapshot), json(claim), scope.actorUsername, now, now, scope.accountGroupId, row.id),
    [...run.checks, ...source.checks], "claim", { status: "pending" }, { status: "running" });
  return { rejected: false as const, id: row.id, projectId: row.project_id, actionType: String(run.rule.action_type) as AutomationAction,
    ruleName: String(run.rule.name), snapshot: source.snapshot,
    capability: { runId: row.id, reviewer: scope.actorUsername, lease, token, accountGroup: scope } satisfies AutomationExecutionCapability };
}

async function verifyClaim(db: D1Database, scope: TenantScope, capability: AutomationExecutionCapability) {
  const run = await automationRun(db, scope, automationClip(capability.runId)), output = automationObject(run.row.output_snapshot);
  if (!capability.token || !capability.lease || run.row.reviewed_by !== scope.actorUsername || output.executionProtocol !== 2
    || output.executionClaimDigest !== await digest(capability.token) || output.executionLease !== capability.lease
    || json(output.executionScope) !== json(scope)) throw automationConflict();
  return { run, output };
}

/** This is the effect boundary, not a setter for caller-supplied result IDs. Effects and their receipt commit together. */
export async function completeAutomationRun(capability: AutomationExecutionCapability, status: "executed" | "failed", _output: Record<string, unknown>) {
  void _output; // Compatibility argument only. Never a trusted effect receipt or error payload.
  const { db, scope } = await automationInput(capability.reviewer, capability.accountGroup?.effectiveRole || "", {}, capability.accountGroup);
  if (!["executed", "failed"].includes(status)) throw expectedHttpError("invalid_request");
  const { run, output } = await verifyClaim(db, scope, capability), { row } = run;
  if (row.status === status) return; // Receipt belongs to this exact verified claim; never repeat its effects.
  if (row.status !== "running" || String(output.executionExpiresAt || "") <= new Date().toISOString()) throw automationConflict();
  const effects: D1PreparedStatement[] = [], required: number[] = [], checks = [...run.checks,
    tenantTransactionCheck(db, "?>strftime('%Y-%m-%dT%H:%M:%fZ','now')", output.executionExpiresAt)];
  let result: Record<string, unknown> = { error: "automation_execution_failed" };
  if (status === "executed") {
    if (output.executionRule !== run.rule.fingerprint) throw automationConflict();
    const source = await sourceForRun(db, scope, run);
    if (json(source.snapshot) !== row.input_snapshot) throw automationConflict();
    checks.push(...source.checks);
    const snapshot = source.snapshot;
    if (run.rule.action_type === "create_approval") {
      const prepared = await prepareApprovalCreation(db, scope, {
        target: { kind: "deliverable", id: snapshot.entityId }, title: `待确认：${snapshot.title}`,
        approverUsername: snapshot.recipientUsername, evidence: `由规则“${String(run.rule.name)}”触发；已由 ${scope.actorUsername} 人工确认。`,
      });
      effects.push(...prepared.statements); required.push(...prepared.requiredChanges); checks.push(...prepared.checks);
      result = { approvalId: prepared.approval.id };
    } else {
      const prepared = await prepareProjectNotification(db, scope, { projectId: row.project_id, recipientUsername: snapshot.recipientUsername,
        actorUsername: scope.actorUsername, notificationType: "automation_reminder",
        title: `${run.rule.action_type === "notify_owner" ? "任务已逾期" : "项目需要关注"}：${String(snapshot.title)}`,
        message: `规则“${String(run.rule.name)}”已由 ${scope.actorUsername} 确认执行。请进入项目查看并处理。`,
        deliverableId: snapshot.entityType === "work-item" ? String(snapshot.entityId) : "" });
      effects.push(...prepared.statements); required.push(...prepared.requiredChanges); checks.push(...prepared.checks);
      result = { notificationId: prepared.notification.id };
    }
  }
  const offset = effects.length;
  effects.push(db.prepare("UPDATE forge_automation_runs SET status=?,output_snapshot=?,updated_at=? WHERE account_group_id=? AND id=? AND status='running'")
    .bind(status, json({ ...output, ...result }), new Date().toISOString(), scope.accountGroupId, row.id),
  ...automationAudit(db, scope, { id: row.id, projectId: row.project_id, type: "automation" }, status === "executed" ? "execute" : "fail", { status: "running" }, { status, ...result }),
  await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [row.project_id], includePrivileged: true }));
  required.push(offset, offset + 1, offset + 2, offset + 3);
  try { await runTenantTransaction(db, scope, effects, { checks, requiredChanges: required }); }
  catch (cause) {
    // A concurrent completion may already have committed this same claim. No second business action is issued.
    const current = await verifyClaim(db, scope, capability);
    if (current.run.row.status === status) return;
    throw cause;
  }
}
