import { revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import type { RosterIntakeView } from "../../../lib/probation/rosterTypes";
import type { TenantScope } from "../../accountGroupTypes";
import { tenantMutationGuard } from "../../tenantScope";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { requireHr } from "../people";
import { departmentCheck, departments, lifetime, sourceCheck, suggestedRosterDepartmentId } from "./orgBridge";
import { audit, conflict, employeeFields, hasIdentity, names } from "./shared";
import type { Dept, Employee, Source } from "./types";

const temporaryNumber = "e.source_candidate_id<>'' AND e.employee_no=substr('REC-'||e.source_candidate_id,1,80)";
const rosterNameMatches = "(e.name=r.name OR EXISTS(SELECT 1 FROM json_each(r.aliases_json) n WHERE n.value=e.name))";
const pendingMaster = `${temporaryNumber} AND ${rosterNameMatches} AND e.status='active' AND e.deleted_at='' AND e.employment_status='probation'`;

// The trial snapshot supplies identity proof for archive members. The archive
// membership, when configured, decides who can be offered for account matching.
export const probationIdentitySources = `(SELECT r.*, m.employee_id AS archive_employee_id
  FROM probation_roster_candidates r
  LEFT JOIN employee_archive_roster_sources s ON s.account_group_id=r.account_group_id AND s.enabled=1
  LEFT JOIN employee_archive_roster_members m ON m.account_group_id=s.account_group_id
    AND m.source_key=s.source_key AND m.source_id=r.source_id AND m.in_scope=1
  WHERE s.account_group_id IS NULL OR m.employee_id IS NOT NULL)`;

export async function listProbationRoster(
  db: D1Database,
  scope: TenantScope,
  employeeId = "",
): Promise<RosterIntakeView> {
  requireHr(scope);
  await revalidateTenantScope(db, scope);
  const group = scope.accountGroupId,
    guard = tenantMutationGuard(scope);
  const sameEmployee = `(
    r.archive_employee_id=e.id
    OR (r.archive_employee_id IS NULL AND (
      EXISTS(SELECT 1 FROM probation_roster_links l WHERE l.account_group_id=e.account_group_id AND l.employee_id=e.id AND l.source_id=r.source_id)
      OR (e.employee_no=r.employee_no AND ${rosterNameMatches}))))`;
  const filter = employeeId
    ? ` AND EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=r.account_group_id AND e.id=? AND e.status='active' AND e.deleted_at=''
      AND (${sameEmployee} OR (r.archive_employee_id IS NULL AND ${pendingMaster})))`
    : ` AND NOT EXISTS(SELECT 1 FROM employee_records e JOIN probation_cases c ON c.account_group_id=e.account_group_id AND c.employee_id=e.id
          WHERE e.account_group_id=r.account_group_id AND c.deleted_at IS NULL AND c.stage<>'archived' AND ${sameEmployee})`;
  const [people, org, pending] = await db.batch([
    db
      .prepare(
        `SELECT r.*, (SELECT min(e.id) FROM employee_records e
          WHERE e.account_group_id=r.account_group_id AND ${sameEmployee}
          HAVING count(*)=1) AS employeeId
          FROM ${probationIdentitySources} r WHERE r.account_group_id=? AND (${guard.sql})${filter} ORDER BY r.name,r.employee_no,r.source_id`,
      )
      .bind(group, ...guard.bindings, ...(employeeId ? [employeeId] : [])),
    db
      .prepare(
        departments + ` AND (${guard.sql}) ORDER BY c.label,d.label,d.id`,
      )
      .bind(group, ...guard.bindings),
    db.prepare(`SELECT r.source_id sourceId,e.id,e.employee_no employeeNo,e.department_id departmentId,e.position,e.hire_date hireDate
      FROM ${probationIdentitySources} r JOIN employee_records e ON e.account_group_id=r.account_group_id AND (${pendingMaster})
      AND (r.archive_employee_id IS NULL OR r.archive_employee_id=e.id)
      WHERE r.account_group_id=? AND NOT EXISTS(SELECT 1 FROM employee_records assigned WHERE assigned.account_group_id=r.account_group_id AND assigned.employee_no=r.employee_no)
      AND (${guard.sql}) ORDER BY e.hire_date,e.employee_no,e.id`).bind(group,...guard.bindings),
  ]);
  const rows = people.results as (Source & { employeeId: string | null })[],
    units = org.results as Dept[];
  const updatedAt = rows.length
    ? Math.min(...rows.map((r) => r.observed_at))
    : null;
  return {
    updatedAt,
    expired: updatedAt !== null && updatedAt < Date.now() - lifetime,
    departments: units.map(({ id, name, center }) => ({ id, name, center })),
    people: rows.map((r) => {
      return {
        id: r.source_id,
        ...(r.employeeId ? { employeeId: r.employeeId } : {}),
        employeeNo: r.employee_no,
        name: r.name,
        department: r.department_path,
        position: r.position,
        hireDate: r.hire_date,
        suggestedDepartmentId: suggestedRosterDepartmentId(units, r),
        canVerifyIdentity: hasIdentity(r),
        conflict: !!r.conflict,
        pendingMasters: (pending.results as {sourceId:string;id:string;employeeNo:string;departmentId:string;position:string;hireDate:string}[])
          .filter(candidate => candidate.sourceId === r.source_id)
          .map(({id,employeeNo,departmentId,position,hireDate}) => ({id,employeeNo,departmentId,position,hireDate})),
      };
    }),
  };
}

export async function prepareMaster(
  db: D1Database,
  scope: TenantScope,
  row: Source,
  departmentId: string,
  expectedId?: string,
  distinct = false,
) {
  const g = scope.accountGroupId;
  const pendingQuery = `SELECT e.* FROM employee_records e JOIN probation_roster_candidates r ON r.account_group_id=e.account_group_id
    WHERE e.account_group_id=? AND e.department_id=? AND r.source_id=? AND (${pendingMaster})`;
  const [mapped, numbered, org, canonical, candidates] = await Promise.all([
    db
      .prepare(
        "SELECT employee_id FROM probation_roster_links WHERE account_group_id=? AND source_id=?",
      )
      .bind(g, row.source_id)
      .first<{ employee_id: string }>(),
    db
      .prepare(
        `SELECT ${employeeFields} FROM employee_records WHERE account_group_id=? AND employee_no=?`,
      )
      .bind(g, row.employee_no)
      .first<Employee>(),
    db
      .prepare(departments + " AND d.id=?")
      .bind(g, departmentId)
      .first<Dept>(),
    db
      .prepare(departments + " AND d.label=? AND c.label=?")
      .bind(g, row.department_label, row.center_label)
      .all<Dept>(),
    db.prepare(pendingQuery).bind(g,departmentId,row.source_id).all<Employee>(),
  ]);
  if (!org) conflict("请选择本企业当前有效的归属部门。");
  if (canonical.results.length === 1 && canonical.results[0].id !== org.id)
    conflict("所选部门与花名册归属不一致，请核对员工部门。");
  const temporary = !numbered && expectedId ? candidates.results.find(e => e.id === expectedId) : undefined;
  const existing = numbered ?? temporary;
  if (!expectedId && !numbered && !distinct && candidates.results.length)
    conflict("有同名的招聘主档尚未补正式工号，请先核对并选择原员工档案。");
  if (
    (mapped && mapped.employee_id !== existing?.id) ||
    (expectedId && expectedId !== existing?.id)
  )
    conflict("花名册与当前员工主档不一致，请 HR 核对原记录。");
  if (
    existing &&
    (existing.status !== "active" ||
      existing.deleted_at ||
      existing.employment_status !== "probation" ||
      !names(row).includes(existing.name) ||
      existing.department_id !== org.id ||
      existing.center_id !== org.centerId ||
      (!mapped && row.center_label && row.center_label !== org.center))
  )
    conflict("该工号已有不同的人员、部门或用工状态，请 HR 核对后再使用。");
  if (mapped && existing) return existing;
  const id = existing?.id ?? crypto.randomUUID(),
    now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  const checks = [
    sourceCheck(db, scope, row),
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM ${probationIdentitySources}
      WHERE account_group_id=? AND source_id=? AND (archive_employee_id IS NULL OR archive_employee_id=?))`, g, row.source_id, id),
    departmentCheck(db, scope, row, org.id, org.centerId),
    tenantTransactionCheck(
      db,
      "NOT EXISTS(SELECT 1 FROM probation_roster_links WHERE account_group_id=? AND (source_id=? OR employee_id=?))",
      g,
      row.source_id,
      id,
    ),
  ];
  if (existing) {
    checks.push(
      tenantTransactionCheck(
        db,
        "EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND version=? AND employee_no=? AND name=? AND department_id=? AND status='active' AND employment_status='probation' AND deleted_at='')",
        g,
        id,
        existing.version,
        existing.employee_no,
        existing.name,
        org.id,
      ),
    );
    if (temporary) {
      checks.push(tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND employee_no=?)",g,row.employee_no));
      statements.push(db.prepare(`UPDATE employee_records SET employee_no=?,version=version+1,updated_at=?,updated_by=?
        WHERE account_group_id=? AND id=? AND version=?`).bind(row.employee_no,now,scope.actorUsername,g,id,existing.version));
    }
  } else {
    if (!distinct) checks.push(tenantTransactionCheck(db,`NOT EXISTS(${pendingQuery})`,g,departmentId,row.source_id));
    checks.push(
      tenantTransactionCheck(
        db,
        "NOT EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND employee_no=?)",
        g,
        row.employee_no,
      ),
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO employee_records(account_group_id,id,employee_no,name,center_id,center_name,department_id,department_name,position,hire_date,employment_status,created_by,created_at,updated_by,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,'probation',?,?,?,?)`,
        )
        .bind(
          g,
          id,
          row.employee_no,
          row.name,
          org.centerId,
          org.center,
          org.id,
          org.name,
          row.position,
          row.hire_date,
          scope.actorUsername,
          now,
          scope.actorUsername,
          now,
        ),
    );
  }
  statements.push(
    db
      .prepare(
        "INSERT INTO probation_roster_links(account_group_id,source_id,employee_id,created_by,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(g, row.source_id, id, scope.actorUsername, now),
    audit(
      db,
      scope,
      id,
      "probation_roster_prepare",
      temporary ? `从飞书试用花名册补正式工号：${temporary.employee_no} → ${row.employee_no}` : "从飞书试用花名册核对主档及归属部门",
      now,
    ),
  );
  await runTenantTransaction(db, scope, statements, { checks });
  return (
    temporary ? { ...temporary, employee_no:row.employee_no, version:temporary.version+1 } : existing ?? {
      id,
      employee_no: row.employee_no,
      name: row.name,
      center_id: org.centerId,
      department_id: org.id,
      position: row.position,
      version: 1,
      employment_status: "probation",
      status: "active",
      deleted_at: "",
    }
  );
}
