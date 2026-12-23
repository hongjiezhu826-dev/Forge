import type { AccessManifest } from "../app/auth/accessTypes";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { hasOwnerPermissions } from "../app/auth/roles";
import type { TalentSearchResult } from "../app/talent-development/searchTypes";
import type { TenantScope } from "./accountGroupTypes";
import { canonicalEmployeeRows } from "./employee/canonicalDirectory";
import { listCases } from "./probation/reads";
import { departmentWorkspaceRead } from "./recruitment/departmentWorkspace";
import { resolveRecruitmentScope } from "./recruitment/policy";
import { managesTalentDevelopment } from "./talentDevelopmentAccess";
import { currentMapRoles, rolePermission } from "./talentMap/access";
import { organizationPositions } from "./talentMap/positionDirectory";
import { listMapRoles } from "./talentMap/roles";
import { removed } from "./talentMap/sourcingRecordEvents";

const link = (path: string, fields: Record<string,string>) => path + "?" + new URLSearchParams(fields);
const detail = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ");

function departmentFilter(scope: TenantScope, center: string, department: string) {
  if (scope.effectiveRole !== "department_manager") return { sql: "1", bindings: [] };
  return { sql: `EXISTS(SELECT 1 FROM employee_manager_scopes m
    JOIN forge_organization_options d ON d.account_group_id=m.account_group_id AND d.id=m.department_id AND d.center_id=m.center_id
      AND d.kind='department' AND d.status='active'
    JOIN forge_organization_options c ON c.account_group_id=m.account_group_id AND c.id=m.center_id AND c.kind='center' AND c.status='active'
    WHERE m.account_group_id=? AND m.user_id=? AND m.status='active' AND m.center_id=${center} AND m.department_id=${department})`,
    bindings: [scope.accountGroupId,scope.actorUserId] };
}

async function positions(db: D1Database, scope: TenantScope, q: string) {
  const allowed = departmentFilter(scope, "p.centerId", "p.departmentId");
  const { results } = await db.prepare(`SELECT p.* FROM (${organizationPositions}) p WHERE p.account_group_id=?
    AND (${allowed.sql}) AND instr(lower(p.title || ' ' || p.centerName || ' ' || p.departmentName),lower(?))>0
    ORDER BY p.title,p.id LIMIT 8`).bind(scope.accountGroupId,...allowed.bindings,q)
    .all<{id:string; title:string; centerName:string; departmentName:string}>();
  return results.map(p => ({ title:p.title, detail:detail("标准岗位",p.centerName,p.departmentName),
    href:link("/talent-map",{view:"external",organizationPosition:p.id}) }));
}

async function standards(db: D1Database, scope: TenantScope, q: string) {
  const allowed = departmentFilter(scope, "s.center_id", "s.department_id");
  const {results} = await db.prepare(`SELECT s.id,s.position,s.version,s.department_name FROM role_standards s
    WHERE s.account_group_id=? AND s.status='published' AND (${allowed.sql})
    AND instr(lower(s.position || ' ' || s.job_family || ' ' || s.version),lower(?))>0
    ORDER BY s.position,s.updated_at DESC,s.id LIMIT 8`).bind(scope.accountGroupId,...allowed.bindings,q)
    .all<{id:string; position:string; version:string; department_name:string|null}>();
  return results.map(s => ({title:s.position,detail:detail("任职资格标准",s.version,s.department_name),
    href:link("/qualification",{tab:"standards",standardId:s.id})}));
}

async function employees(db: D1Database, scope: TenantScope, q: string) {
  const allowed = departmentFilter(scope, "e.center_id", "e.department_id");
  const {results} = await db.prepare(`SELECT e.id,e.name,coalesce(e.roster_employee_no,e.employee_no) employeeNo,e.department_name,e.position
    FROM ${canonicalEmployeeRows("active_roster")} e WHERE e.account_group_id=? AND (${allowed.sql})
    AND instr(lower(e.name || ' ' || coalesce(e.roster_employee_no,e.employee_no) || ' ' || e.department_name || ' ' || e.position),lower(?))>0
    ORDER BY e.name,e.id LIMIT 8`).bind(scope.accountGroupId,...allowed.bindings,q)
    .all<{id:string; name:string; employeeNo:string; department_name:string; position:string}>();
  return results.map(e => ({title:e.name,detail:detail("员工档案",e.employeeNo,e.department_name,e.position),
    href:link("/admin/employees",{employeeId:e.id})}));
}

