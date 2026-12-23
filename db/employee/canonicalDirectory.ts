import type { TenantScope } from "../accountGroupTypes";
import { employeeDirectoryRows } from "./archiveRoster";

type DirectoryMode = "active_roster" | "all_master";
type DirectoryFilters = {
  mode: DirectoryMode;
  centerId?: string;
  departmentId?: string;
  orgPositionId?: string;
};

export type CanonicalEmployee = {
  id: string;
  employeeNo: string;
  name: string;
  email: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
  orgPositionId: string;
  position: string;
  employmentStatus: string;
  status: string;
};

const activeRoster = `(SELECT e.* FROM ${employeeDirectoryRows("archive")} e
  WHERE e.status='active' AND e.deleted_at='' AND e.employment_status IN ('active','probation'))`;

/** Shared SQL source for domain queries that need their own projection or permission predicates. */
export function canonicalEmployeeRows(mode: DirectoryMode) {
  return mode === "active_roster" ? activeRoster : employeeDirectoryRows("master");
}

export async function queryCanonicalEmployees(db: D1Database, scope: Pick<TenantScope, "accountGroupId">, filters: DirectoryFilters) {
  const conditions = ["e.account_group_id=?"];
  const bindings = [scope.accountGroupId];
  for (const [column, value] of [
    ["center_id", filters.centerId],
    ["department_id", filters.departmentId],
    ["org_position_id", filters.orgPositionId],
  ] as const) {
    if (value !== undefined) {
      conditions.push(`e.${column}=?`);
      bindings.push(value);
    }
  }
  const employeeNo = filters.mode === "active_roster" ? "coalesce(e.roster_employee_no,e.employee_no)" : "e.employee_no";
  const rows = await db.prepare(`SELECT e.id,${employeeNo} employeeNo,e.name,e.email,e.center_id centerId,e.center_name centerName,
    e.department_id departmentId,e.department_name departmentName,e.org_position_id orgPositionId,e.position,
    e.employment_status employmentStatus,e.status
    FROM ${canonicalEmployeeRows(filters.mode)} e WHERE ${conditions.join(" AND ")} ORDER BY e.name,e.id`)
    .bind(...bindings).all<CanonicalEmployee>();
  return rows.results;
}
