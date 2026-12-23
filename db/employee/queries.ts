import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { activeUserRole } from '../../app/auth/roles';
import type { TenantScope } from "../accountGroupTypes";
import { tenantBindings } from "../tenantScope";
import { employeeDirectoryRows, type EmployeeDirectory } from "./archiveRoster";
import { auditFromRow, changeFromRow, clip, employeeFromRow, managerScopeFromRow, scopeFromRow } from "./mappers";
import type { EmployeeRepository } from "./repository";
import type { EmployeeAccessInputs, EmployeeGovernanceActor, EmployeeOrganizationSelection } from "./types";

export type EmployeeQueries = Omit<EmployeeRepository, "apply" | "insert" | "update">;

/** A request-bound read port; every relationship is joined within the same enterprise. */
export function createEmployeeQueries(database: D1Database, scope: TenantScope, directory: EmployeeDirectory = "master"): EmployeeQueries {
  const group = tenantBindings(scope)[0];
  const employees = employeeDirectoryRows(directory);
  const ready = () => revalidateTenantScope(database, scope);
  const mapEmployee = (row: Record<string, unknown> | null) => row ? employeeFromRow(row) : null;
  const mapAccount = (row: Record<string, unknown> | null): EmployeeGovernanceActor | null => row
    ? { id: String(row.id), username: String(row.username), role: activeUserRole(String(row.role) as EmployeeGovernanceActor["role"]) } : null;
  const mapOrganization = (row: Record<string, unknown> | null): EmployeeOrganizationSelection | null => row
    ? { centerId: String(row.center_id), centerName: String(row.center_name), departmentId: String(row.department_id), departmentName: String(row.department_name) } : null;

  const findById: EmployeeQueries["findById"] = async (id) => {
    await ready();
    return mapEmployee(await database.prepare(`SELECT * FROM ${employees} WHERE account_group_id=? AND id=?`)
      .bind(group, id).first<Record<string, unknown>>());
  };
  const findActiveAccount: EmployeeQueries["findActiveAccount"] = async (input) => {
    const current = await ready();
    if (current.platformRole === "platform_owner"
      && (input.userId === current.actorUserId || input.username?.toLowerCase() === current.actorUsername.toLowerCase())) {
      return { id: current.actorUserId, username: current.actorUsername, role: "owner" };
    }
    const target = "userId" in input ? "u.id=?" : "lower(u.username)=lower(?)";
    return mapAccount(await database.prepare(`SELECT u.id,u.username,m.role FROM account_group_memberships m
      JOIN forge_users u ON u.id=m.user_id AND u.status='active'
      WHERE m.account_group_id=? AND m.status='active' AND ${target}
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='') LIMIT 1`)
      .bind(group, input.userId ?? input.username).first<Record<string, unknown>>());
  };
  const findAccountById: EmployeeQueries["findAccountById"] = async (userId) => {
    await ready();
    return mapAccount(await database.prepare(`SELECT u.id,u.username,m.role FROM account_group_memberships m
      JOIN forge_users u ON u.id=m.user_id WHERE m.account_group_id=? AND u.id=? LIMIT 1`)
      .bind(group, clip(userId, 80)).first<Record<string, unknown>>());
  };
  const findActiveOrganizationByIds: EmployeeQueries["findActiveOrganizationByIds"] = async (centerId, departmentId) => {
    await ready();
    if (!clip(departmentId, 80)) {
      return mapOrganization(await database.prepare(`SELECT id AS center_id,label AS center_name,'' AS department_id,'全部部门' AS department_name
        FROM forge_organization_options WHERE account_group_id=? AND id=? AND kind='center' AND status='active' LIMIT 1`)
        .bind(group, clip(centerId, 80)).first<Record<string, unknown>>());
    }
    return mapOrganization(await database.prepare(`SELECT c.id AS center_id,c.label AS center_name,d.id AS department_id,d.label AS department_name
      FROM forge_organization_options c JOIN forge_organization_options d ON d.account_group_id=c.account_group_id
      AND d.center_id=c.id AND d.kind='department' AND d.status='active'
      WHERE c.account_group_id=? AND c.id=? AND c.kind='center' AND c.status='active' AND d.id=? LIMIT 1`)
      .bind(group, clip(centerId, 80), clip(departmentId, 80)).first<Record<string, unknown>>());
  };
  const findActiveOrganizationsByLabels: EmployeeQueries["findActiveOrganizationsByLabels"] = async (rows) => {
    await ready();
    const labels = rows.map(({ centerName, departmentName }) => [centerName, departmentName]);
    const matches = await database.prepare(`WITH input AS (
      SELECT key AS rowIndex,json_extract(value,'$[0]') AS center,json_extract(value,'$[1]') AS department FROM json_each(?)
    ), candidates AS (
      SELECT input.rowIndex,c.id AS centerId,c.label AS centerName,d.id AS departmentId,d.label AS departmentName,
        c.label=input.center AND d.label=input.department AS exact, count(*) OVER (PARTITION BY input.rowIndex) AS matches
      FROM forge_organization_options c JOIN forge_organization_options d ON d.account_group_id=c.account_group_id
        AND d.center_id=c.id AND d.kind='department' AND d.status='active'
      JOIN input ON lower(c.label)=lower(input.center) AND lower(d.label)=lower(input.department)
      WHERE c.account_group_id=? AND c.kind='center' AND c.status='active'
    ) SELECT rowIndex,centerId,centerName,departmentId,departmentName FROM candidates WHERE exact OR matches=1`)
      .bind(JSON.stringify(labels), group).all<EmployeeOrganizationSelection & { rowIndex: number }>();
    return new Map(matches.results.map(({ rowIndex, ...organization }) => [rowIndex, organization]));
  };
  const loadActiveHrbpResponsibilityScopes: EmployeeQueries["loadActiveHrbpResponsibilityScopes"] = async (actor) => {
    const account = await findActiveAccount({ userId: actor.id });
    if (!account || !["owner", "hrbp"].includes(account.role)) return [];
    const rows = await database.prepare(`SELECT s.*,c.label AS center_name,d.label AS department_name FROM employee_hrbp_scopes s
      JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
      LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id
        AND d.kind='department' AND d.status='active' AND d.center_id=c.id
      WHERE s.account_group_id=? AND lower(s.username)=lower(?) AND s.status='active'
        AND (s.department_id='' OR d.id IS NOT NULL) ORDER BY c.sort_order,c.label,d.sort_order,d.label`)
      .bind(group, account.username).all<Record<string, unknown>>();
    return rows.results.map(scopeFromRow).map(({ centerId, centerName, departmentId, departmentName }) => ({ centerId, centerName, departmentId, departmentName }));
  };
  const loadAccessInputs: EmployeeQueries["loadAccessInputs"] = async (actor) => {
    const empty: EmployeeAccessInputs = { activeHrbpScopes: [], activeManagerScopes: [], legacyHrbpMemberships: [], organizationCenters: [], hasAnyConfiguredHrbpScope: false };
    const account = await findActiveAccount({ userId: actor.id });
    if (!account) return empty;
    if (account.role === "department_manager") {
      const rows = await database.prepare(`SELECT s.*,u.username,c.label AS center_name,d.label AS department_name FROM employee_manager_scopes s
        JOIN forge_users u ON u.id=s.user_id AND u.status='active'
        JOIN account_group_memberships m ON m.account_group_id=s.account_group_id AND m.user_id=u.id AND m.status='active' AND m.role='department_manager'
        JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
        JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.kind='department' AND d.status='active' AND d.center_id=c.id
        WHERE s.account_group_id=? AND s.user_id=? AND s.status='active' ORDER BY c.sort_order,c.label,d.sort_order,d.label`)
        .bind(group, account.id).all<Record<string, unknown>>();
      return { ...empty, activeManagerScopes: rows.results.map(managerScopeFromRow) };
    }
    if (account.role !== "hrbp") return empty;
    const [activeHrbpScopes, configured, memberships, centers] = await Promise.all([
      loadActiveHrbpResponsibilityScopes(account),
      database.prepare("SELECT 1 FROM employee_hrbp_scopes WHERE account_group_id=? AND lower(username)=lower(?) LIMIT 1").bind(group, account.username).first(),
      database.prepare(`SELECT role,business_unit AS businessUnit,status FROM recruitment_memberships
        WHERE account_group_id=? AND lower(username)=lower(?) AND role='hrbp' AND status='active' ORDER BY business_unit`)
        .bind(group, account.username).all<EmployeeAccessInputs["legacyHrbpMemberships"][number]>(),
      database.prepare("SELECT id,label,status FROM forge_organization_options WHERE account_group_id=? AND kind='center' ORDER BY sort_order,label")
        .bind(group).all<EmployeeAccessInputs["organizationCenters"][number]>(),
    ]);
    return { ...empty, activeHrbpScopes, hasAnyConfiguredHrbpScope: Boolean(configured), legacyHrbpMemberships: memberships.results, organizationCenters: centers.results };
  };
  const loadGovernanceRows: EmployeeQueries["loadGovernanceRows"] = async ({ actorUsername, elevated, includeScopes }) => {
    await ready();
    const [records, requests, audit, scopes, managers] = await Promise.all([
      database.prepare(`SELECT * FROM ${employees} WHERE account_group_id=? ORDER BY center_name,department_name,name`).bind(group).all<Record<string, unknown>>(),
      database.prepare(`SELECT r.*,e.name AS employee_name FROM employee_change_requests r
        JOIN ${employees} e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
        WHERE r.account_group_id=? AND (?=1 OR lower(r.requested_by)=lower(?))
        ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 200`)
        .bind(group, elevated ? 1 : 0, actorUsername).all<Record<string, unknown>>(),
      database.prepare(`SELECT a.* FROM employee_audit_events a JOIN ${employees} e ON e.account_group_id=a.account_group_id AND e.id=a.employee_id
        WHERE a.account_group_id=? AND (?=1 OR lower(a.actor_username)=lower(?)) ORDER BY a.created_at DESC LIMIT ?`)
        .bind(group, elevated ? 1 : 0, actorUsername, elevated ? 200 : 120).all<Record<string, unknown>>(),
      includeScopes ? database.prepare(`SELECT s.*,c.label AS center_name,d.label AS department_name FROM employee_hrbp_scopes s
        JOIN forge_users u ON lower(u.username)=lower(s.username)
        JOIN account_group_memberships m ON m.account_group_id=s.account_group_id AND m.user_id=u.id
        JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center'
        LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.kind='department' AND d.center_id=c.id
        WHERE s.account_group_id=? AND s.status='active' AND (s.department_id='' OR d.id IS NOT NULL)
        ORDER BY lower(s.username),c.label,d.label`).bind(group).all<Record<string, unknown>>() : { results: [] },
      includeScopes ? database.prepare(`SELECT s.*,u.username,c.label AS center_name,coalesce(d.label,'全部部门') AS department_name FROM employee_manager_scopes s
        JOIN account_group_memberships m ON m.account_group_id=s.account_group_id AND m.user_id=s.user_id
        JOIN forge_users u ON u.id=m.user_id
        JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center'
        LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.kind='department' AND d.center_id=c.id
        WHERE s.account_group_id=? AND s.status='active' AND (s.department_id='' OR d.id IS NOT NULL)
        ORDER BY lower(u.username),c.label,d.label`).bind(group).all<Record<string, unknown>>() : { results: [] },
    ]);
    return { employees: records.results.map(employeeFromRow), requests: requests.results.map((row) => changeFromRow(row, String(row.employee_name))),
      audit: audit.results.map((row) => auditFromRow(row, elevated)), scopes: scopes.results.map(scopeFromRow), managerScopes: managers.results.map(managerScopeFromRow) };
  };
  const listVisible: EmployeeQueries["listVisible"] = async (access) => {
    await ready();
    const rows = await database.prepare(`SELECT * FROM ${employees} WHERE account_group_id=? ORDER BY center_name,department_name,name`)
      .bind(group).all<Record<string, unknown>>();
    return rows.results.map(employeeFromRow).filter((item) => access.businessUnits.includes("*")
      || access.scopes.some((itemScope) => itemScope.centerId === item.centerId && (!itemScope.departmentId || itemScope.departmentId === item.departmentId))
      || (access.legacyReadOnly && access.legacyBusinessUnits.some((unit) => unit === "*" || unit === item.centerName)));
  };
  const findChangeRequest: EmployeeQueries["findChangeRequest"] = async (id) => {
    await ready();
    const row = await database.prepare(`SELECT r.*,e.name AS employee_name FROM employee_change_requests r
      JOIN ${employees} e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id WHERE r.account_group_id=? AND r.id=?`)
      .bind(group, id).first<Record<string, unknown>>();
    return row ? changeFromRow(row, String(row.employee_name)) : null;
  };
  const findByEmployeeNos: EmployeeQueries["findByEmployeeNos"] = async (employeeNos) => {
    await ready();
    if (!employeeNos.length) return [];
    const values = employeeNos.map((value) => value.toLowerCase());
    const rows = await database.prepare(`SELECT * FROM ${employees} WHERE account_group_id=? AND lower(employee_no) IN (SELECT value FROM json_each(?))`)
      .bind(group, JSON.stringify(values)).all<Record<string, unknown>>();
    return rows.results.map(employeeFromRow);
  };
  const findHiredCandidateSource: EmployeeQueries["findHiredCandidateSource"] = async (applicationId) => {
    await ready();
    const row = await database.prepare(`SELECT c.id AS candidate_id,c.name,c.email,c.current_title,a.id AS application_id,r.business_unit,r.department,r.title AS requisition_title
      FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      WHERE a.account_group_id=? AND a.id=? AND a.current_stage='hired' AND a.deleted_at='' LIMIT 1`)
      .bind(group, clip(applicationId, 80)).first<Record<string, unknown>>();
    return row ? { candidateId: String(row.candidate_id), applicationId: String(row.application_id), name: String(row.name ?? ""), email: String(row.email ?? ""), currentTitle: String(row.current_title ?? ""), centerName: String(row.business_unit ?? ""), departmentName: String(row.department ?? ""), requisitionTitle: String(row.requisition_title ?? "") } : null;
  };
  const findBySourceApplicationId: EmployeeQueries["findBySourceApplicationId"] = async (applicationId) => {
    await ready();
    return mapEmployee(await database.prepare("SELECT * FROM employee_records WHERE account_group_id=? AND source_application_id=? LIMIT 1")
      .bind(group, applicationId).first<Record<string, unknown>>());
  };
  const findBySourceCandidateId: EmployeeQueries["findBySourceCandidateId"] = async (candidateId) => {
    await ready();
    return mapEmployee(await database.prepare(`SELECT * FROM employee_records WHERE account_group_id=? AND source_candidate_id=?
      ORDER BY CASE WHEN source_application_id<>'' THEN 0 ELSE 1 END LIMIT 1`)
      .bind(group, candidateId).first<Record<string, unknown>>());
  };
  return { findById, findQualificationTarget: findById, findChangeRequest, findByEmployeeNos, findBySourceApplicationId,
    findBySourceCandidateId, findHiredCandidateSource, findActiveAccount, findAccountById, findActiveOrganizationByIds,
    findActiveOrganizationsByLabels, loadAccessInputs, loadActiveHrbpResponsibilityScopes, loadGovernanceRows, listVisible };
}