async function candidates(db: D1Database, scope: TenantScope, q: string) {
  const recruitment = await resolveRecruitmentScope(db, { role:scope.effectiveRole, username:scope.actorUsername,
    userId:scope.actorUserId, accountGroup:scope });
  const { read, scoped } = await departmentWorkspaceRead(db,scope.accountGroupId,recruitment);
  const application = scoped ? "(SELECT min(id) FROM visible_apps WHERE candidate=c.id AND req IN (SELECT id FROM own_reqs))" : "NULL";
  const {results} = await read(`SELECT c.id,c.name,${application} applicationId FROM recruitment_candidates c
    WHERE c.account_group_id=?1 AND c.deleted_at='' AND instr(lower(c.name),lower(?))>0`,
    "c.id IN (SELECT candidate FROM visible_apps WHERE req IN (SELECT id FROM own_reqs))", "ORDER BY c.name,c.id LIMIT 8", [q]);
  return results.map(c => ({title:String(c.name),detail:"候选人",href:c.applicationId
    ? link("/recruitment",{view:"applications",applicationId:String(c.applicationId)})
    : link("/recruitment",{view:"talents",candidateId:String(c.id)})}));
}

async function companies(db: D1Database, scope: TenantScope, q: string) {
  const access = rolePermission(scope,"external");
  const {results} = await db.prepare(`WITH associations AS (
    SELECT l.account_group_id,l.company_id,l.role_id,l.id FROM role_target_companies l
    JOIN ${currentMapRoles} r ON r.account_group_id=l.account_group_id AND r.id=l.role_id
    WHERE l.account_group_id=? AND (${access.sql}) AND NOT ${removed("company","l")}
  ) SELECT id,name,role_id,association FROM (
    SELECT s.id,s.name,l.role_id,l.id association,row_number() OVER(PARTITION BY s.id ORDER BY l.role_id,l.id) ordinal
    FROM shared_target_companies s ${managesTalentDevelopment(scope.effectiveRole) ? "LEFT JOIN" : "JOIN"} associations l
      ON l.account_group_id=s.account_group_id AND l.company_id=s.id
    WHERE s.account_group_id=? AND s.status='active' AND instr(lower(s.name),lower(?))>0
  ) WHERE ordinal=1 ORDER BY name,id LIMIT 8`)
    .bind(scope.accountGroupId,...access.bindings,scope.accountGroupId,q).all<{name:string; role_id:string|null; association:string|null}>();
  return results.map(s => ({title:s.name,detail:"对标公司",href:s.role_id && s.association
    ? link("/talent-map",{view:"external",roleId:s.role_id,companyId:s.association,entry:"company"})
    : link("/talent-map",{view:"external"})}));
}

export async function searchTalentWithDb(db: D1Database, scope: TenantScope, capabilities: AccessManifest["capabilities"],
  query: string): Promise<TalentSearchResult[]> {
  const q = query.trim().slice(0,100);
  await revalidateTenantScope(db,scope);
  if (!q || scope.effectiveRole === "visitor") return [];
  const manager = scope.effectiveRole === "department_manager";
  const professional = managesTalentDevelopment(scope.effectiveRole);
  const [roles,cases,positionRows,standardRows,employeeRows,candidateRows,companyRows] = await Promise.all([
    capabilities.talentMap.canView ? listMapRoles(db,scope,q) : [],
    capabilities.probation.canView ? listCases(db,scope,new URLSearchParams({
      view: capabilities.probation.canCreate ? "hr" : "mine", search:q, pageSize:"8" }), { readOnly: true }) : null,
    capabilities.talentMap.canView && (professional || manager) ? positions(db,scope,q) : [],
    capabilities.qualification.canView && (professional || manager) ? standards(db,scope,q) : [],
    capabilities["employees.governance"].canView && (hasOwnerPermissions(scope.effectiveRole) || manager) ? employees(db,scope,q) : [],
    capabilities.recruitment.canView ? candidates(db,scope,q) : [],
    capabilities.talentMap.canView && (professional || manager) ? companies(db,scope,q) : [],
  ]);
  await revalidateTenantScope(db,scope);
  return [
    ...roles.map(r => ({title:r.title,detail:[r.centerName,r.departmentName].filter(Boolean).join(" / "),
      href:link("/talent-map",{view:r.internal ? "internal" : "external",roleId:r.id})})),
    ...(cases?.cases ?? []).map(c => ({title:c.employeeName,detail:detail(c.employeeNo,c.department,c.position,"试用期档案"),
      href:"/probation/" + encodeURIComponent(c.id)})),
    ...positionRows,...standardRows,...employeeRows,...candidateRows,...companyRows,
  ];
}
