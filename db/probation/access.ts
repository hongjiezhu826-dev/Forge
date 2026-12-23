import { activeUserRoleSql } from "../../app/auth/roles";
import { hasCapability } from "../../app/auth/capabilities";
import type { TenantScope } from "../accountGroupTypes";
import { tenantMutationGuard } from "../tenantScope";
import { rosterMatchesBinding, rosterMatchesEmployee } from "./rosterReferences";

type Mode = "read" | "upload" | "employee" | "manager" | "department" | "hr" | "approver";

export const liveOrganization = `EXISTS(SELECT 1 FROM forge_organization_options center
 JOIN forge_organization_options dept ON dept.account_group_id=center.account_group_id AND dept.center_id=center.id
 WHERE center.account_group_id=e.account_group_id AND center.id=e.center_id AND center.kind='center' AND center.status='active'
 AND dept.id=e.department_id AND dept.kind='department' AND dept.status='active')`;

const currentStaff =
  "staff.status='active' AND staff.deleted_at='' AND staff.employment_status IN ('active','probation')";
const role = activeUserRoleSql("m.role");
export const activeTenantPeople = `SELECT m.account_group_id,m.user_id AS id,u.username,u.platform_role,${role} AS role,
 coalesce(CASE WHEN ${currentStaff} THEN nullif(trim(staff.name),'') END,nullif(u.display_name,''),u.username) AS name,
 (staff.id IS NULL OR (${currentStaff})) AS can_manage_case
 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
 LEFT JOIN employee_account_bindings identity ON identity.account_group_id=m.account_group_id AND identity.user_id=m.user_id
 LEFT JOIN employee_records staff ON staff.account_group_id=identity.account_group_id AND staff.id=identity.employee_id
 WHERE m.status='active' AND m.role<>'visitor' AND u.status='active' AND u.platform_role IN ('standard','platform_owner')
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`;

export const activePeople = `SELECT account_group_id,id,username,role,name,
 (role IN ('member','department_manager') AND can_manage_case) AS can_manage_case
 FROM (${activeTenantPeople}) WHERE platform_role='standard'`;
export const activeCaseManagers = `SELECT * FROM (${activeTenantPeople}) WHERE can_manage_case`;

export const eligibleManagers = `SELECT p.account_group_id,p.id,p.name,p.username,p.can_manage_case,s.center_id,s.department_id
 FROM (${activePeople}) p JOIN employee_manager_scopes s ON s.account_group_id=p.account_group_id AND s.user_id=p.id
 WHERE p.role='department_manager' AND s.status='active'`;
export const probationEmployeeAccounts = `SELECT e.*, b.user_id AS subject,b.version AS binding
 FROM employee_records e JOIN employee_account_bindings b ON b.account_group_id=e.account_group_id AND b.employee_id=e.id
 JOIN (${activePeople}) p ON p.account_group_id=e.account_group_id AND p.id=b.user_id
 WHERE e.status='active' AND ${liveOrganization}`;
export const boundEmployees = `${probationEmployeeAccounts} AND e.employment_status IN ('active','probation')`;
export const caseRecipientBinding = `b.account_group_id=c.account_group_id AND b.id=c.employee_id
 AND (b.employment_status IN ('active','probation') OR
 (b.employment_status='leave' AND c.stage IN ('closing','archived') AND json_extract(c.record_json,'$.review.decision')='不予录用'
  AND b.subject=c.employee_user_id AND b.binding=c.binding_version))`;
export const caseRecipient = `SELECT 1 FROM (${probationEmployeeAccounts}) b WHERE ${caseRecipientBinding}`;

export function hrRole(scope: TenantScope) {
  return hasCapability(scope.effectiveRole, "probation.hr.manage");
}

