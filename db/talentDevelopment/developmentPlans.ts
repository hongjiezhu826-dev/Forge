import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { tenantMutationGuard } from "../tenantScope";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import type { Action, PeriodRow, PeriodRole } from "../talentMap/internalTypes";

type PlanStatus = "draft" | "active" | "completed" | "archived";
type Plan = { id: string; employee_id: string; version: number; status: PlanStatus };
export type DevelopmentAction = {
  id: string; planId: string; employeeId: string; version: number; sourceType: string; sourceId: string;
  task: string; assignee: string; reviewer: string; due: string; acceptance: string; evidence: string; signedAt: string;
};
export const ownDevelopmentActionFrom = `FROM employee_development_actions a
  JOIN employee_development_plans p ON p.account_group_id=a.account_group_id AND p.id=a.plan_id AND p.employee_id=a.employee_id
  JOIN employee_records e ON e.account_group_id=a.account_group_id AND e.id=a.employee_id
    AND e.status='active' AND e.deleted_at='' AND e.employment_status IN ('active','probation')
  JOIN employee_account_bindings b ON b.account_group_id=e.account_group_id AND b.employee_id=e.id
  LEFT JOIN account_group_memberships am ON am.account_group_id=a.account_group_id AND am.user_id=a.assignee_user_id
  LEFT JOIN forge_users assignee ON assignee.id=am.user_id
  LEFT JOIN account_group_memberships rm ON rm.account_group_id=a.account_group_id AND rm.user_id=a.reviewer_user_id
  LEFT JOIN forge_users reviewer ON reviewer.id=rm.user_id
  LEFT JOIN forge_users employee_user ON employee_user.id=b.user_id
  WHERE a.account_group_id=? AND b.user_id=? AND a.communicated=1 AND a.status<>'cancelled'`;
export const ownDevelopmentActionFields = `a.id,p.id planId,a.employee_id employeeId,p.version,p.source_type sourceType,p.source_id sourceId,
  a.task_title task,coalesce(assignee.username,employee_user.username,'') assignee,coalesce(reviewer.username,'') reviewer,
  a.due_on due,a.acceptance_criteria acceptance,a.evidence_text evidence,a.signed_at signedAt`;

export function successionDevelopmentPlanId(periodId: string, roleId: string, employeeId: string) {
  return "succession_plan:" + JSON.stringify([periodId, roleId, employeeId]);
}

export async function listEmployeeDevelopmentPlans(db: D1Database, scope: TenantScope, employeeId: string) {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const manage = managesTalentDevelopment(scope.effectiveRole);
  const guard = tenantMutationGuard(scope);
  const access = manage ? "1" : `EXISTS(SELECT 1 FROM employee_account_bindings b JOIN employee_records e
    ON e.account_group_id=b.account_group_id AND e.id=b.employee_id AND e.status='active' AND e.deleted_at=''
    WHERE b.account_group_id=p.account_group_id AND b.employee_id=p.employee_id AND b.user_id=?)`;
  const bindings = [group, employeeId, ...guard.bindings, ...(manage ? [] : [scope.actorUserId]), Number(manage)];
  const [plans, actions] = await db.batch([
    db.prepare(`SELECT p.* FROM employee_development_plans p WHERE p.account_group_id=? AND p.employee_id=? AND (${guard.sql}) AND (${access})
      AND (? OR (p.status IN ('active','completed') AND EXISTS(SELECT 1 FROM employee_development_actions a
        WHERE a.account_group_id=p.account_group_id AND a.plan_id=p.id AND a.employee_id=p.employee_id
          AND a.communicated=1 AND a.status<>'cancelled'))) ORDER BY p.updated_at DESC,p.id`).bind(...bindings),
    db.prepare(`SELECT a.* FROM employee_development_actions a JOIN employee_development_plans p
      ON p.account_group_id=a.account_group_id AND p.id=a.plan_id AND p.employee_id=a.employee_id
      WHERE a.account_group_id=? AND a.employee_id=? AND (${guard.sql}) AND (${access})
        AND (? OR (a.communicated=1 AND a.status<>'cancelled' AND p.status IN ('active','completed')))
      ORDER BY a.due_on,a.id`).bind(...bindings),
  ]);
  return { plans: plans.results, actions: actions.results };
}

