import { hasCapability } from "../../app/auth/capabilities";
import type { ProbationCase } from "../../lib/probation/types";
import { conflict } from "../../lib/probation/validation";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { tenantRequireChanges } from "../tenantTransactions";

type MasterState = {
  status: string;
  employmentStatus: string;
  probationEndsOn: string;
  version: number;
};

async function probationMaster(db: D1Database, scope: TenantScope, employeeId: string) {
  if (!hasCapability(scope.effectiveRole, "employee.master.commitProbationOutcome"))
    throw expectedHttpError("access_denied");
  const employee = await db.prepare(`SELECT status,employment_status employmentStatus,probation_ends_on probationEndsOn,version
    FROM employee_records WHERE account_group_id=? AND id=? AND deleted_at=''`)
    .bind(scope.accountGroupId, employeeId).first<MasterState>();
  if (!employee) throw expectedHttpError("access_denied");
  return employee;
}

function masterUpdate(db: D1Database, scope: TenantScope, record: ProbationCase, employee: MasterState, at: string, change: {
  employmentStatus: "probation" | "active" | "leave";
  probationEndsOn: string;
  effectiveOn: string;
  detail: string;
}) {
  const group = scope.accountGroupId;
  const archiveRef = crypto.randomUUID();
  const before = { employmentStatus: employee.employmentStatus, probationEndsOn: employee.probationEndsOn, version: employee.version };
  const after = { employmentStatus: change.employmentStatus, probationEndsOn: change.probationEndsOn, version: employee.version + 1,
    probationCaseId: record.id, effectiveOn: change.effectiveOn };
  return { archiveRef, statements: [
    db.prepare(`UPDATE employee_records SET employment_status=?,probation_ends_on=?,version=version+1,updated_by=?,updated_at=?
      WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='' AND employment_status='probation'`)
      .bind(change.employmentStatus, change.probationEndsOn, scope.actorUsername, at, group, record.employeeId, employee.version),
    tenantRequireChanges(db),
    db.prepare(`INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
      VALUES(?,?,?,?,'update',?,?,?,?)`)
      .bind(group, archiveRef, record.employeeId, scope.actorUsername, change.detail, JSON.stringify(before), JSON.stringify(after), at),
    tenantRequireChanges(db),
  ] };
}

export async function probationExtension(db: D1Database, scope: TenantScope, record: ProbationCase) {
  const employee = await probationMaster(db, scope, record.employeeId);
  if (employee.status !== "active" || employee.employmentStatus !== "probation")
    conflict("员工主档已变更，请核对试用期状态。");
  return masterUpdate(db, scope, record, employee, record.updatedAt, {
    employmentStatus: "probation", probationEndsOn: record.endsOn, effectiveOn: record.endsOn, detail: "延长试用期",
  }).statements;
}

export async function probationOutcomeReceipt(db: D1Database, scope: TenantScope, record: ProbationCase, at: string) {
  const review = record.review;
  const confirmation = review?.decided ?? review?.managerBy;
  if (!review || !confirmation || review.recorded || (review.decision !== "转正" && review.decision !== "不予录用"))
    conflict("请核对办理结果，人工办理须填写主档凭据。");
  const employee = await probationMaster(db, scope, record.employeeId);
  const employmentStatus = review.decision === "转正" ? "active" : "leave";
  if (employee.status !== "active" || employee.employmentStatus !== "probation") {
    if (review.decision !== "转正") conflict("员工主档已变更，请核对已有的办理记录。");
    const previous = await db.prepare(`SELECT id FROM employee_audit_events
      WHERE account_group_id=? AND employee_id=? AND created_at>=? AND action IN ('update','change_approved')
        AND json_extract(before_snapshot,'$.employmentStatus')='probation'
        AND json_extract(after_snapshot,'$.employmentStatus')='active' ORDER BY created_at DESC,id LIMIT 2`)
      .bind(scope.accountGroupId, record.employeeId, confirmation.at).all<{id: string}>();
    if (previous.results.length !== 1) conflict("主档状态已变更，请核对已有的转正办理记录。");
    return { archiveRef: previous.results[0].id, statements: [] };
  }
  return masterUpdate(db, scope, record, employee, at, {
    employmentStatus, probationEndsOn: employee.probationEndsOn, effectiveOn: review.effectiveOn,
    detail: review.decision === "转正" ? "试用期转正办理" : "试用期不予录用",
  });
}