export function relation(
  scope: TenantScope,
  mode: Mode,
): { sql: string; bindings: unknown[] } {
  const user = scope.actorUserId;
  const employee = {
    sql: `c.employee_user_id=? AND EXISTS(${caseRecipient} AND b.subject=c.employee_user_id AND b.binding=c.binding_version)`,
    bindings: [user],
  };
  const notCurrentEmployee =
    "NOT EXISTS(SELECT 1 FROM employee_account_bindings own WHERE own.account_group_id=c.account_group_id AND own.employee_id=c.employee_id AND own.user_id=?)";
  const manager = {
    sql: `c.manager_id=? AND ${notCurrentEmployee} AND (c.employee_user_id<>'' OR (c.stage='goals' AND NOT EXISTS(
 SELECT 1 FROM probation_roster_candidates r JOIN feishu_bindings f ON f.account_group_id=r.account_group_id
 AND f.user_id=c.manager_id AND f.enabled=1 AND f.tenant_key=r.tenant_key
 WHERE r.account_group_id=c.account_group_id AND ${rosterMatchesBinding} AND ${rosterMatchesEmployee})))
 AND c.employee_user_id<>c.manager_id AND
 CASE WHEN json_extract(c.record_json,'$.managerAssignment')='case' THEN EXISTS(SELECT 1 FROM (${activeCaseManagers}) p
 WHERE p.account_group_id=c.account_group_id AND p.id=c.manager_id)
 ELSE EXISTS(SELECT 1 FROM (${eligibleManagers}) m WHERE m.account_group_id=e.account_group_id AND m.id=c.manager_id
 AND m.center_id=e.center_id AND m.department_id=e.department_id) END`,
    bindings: [user, user],
  };
  const hr = {
    sql: hrRole(scope)
      ? "c.employee_user_id<>? AND NOT EXISTS(SELECT 1 FROM employee_account_bindings own WHERE own.account_group_id=c.account_group_id AND own.employee_id=c.employee_id AND own.user_id=?)"
      : "0",
    bindings: hrRole(scope) ? [user, user] : [],
  };
  const approver = { sql: "0", bindings: [] };
  const department = scope.effectiveRole === "department_manager" ? {
    sql: `EXISTS(SELECT 1 FROM employee_manager_scopes s WHERE s.account_group_id=e.account_group_id
      AND s.user_id=? AND s.center_id=e.center_id AND s.department_id=e.department_id AND s.status='active')
      AND ${notCurrentEmployee}`,
    bindings: [user, user],
  } : { sql: "0", bindings: [] };
  const choices =
    mode === "read"
      ? [employee, manager, department, hr]
      : mode === "upload"
        ? [employee, manager]
        : [{ employee, manager, department, hr, approver }[mode]];
  return {
    sql: choices
      .map((p) => {
        const visibleState =
          p === hr
            ? "(e.status='active' OR c.stage IN ('approval','closing','archived'))"
            : "e.status='active'";
        return "(" + visibleState + " AND (" + p.sql + "))";
      })
      .join(" OR "),
    bindings: choices.flatMap((p) => p.bindings),
  };
}

/** Correlated with the caller's probation_cases AS c. Check before count, limit or writes. */
export function probationAccess(scope: TenantScope, mode: Mode | "manage-trash" = "read") {
  if (scope.effectiveRole === "visitor" || scope.effectiveRole === "recruitment_specialist") {
    return { sql: "0", bindings: [] };
  }
  const guard = tenantMutationGuard(scope),
    role = relation(scope, mode === "manage-trash" ? "hr" : mode);
  return {
    sql: `c.account_group_id=? AND ${mode === "manage-trash" ? "" : "c.deleted_at IS NULL AND "}(${guard.sql}) AND EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=c.account_group_id
 AND e.id=c.employee_id AND ${liveOrganization} AND (${role.sql}))${mode === "upload" ? " AND (c.stage IN ('goals','tracking') OR (c.stage IN ('self','manager') AND json_extract(c.record_json,'$.review.supplementTo') IN ('self','manager')))" : ""}`,
    bindings: [scope.accountGroupId, ...guard.bindings, ...role.bindings],
  };
}