export async function saveEmployeeDevelopmentPlan(db: D1Database, scope: TenantScope, input: {
  employeeId: string; id?: string; version: number; title: string; targetOrgPositionId: string;
  targetLevel: string; strategyCode: string; startDate: string; endDate: string; status: PlanStatus;
}) {
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const id = input.id ?? crypto.randomUUID();
  const at = new Date().toISOString();
  const statement = input.id
    ? db.prepare(`UPDATE employee_development_plans SET title=?,target_org_position_id=?,target_level=?,strategy_code=?,
        start_date=?,end_date=?,status=?,version=version+1,updated_by=?,updated_at=?
      WHERE account_group_id=? AND id=? AND employee_id=? AND version=?`)
      .bind(input.title, input.targetOrgPositionId, input.targetLevel, input.strategyCode, input.startDate, input.endDate,
        input.status, scope.actorUsername, at, group, id, input.employeeId, input.version)
    : db.prepare(`INSERT INTO employee_development_plans(account_group_id,id,employee_id,source_type,title,target_org_position_id,
        target_level,strategy_code,start_date,end_date,status,updated_by,updated_at)
      SELECT ?,?,id,'manual',?,?,?,?,?,?,?,?,? FROM employee_records WHERE account_group_id=? AND id=? AND status='active' AND deleted_at=''`)
      .bind(group, id, input.title, input.targetOrgPositionId, input.targetLevel, input.strategyCode, input.startDate, input.endDate,
        input.status, scope.actorUsername, at, group, input.employeeId);
  await runTenantTransaction(db, scope, [statement], { requiredChanges: [0] });
  return { id, version: input.id ? input.version + 1 : 1 };
}

function updatePlanProgress(db: D1Database, scope: TenantScope, planId: string, at: string) {
  return db.prepare(`UPDATE employee_development_plans AS p SET
    progress_pct=coalesce((SELECT round(avg(a.progress_pct)) FROM employee_development_actions a
      WHERE a.account_group_id=p.account_group_id AND a.plan_id=p.id AND a.status<>'cancelled'),0),
    status=CASE WHEN p.status IN ('active','completed') AND EXISTS(
      SELECT 1 FROM employee_development_actions a WHERE a.account_group_id=p.account_group_id AND a.plan_id=p.id
        AND a.status<>'cancelled')
      THEN CASE WHEN EXISTS(SELECT 1 FROM employee_development_actions a
        WHERE a.account_group_id=p.account_group_id AND a.plan_id=p.id AND a.status IN ('open','submitted'))
        THEN 'active' ELSE 'completed' END
      ELSE p.status END,
    version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=?`)
    .bind(scope.actorUsername, at, scope.accountGroupId, planId);
}

async function invalidateActionSubjects(db: D1Database, scope: TenantScope, employeeId: string, actionId: string, reviewerId: string) {
  const group = scope.accountGroupId;
  const { results } = await db.prepare(`SELECT username FROM forge_users WHERE id IN (
    SELECT user_id FROM employee_account_bindings WHERE account_group_id=? AND employee_id=?
    UNION SELECT reviewer_user_id FROM employee_development_actions WHERE account_group_id=? AND id=?
    UNION SELECT ?
  )`).bind(group, employeeId, group, actionId, reviewerId).all<{ username: string }>();
  return prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: results.map(user => user.username) });
}

