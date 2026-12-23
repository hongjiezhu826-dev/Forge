import { expectedHttpError } from "../../lib/server/httpErrors";
import type {
  CaseOptions,
  EmployeeProbationTarget,
  ManagerAssignment,
  PersonOption,
} from "../../lib/probation/types";
import type { TenantScope } from "../accountGroupTypes";
import { employeeDirectoryRows, type EmployeeDirectory } from "../employee/archiveRoster";
import { tenantMutationGuard } from "../tenantScope";
import { selfRosterReferencesFor } from "./rosterAccountReview";
import {
  activeCaseManagers,
  activePeople,
  activeTenantPeople,
  boundEmployees,
  eligibleManagers,
  hrRole,
  liveOrganization,
  probationAccess,
} from "./access";

// An empty account ID is an unassigned recipient. The revision is compared only
// together with a nonempty subject, including when this is the first binding.
function probationEmployees(directory: EmployeeDirectory) {
  return `SELECT e.id,e.account_group_id,e.name,e.employee_no AS employeeNo,
 e.department_name AS department,e.position,e.hire_date AS hireDate,e.center_id,e.department_id,e.employment_status,e.version,
 coalesce(p.id,'') AS employeeUserId,coalesce(b.user_id,'') AS registeredSubject,coalesce(b.version,1) AS binding
 FROM ${employeeDirectoryRows(directory)} e
 LEFT JOIN employee_account_bindings b ON b.account_group_id=e.account_group_id AND b.employee_id=e.id
 LEFT JOIN (${activePeople}) p ON p.account_group_id=e.account_group_id AND p.id=b.user_id
 WHERE e.status='active' AND ${liveOrganization}`;
}
export const intakeEmployees = probationEmployees("archive");
type Employee = Omit<CaseOptions["employees"][number], "managerIds"> & {
  center_id: string;
  department_id: string;
  registeredSubject: string;
  binding: number;
  version: number;
};
export function requireHr(scope: TenantScope) {
  if (!hrRole(scope)) throw expectedHttpError("access_denied");
}
const openCandidate = `e.employment_status='probation' AND NOT EXISTS(SELECT 1 FROM probation_cases c
 WHERE c.account_group_id=e.account_group_id AND c.employee_id=e.id AND c.deleted_at IS NULL AND c.stage<>'archived')`;
