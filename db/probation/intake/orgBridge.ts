import type { TenantScope } from "../../accountGroupTypes";
import { tenantTransactionCheck } from "../../tenantTransactions";
import type { Dept, Source } from "./types";

export const lifetime = 36 * 60 * 60 * 1000;
export const departments = `SELECT d.id,d.label AS name,c.id AS centerId,c.label AS center FROM forge_organization_options d
  JOIN forge_organization_options c ON c.account_group_id=d.account_group_id AND c.id=d.center_id AND c.kind='center' AND c.status='active'
  WHERE d.account_group_id=? AND d.kind='department' AND d.status='active'`;
const currentSource = `EXISTS(SELECT 1 FROM probation_roster_candidates WHERE account_group_id=? AND source_id=? AND observed_at=?
   AND conflict=0 AND observed_at>=? AND observed_at<=? AND employee_no=? AND name=? AND web_open_id=? AND hr_open_id=? AND union_id=?)`;

export function suggestedRosterDepartmentId(units: Dept[], row: Source) {
  const matches = units.filter(
    (d) => d.center === row.center_label && d.name === row.department_label,
  );
  return matches.length === 1 ? matches[0].id : "";
}

export function departmentCheck(
  db: D1Database,
  scope: TenantScope,
  row: Source,
  departmentId: string,
  centerId: string,
) {
  const group = scope.accountGroupId,
    canonical = departments + " AND d.label=? AND c.label=?";
  return tenantTransactionCheck(
    db,
    `EXISTS(${departments} AND d.id=? AND c.id=?) AND
    ((SELECT count(*) FROM (${canonical}))<>1 OR EXISTS(${canonical} AND d.id=?))`,
    group,
    departmentId,
    centerId,
    group,
    row.department_label,
    row.center_label,
    group,
    row.department_label,
    row.center_label,
    departmentId,
  );
}

export function sourceCheck(db: D1Database, scope: TenantScope, row: Source) {
  const now = Date.now();
  return tenantTransactionCheck(
    db,
    currentSource,
    scope.accountGroupId,
    row.source_id,
    row.observed_at,
    now - lifetime,
    now + 60000,
    row.employee_no,
    row.name,
    row.web_open_id,
    row.hr_open_id,
    row.union_id,
  );
}