export async function addEmployeeDevelopmentAction(db: D1Database, scope: TenantScope, input: {
  planId: string; version: number; taskTitle: string; acceptanceCriteria: string;
  assigneeUserId: string; reviewerUserId: string; dueOn: string; communicated: boolean;
}) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const plan = await db.prepare("SELECT id,employee_id,version,status FROM employee_development_plans WHERE account_group_id=? AND id=?")
    .bind(group, input.planId).first<Plan>();
  if (!plan) throw expectedHttpError("resource_not_found");
  if (plan.status === "archived" || plan.version !== input.version) throw expectedHttpError("state_conflict");
  const id = crypto.randomUUID(), at = new Date().toISOString();
  const actors = [input.assigneeUserId, input.reviewerUserId].filter(Boolean);
  await runTenantTransaction(db, scope, [
    db.prepare(`INSERT INTO employee_development_actions(account_group_id,id,plan_id,employee_id,task_title,acceptance_criteria,
      assignee_user_id,reviewer_user_id,due_on,communicated,updated_at)
      SELECT account_group_id,?,id,employee_id,?,?,?,?,?,?,? FROM employee_development_plans
      WHERE account_group_id=? AND id=? AND version=?`)
      .bind(id, input.taskTitle, input.acceptanceCriteria, input.assigneeUserId, input.reviewerUserId, input.dueOn,
        Number(input.communicated), at, group, plan.id, input.version),
    updatePlanProgress(db, scope, plan.id, at),
    await invalidateActionSubjects(db, scope, plan.employee_id, id, input.reviewerUserId),
  ], { requiredChanges: [0], checks: [
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM json_each(?) actor WHERE NOT EXISTS(
      SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
      WHERE u.id=actor.value AND u.status='active' AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
    ))`, JSON.stringify(actors), group),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM employee_account_bindings b
      WHERE b.account_group_id=? AND b.employee_id=? AND b.user_id=?)`, group, plan.employee_id, input.reviewerUserId),
  ] });
  return { id, version: plan.version + 1 };
}

export function developmentProgress(value: unknown) {
  if (value === undefined) return 100;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    throw expectedHttpError("invalid_request");
  }
  return value;
}

export async function prepareDevelopmentActionSubmission(
  db: D1Database, scope: TenantScope, action: DevelopmentAction, evidence: string, progress: number, at: string,
) {
  return [
    db.prepare(`UPDATE employee_development_actions SET evidence_text=?,progress_pct=?,status='submitted',updated_at=?
      WHERE account_group_id=? AND id=? AND employee_id=? AND plan_id=? AND status IN ('open','submitted')
        AND EXISTS(SELECT 1 FROM employee_development_plans p WHERE p.account_group_id=? AND p.id=? AND p.version=?)`)
      .bind(evidence, progress, at, scope.accountGroupId, action.id, action.employeeId, action.planId,
        scope.accountGroupId, action.planId, action.version),
    updatePlanProgress(db, scope, action.planId, at),
    await invalidateActionSubjects(db, scope, action.employeeId, action.id, ""),
  ];
}

export async function signDevelopmentAction(db: D1Database, scope: TenantScope, input: { actionId: string; version: number; note: string }) {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const select = `FROM employee_development_actions a JOIN employee_development_plans p ON p.account_group_id=a.account_group_id
    AND p.id=a.plan_id AND p.employee_id=a.employee_id
    WHERE a.account_group_id=? AND a.id=? AND a.reviewer_user_id=? AND a.communicated=1
      AND NOT EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=a.account_group_id
        AND b.employee_id=a.employee_id AND b.user_id=a.reviewer_user_id)`;
  const bindings = [group, input.actionId, scope.actorUserId];
  const action = await db.prepare(`SELECT a.employee_id employeeId,a.plan_id planId,a.status,p.version ${select}`)
    .bind(...bindings).first<{ employeeId: string; planId: string; version: number; status: string }>();
  if (!action) throw expectedHttpError("resource_not_found");
  if (action.status !== "submitted" || action.version !== input.version) throw expectedHttpError("state_conflict");
  const at = new Date().toISOString();
  await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE employee_development_actions SET status='signed',progress_pct=100,signed_by_user_id=?,signed_at=?,sign_note=?,updated_at=?
      WHERE account_group_id=? AND id=? AND status='submitted'`).bind(scope.actorUserId, at, input.note, at, group, input.actionId),
    updatePlanProgress(db, scope, action.planId, at),
    await invalidateActionSubjects(db, scope, action.employeeId, input.actionId, scope.actorUserId),
  ], { requiredChanges: [0], checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 ${select} AND p.version=?)`, ...bindings, input.version)] });
  return { id: input.actionId, version: input.version + 1 };
}