const candidateSelf = selfRosterReferencesFor("candidate.account_group_id", "candidate.id");
export function unfiledCountQuery(db: D1Database, scope: TenantScope) {
  requireHr(scope);
  const guard = tenantMutationGuard(scope);
  return db.prepare(`SELECT count(*) AS total FROM (${intakeEmployees}) e WHERE e.account_group_id=?
    AND e.registeredSubject<>? AND ${openCandidate} AND (${guard.sql})`)
    .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings);
}
export async function employeeProbationTargets(db: D1Database, scope: TenantScope, employeeIds: string[]): Promise<EmployeeProbationTarget[]> {
  if (!employeeIds.length) return [];
  const ids = JSON.stringify(employeeIds);
  const access = probationAccess(scope);
  const guard = tenantMutationGuard(scope);
  const [open, eligible] = await Promise.all([
    db.prepare(`SELECT c.employee_id employeeId,c.id caseId FROM probation_cases c WHERE c.employee_id IN (SELECT value FROM json_each(?))
      AND c.stage<>'archived' AND (${access.sql})`).bind(ids,...access.bindings).all<{employeeId:string;caseId:string}>(),
    hrRole(scope) ? db.prepare(`SELECT e.id FROM (${intakeEmployees}) e WHERE e.account_group_id=? AND e.id IN (SELECT value FROM json_each(?))
      AND e.registeredSubject<>? AND ${openCandidate} AND (${guard.sql})`)
      .bind(scope.accountGroupId,ids,scope.actorUserId,...guard.bindings).all<{id:string}>() : Promise.resolve({results:[]}),
  ]);
  return [...open.results, ...eligible.results.map(({id}) => ({employeeId:id,create:true as const}))];
}
export async function caseOptions(
  db: D1Database,
  scope: TenantScope,
  caseId: string | null = null,
): Promise<CaseOptions> {
  requireHr(scope);
  const guard = tenantMutationGuard(scope);
  const group = scope.accountGroupId;
  const employeesSource = caseId ? probationEmployees("master") : intakeEmployees;
  const candidate = caseId
    ? `EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=e.account_group_id
       AND c.employee_id=e.id AND c.id=? AND c.employee_user_id<>? AND c.deleted_at IS NULL AND c.stage<>'archived')`
    : openCandidate;
  const [people, managers, eligible] = await db.batch([
    db
      .prepare(
        `SELECT candidate.*, (SELECT json_group_array(ref) FROM (${candidateSelf})) AS selfRefs
         FROM (SELECT * FROM (${employeesSource}) e WHERE e.account_group_id=? AND e.registeredSubject<>?
         AND ${candidate} AND (${guard.sql})) candidate ORDER BY candidate.name,candidate.employeeNo,candidate.id`,
      )
      .bind(
        group,
        scope.actorUserId,
        ...(caseId ? [caseId, scope.actorUserId] : []),
        ...guard.bindings,
      ),
    db
      .prepare(
        `SELECT * FROM (${eligibleManagers}) WHERE account_group_id=? AND can_manage_case AND (${guard.sql}) ORDER BY name,id`,
      )
      .bind(group, ...guard.bindings),
    db
      .prepare(
        `SELECT p.id,p.name,p.username,p.can_manage_case AS canManageCase,
          EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=p.account_group_id AND c.manager_id=p.id AND c.deleted_at IS NULL
           AND json_extract(c.record_json,'$.managerAssignment')='case') AS assigned
         FROM (${activeTenantPeople}) p WHERE p.account_group_id=? AND (${guard.sql}) ORDER BY p.name,p.username,p.id`,
      )
      .bind(group, ...guard.bindings),
  ]);
  const rows = managers.results as (PersonOption & {
    center_id: string;
    department_id: string;
  })[];
  const employees = (people.results as (Employee & { selfRefs: string })[]).map((e) => {
    const self = new Set<string>(JSON.parse(e.selfRefs));
    return {
      id: e.id,
      name: e.name,
      employeeNo: e.employeeNo,
      department: e.department,
      position: e.position,
      hireDate: e.hireDate,
      employeeUserId: e.employeeUserId,
      managerIds: rows
        .filter((m) =>
          !self.has(m.id) &&
          m.center_id === e.center_id &&
          m.department_id === e.department_id,
        )
        .map((m) => m.id),
    };
  });
  const members = eligible.results as {
    id: string;
    name: string;
    username: string;
    canManageCase: number;
    assigned: number;
  }[];
  const departmentManagers = new Set(rows.map((r) => r.id));
  const managerCandidates = members.filter(p => p.canManageCase).map(({ id, name, username }) => ({ id, name, username, canManageCase: true }));
  return {
    employees,
    managers: members
      .filter((p) => p.assigned || departmentManagers.has(p.id))
      .map(({ id, name, username }) => ({ id, name, username })),
    managerCandidates,
  };
}
export async function employeeForCreate(
  db: D1Database,
  scope: TenantScope,
  id: string,
) {
  const guard = tenantMutationGuard(scope);
  const e = await db
    .prepare(
      `SELECT * FROM (${intakeEmployees}) e WHERE e.account_group_id=? AND e.id=?
 AND e.employment_status='probation' AND e.registeredSubject<>? AND (${guard.sql})`,
    )
    .bind(scope.accountGroupId, id, scope.actorUserId, ...guard.bindings)
    .first<Employee>();
  if (!e) throw expectedHttpError("resource_not_found");
  return e;
}
const departmentManagers = `SELECT m.id,m.name,candidate.id AS employee_id,candidate.account_group_id
 FROM (${eligibleManagers}) m JOIN employee_records candidate ON candidate.account_group_id=m.account_group_id
 AND candidate.center_id=m.center_id AND candidate.department_id=m.department_id
 WHERE m.can_manage_case AND candidate.status='active' AND m.id NOT IN (SELECT ref FROM (${candidateSelf}))`;
export function managerLookup(assignment: ManagerAssignment) {
  if (assignment === "department")
    return `SELECT id,name FROM (${departmentManagers}) WHERE account_group_id=? AND id=? AND employee_id=?`;
  return `SELECT p.id,p.name FROM (${activeCaseManagers}) p JOIN employee_records candidate ON candidate.account_group_id=p.account_group_id
    WHERE p.account_group_id=? AND p.id=? AND candidate.id=? AND candidate.status='active'
    AND p.id NOT IN (SELECT ref FROM (${candidateSelf}))`;
}
export async function actorName(db: D1Database, scope: TenantScope) {
  const user = await db
    .prepare(
      `SELECT coalesce((SELECT p.name FROM (${activePeople}) p WHERE p.account_group_id=? AND p.id=u.id),
        nullif(u.display_name,''),u.username) AS name FROM forge_users u WHERE u.id=? AND u.status='active'`,
    )
    .bind(scope.accountGroupId, scope.actorUserId)
    .first<{ name: string }>();
  if (!user) throw expectedHttpError("access_denied");
  return user.name;
}
export async function replacementBinding(
  db: D1Database,
  scope: TenantScope,
  id: string,
) {
  const access = probationAccess(scope, "hr");
  return db
    .prepare(
      `SELECT b.subject AS id,p.name,p.username,b.binding,
  CASE WHEN b.subject=c.manager_id THEN 'manager' END AS conflict
  FROM probation_cases c
  JOIN (${boundEmployees}) b ON b.account_group_id=c.account_group_id AND b.id=c.employee_id
  JOIN (${activePeople}) p ON p.account_group_id=c.account_group_id AND p.id=b.subject
  WHERE c.id=? AND (${access.sql}) AND c.stage<>'archived' AND (c.employee_user_id<>b.subject OR c.binding_version<>b.binding)
  AND b.subject NOT IN (json_extract(c.record_json,'$.hr.id'),?)`,
    )
    .bind(id, ...access.bindings, scope.actorUserId)
    .first<
      PersonOption & {
        binding: number;
        conflict: "manager" | null;
      }
    >();
}
