import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import { normalizeQualificationProfileDraft } from "../../app/qualification/employeeRecordPicker.mjs";
import type { AuditEntry, QualificationEmployee, QualificationWorkspaceData } from "../../app/qualification/types";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from "../qualificationFiles";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "../tenantTransactions";
import { upgradeEmployee } from "./legacyCompat";
import { scopedDatabase } from "./shared";
import type { QualificationSession } from "./types";
import { getQualificationWorkspace } from "./workspace";

export async function updateHrbpQualificationEmployeeProfile(
  session: QualificationSession,
  sourceEmployee: QualificationEmployee,
  input: unknown,
  allowedEmployeeRecordIds: ReadonlySet<string>,
) {
  const { database, scope, key } = await scopedDatabase(session);
  if (!hasQualificationOwnerAuthority(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const employeeRecordId = String(sourceEmployee.employeeRecordId ?? "").trim().slice(0, 160);
  if (!sourceEmployee.id || !employeeRecordId || !allowedEmployeeRecordIds.has(employeeRecordId)) throw expectedHttpError("access_denied");
  const master = await database.prepare(`SELECT id,center_id,department_id,current_job_grade,qualification_employee_id,
    qualification_level,qualification_result,version,status FROM employee_records WHERE account_group_id=? AND id=? LIMIT 1`)
    .bind(scope.accountGroupId, employeeRecordId).first<Record<string, unknown>>();
  if (!master || master.status !== "active") throw expectedHttpError("state_conflict");
  const draft = normalizeQualificationProfileDraft(input) as { currentJobLevel: string; currentLevel: string; targetLevel: string };
  const current = await getQualificationWorkspace(session);
  const updatedAt = new Date().toISOString();
  const employee = upgradeEmployee({ ...sourceEmployee, ...draft, employeeRecordId, qualificationProfileStatus: "pending", updatedAt });
  const actorRole = "成员";
  const audit: AuditEntry = { id: `AUD-${crypto.randomUUID()}`, actor: scope.actorUsername, action: "qualification_profile_draft_update",
    entityType: "employee", entityId: employee.id, detail: `${actorRole} 更新员工职级与申报认证等级：${employee.name}`, createdAt: updatedAt };
  const next: QualificationWorkspaceData = { ...current, version: current.version + 1,
    employees: [employee, ...current.employees.filter((item) => item.id !== employee.id && item.employeeRecordId !== employeeRecordId)],
    audit: [audit, ...current.audit].slice(0, 1_200) };
  const payload = JSON.stringify(next);
  if (payload.length > 2_000_000) throw expectedHttpError("payload_too_large");
  const before = { currentJobGrade: String(master.current_job_grade ?? ""), qualificationEmployeeId: String(master.qualification_employee_id ?? "") };
  if (before.qualificationEmployeeId && before.qualificationEmployeeId !== employee.id) throw expectedHttpError("state_conflict");
  const after = { currentJobGrade: draft.currentJobLevel, qualificationEmployeeId: employee.id };
  const statements = [
    tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND version=? AND status='active')`,
      scope.accountGroupId, employeeRecordId, Number(master.version)),
    database.prepare(`UPDATE qualification_workspaces SET payload=?,version=?,updated_at=? WHERE account_group_id=? AND username=? AND version=?`)
      .bind(payload, next.version, updatedAt, scope.accountGroupId, key, current.version), tenantRequireChanges(database),
  ];
  if (JSON.stringify(before) !== JSON.stringify(after)) statements.push(
    database.prepare(`UPDATE employee_records SET current_job_grade=?,qualification_employee_id=?,
      version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='active'`)
      .bind(after.currentJobGrade, after.qualificationEmployeeId,
        `qualification-profile:${scope.actorUsername}`, updatedAt, scope.accountGroupId, employeeRecordId, Number(master.version)), tenantRequireChanges(database),
    database.prepare(`INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, crypto.randomUUID(), employeeRecordId, scope.actorUsername, "qualification_profile_grade_sync",
        `${actorRole} 在职业生涯档案维护职级与申报资料。`, JSON.stringify(before), JSON.stringify(after), updatedAt),
  );
  await runTenantTransaction(database, scope, statements, { checks: qualificationMaterialReferenceChecks(database, scope, qualificationReferenceKeys(next)) });
  return employee;
}