// Keep the existing period command as the concurrency boundary during dual writes.
export async function prepareSuccessionDevelopmentAction(db: D1Database, scope: TenantScope, row: PeriodRow, role: PeriodRole,
  employeeId: string, action: Action, at: string, operation: "edit" | "submit" | "sign", progress = 100,
) {
  const group = scope.accountGroupId, planId = successionDevelopmentPlanId(row.id, role.id, employeeId);
  const status = action.signedAt ? "signed" : action.evidence ? "submitted" : "open";
  const legacyNames = [action.assigneeUserId ? "" : action.assignee, action.reviewerUserId ? "" : action.reviewer,
    operation === "sign" ? "" : action.signedBy].filter(Boolean);
  const users = new Map<string, string>();
  if (legacyNames.length) {
    const { results } = await db.prepare(`SELECT u.id,u.username FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
      WHERE m.account_group_id=? AND lower(u.username) IN (SELECT lower(value) FROM json_each(?))`)
      .bind(group, JSON.stringify(legacyNames)).all<{ id: string; username: string }>();
    for (const user of results) users.set(user.username.toLowerCase(), user.id);
  }
  const assigneeId = action.assigneeUserId ?? users.get(action.assignee.toLowerCase()) ?? "";
  const reviewerId = action.reviewerUserId ?? users.get(action.reviewer.toLowerCase()) ?? "";
  const signerId = operation === "sign" ? scope.actorUserId : users.get(action.signedBy.toLowerCase()) ?? "";
  const stateWrite = operation === "edit" ? "" : `,
      evidence_text=excluded.evidence_text,status=excluded.status,progress_pct=excluded.progress_pct,
      signed_by_user_id=excluded.signed_by_user_id,signed_at=excluded.signed_at,sign_note=excluded.sign_note`;
  const writable = operation === "edit" ? "" : "AND employee_development_actions.status IN ('open','submitted')";
  return [
    db.prepare(`INSERT INTO employee_development_plans(account_group_id,id,employee_id,source_type,source_id,title,start_date,end_date,updated_by,updated_at)
      VALUES(?,?,?,'succession_plan',?,?,?,?,?,?) ON CONFLICT(account_group_id,id) DO NOTHING`)
      .bind(group, planId, employeeId, row.id, role.title, row.starts_on, row.ends_on, scope.actorUsername, at),
    db.prepare(`INSERT INTO employee_development_actions(account_group_id,id,plan_id,employee_id,task_title,acceptance_criteria,assignee_user_id,
      reviewer_user_id,due_on,communicated,progress_pct,evidence_text,status,signed_by_user_id,signed_at,sign_note,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(account_group_id,id) DO UPDATE SET task_title=excluded.task_title,acceptance_criteria=excluded.acceptance_criteria,
        assignee_user_id=excluded.assignee_user_id,reviewer_user_id=excluded.reviewer_user_id,due_on=excluded.due_on,
        communicated=excluded.communicated,updated_at=excluded.updated_at${stateWrite}
      WHERE employee_development_actions.plan_id=excluded.plan_id AND employee_development_actions.employee_id=excluded.employee_id ${writable}`)
      .bind(group, action.id, planId, employeeId, action.task, action.acceptance, assigneeId,
        reviewerId, action.due, Number(action.communicated), status === "open" ? 0 : progress,
        action.evidence, status, signerId, action.signedAt, action.reason, at),
    updatePlanProgress(db, scope, planId, at),
    await invalidateActionSubjects(db, scope, employeeId, action.id, reviewerId),
  ];
}
