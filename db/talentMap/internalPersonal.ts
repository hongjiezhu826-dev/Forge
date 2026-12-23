import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { tenantMutationGuard } from "../tenantScope";
import {
  developmentProgress, ownDevelopmentActionFields, ownDevelopmentActionFrom, prepareDevelopmentActionSubmission,
  prepareSuccessionDevelopmentAction, successionDevelopmentPlanId, type DevelopmentAction,
} from "../talentDevelopment/developmentPlans";
import { command, version as inputVersion } from "./commands";
import { field, type Input } from "./internalInputs";
import type { PeriodRow, Period, PersonalAction } from "./internalTypes";
import { updatePeriodStatement } from "./internalStorage";
import { linked } from "./internalRead";
import { currentMapRoles } from "./access";

// Personal access follows the bound employee across organization changes.
const ownFrom = `FROM tm_review_periods p
 JOIN employee_account_bindings b ON b.account_group_id=p.account_group_id
 JOIN employee_records e ON e.account_group_id=b.account_group_id AND e.id=b.employee_id
 AND e.status='active' AND e.deleted_at='' AND e.employment_status IN ('active','probation')
 JOIN json_each(p.document,'$.roles') s
 JOIN ${currentMapRoles} r ON r.account_group_id=p.account_group_id AND r.id=json_extract(s.value,'$.id')
 JOIN json_each(s.value,'$.nominations') n ON json_extract(n.value,'$.employeeId')=e.id
 JOIN json_each(n.value,'$.actions') a ON json_extract(a.value,'$.communicated')=1
 WHERE p.account_group_id=? AND b.user_id=?
 AND NOT EXISTS(SELECT 1 FROM employee_development_actions current_action
   WHERE current_action.account_group_id=p.account_group_id AND current_action.employee_id=e.id
     AND current_action.id=json_extract(a.value,'$.id') AND (current_action.communicated=0 OR current_action.status='cancelled'))`;
const developmentRole = "development";

export async function hasPersonalMapActions(db: D1Database, scope: TenantScope): Promise<boolean> {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") return false;
  const bindings = [scope.accountGroupId, scope.actorUserId];
  return Boolean(await db.prepare(`SELECT 1 ${ownDevelopmentActionFrom} UNION ALL SELECT 1 ${ownFrom} LIMIT 1`)
    .bind(...bindings, ...bindings).first());
}

export async function personalActions(db: D1Database, scope: TenantScope): Promise<PersonalAction[]> {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") return [];
  const g = tenantMutationGuard(scope);
  const bindings = [scope.accountGroupId, scope.actorUserId, ...g.bindings];
  const legacy = db.prepare(`SELECT p.id periodId,r.id roleId,p.version,
 json_extract(a.value,'$.id') id,json_extract(a.value,'$.task') task,json_extract(a.value,'$.assignee') assignee,
 json_extract(a.value,'$.reviewer') reviewer,json_extract(a.value,'$.due') due,json_extract(a.value,'$.acceptance') acceptance,
 json_extract(a.value,'$.evidence') evidence,json_extract(a.value,'$.signedAt') signedAt
 ${ownFrom} AND (${g.sql}) ORDER BY due,id`).bind(...bindings);
  const development = db.prepare(`SELECT ${ownDevelopmentActionFields} ${ownDevelopmentActionFrom} AND (${g.sql}) ORDER BY a.due_on,a.id`).bind(...bindings);
  const [old, current] = await db.batch<PersonalAction | DevelopmentAction>([legacy, development]);
  const actions = new Map((old.results as PersonalAction[]).map(action => [action.id, action]));
  for (const { planId, employeeId, sourceType, sourceId, version, ...action } of current.results as DevelopmentAction[]) {
    const legacyAction = actions.get(action.id);
    const linkedLegacy = legacyAction && sourceType === "succession_plan" && sourceId === legacyAction.periodId
      && planId === successionDevelopmentPlanId(legacyAction.periodId, legacyAction.roleId, employeeId);
    actions.set(action.id, {
      ...action,
      periodId: linkedLegacy ? legacyAction.periodId : planId,
      roleId: linkedLegacy ? legacyAction.roleId : developmentRole,
      version: linkedLegacy ? legacyAction.version : version,
    });
  }
  return [...actions.values()].sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}
export async function personalSubmit(db: D1Database, scope: TenantScope, b: Input) {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("resource_not_found");
  const periodId = field(b, "periodId"),
    roleId = field(b, "roleId"),
    actionId = field(b, "actionId"),
    version = inputVersion(b.version);
  const isDevelopment = roleId === developmentRole;
  const filter = isDevelopment ? ownDevelopmentActionFrom + " AND p.id=? AND a.id=?"
    : ownFrom + " AND p.id=? AND r.id=? AND json_extract(a.value,'$.id')=?";
  const access = {
    sql: `EXISTS(SELECT 1 ${filter})`,
    bindings: [scope.accountGroupId, scope.actorUserId, periodId, ...(isDevelopment ? [] : [roleId]), actionId]
  };
  const result = await command(db, scope, "internal.personal", b, access, async () => {
    const evidence = field(b, "evidence"), progress = developmentProgress(b.progressPct);
    const at = new Date().toISOString();
    const entity = { id: periodId, version: version + 1 };
    if (isDevelopment) {
      const action = await db.prepare(`SELECT ${ownDevelopmentActionFields} ${filter}`).bind(...access.bindings).first<DevelopmentAction>();
      if (!action) throw expectedHttpError("resource_not_found");
      if (action.version !== version || action.signedAt) throw expectedHttpError("state_conflict");
      return { entity, statements: await prepareDevelopmentActionSubmission(db, scope, action, evidence, progress, at), required: [0] };
    }
    const row = await db.prepare(`SELECT p.*,e.id employeeId ${filter}`).bind(...access.bindings).first<PeriodRow & {
      employeeId: string;
    }>();
    if (!row) throw expectedHttpError("resource_not_found");
    if (row.version !== version) throw expectedHttpError("state_conflict");
    const doc = JSON.parse(row.document) as Period;
    const role = linked(doc, roleId);
    const action = role.nominations.find(n => n.employeeId === row.employeeId)?.actions.find(a => a.id === actionId);
    if (!action || action.signedAt) throw expectedHttpError("state_conflict");
    action.evidence = evidence;
    const writes = await prepareSuccessionDevelopmentAction(db, scope, row, role, row.employeeId, action, at, "submit", progress);
    return {
      entity,
      statements: [updatePeriodStatement(db, scope, row, doc), ...writes],
      required: [0, 2]
    };
  });
  return {
    periodId: result.id,
    version: result.version
  };
}
