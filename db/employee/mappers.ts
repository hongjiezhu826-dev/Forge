import type { EmployeeAuditEvent, EmployeeChangeRequest, EmployeeHrbpScope, EmployeeManagerScope, EmployeeRecord } from "./types";

export function clip(value: unknown, max = 240) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
export function numberOrNull(value: unknown) { if (value === null || value === undefined || value === "") return null; const parsed = Number(value); return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null; }
export function boundedInteger(value: unknown, fallback = 0, min = 0, max = 100) { const parsed = Number(value); return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.round(parsed))) : fallback; }
export function parseJson<T>(value: unknown, fallback: T): T { if (typeof value !== "string" || !value) return fallback; try { return JSON.parse(value) as T; } catch { return fallback; } }
export function json(value: unknown) { return JSON.stringify(value ?? null); }
export function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
export function cleanJsonArray(value: unknown, limit = 80) { return Array.isArray(value) ? value.slice(0, limit) : []; }

export function employeeFromRow(row: Record<string, unknown>): EmployeeRecord {
  const employmentStatus = String(row.employment_status); const status = String(row.status); const idpValue = parseJson<unknown>(row.idp_plan_payload, {});
  return {
    id: String(row.id), employeeNo: String(row.employee_no ?? ""), name: String(row.name ?? ""), email: String(row.email ?? ""),
    ...(typeof row.roster_employee_no === "string" && { rosterNumber: { value: row.roster_employee_no, verified: row.roster_number_verified === 1 } }),
    centerId: String(row.center_id ?? ""), centerName: String(row.center_name ?? ""), departmentId: String(row.department_id ?? ""), departmentName: String(row.department_name ?? ""),
    position: String(row.position ?? ""), jobLevel: String(row.job_level ?? ""), hireDate: String(row.hire_date ?? ""),
    employmentStatus: employmentStatus || "active",
    currentSalary: row.current_salary === null || row.current_salary === undefined ? null : Number(row.current_salary), salaryCurrency: String(row.salary_currency ?? "CNY") || "CNY",
    fixedSalary: row.fixed_salary === null || row.fixed_salary === undefined ? null : Number(row.fixed_salary), performanceSalary: row.performance_salary === null || row.performance_salary === undefined ? null : Number(row.performance_salary), hasCommission: Number(row.has_commission) === 1,
    salaryStandard: String(row.salary_standard ?? ""), currentJobGrade: String(row.current_job_grade ?? ""), qualificationLevel: String(row.qualification_level ?? ""), qualificationResult: String(row.qualification_result ?? ""),
    qualificationHistory: parseJson<unknown[]>(row.qualification_history_payload, []), qualificationMaterials: parseJson<unknown[]>(row.qualification_materials_payload, []),
    idpPlan: idpValue && typeof idpValue === "object" && !Array.isArray(idpValue) && Object.keys(idpValue as object).length ? idpValue as Record<string, unknown> : null,
    idpProgress: boundedInteger(row.idp_progress), performanceHistory: parseJson<unknown[]>(row.performance_history_payload, []), talentReviews: parseJson<unknown[]>(row.talent_review_payload, []),
    sourceCandidateId: String(row.source_candidate_id ?? ""), sourceApplicationId: String(row.source_application_id ?? ""), qualificationEmployeeId: String(row.qualification_employee_id ?? ""),
    version: Math.max(1, Number(row.version) || 1), status: status === "deleted" ? "deleted" : "active", deletedAt: String(row.deleted_at ?? ""), deletedBy: String(row.deleted_by ?? ""),
    createdBy: String(row.created_by ?? ""), createdAt: String(row.created_at ?? ""), updatedBy: String(row.updated_by ?? ""), updatedAt: String(row.updated_at ?? ""),
  };
}
export function changeFromRow(row: Record<string, unknown>, employeeName = ""): EmployeeChangeRequest { const status = String(row.status); return { id: String(row.id), employeeId: String(row.employee_id), employeeName, requestedBy: String(row.requested_by), requestorRole: String(row.requestor_role), businessUnitScope: String(row.business_unit_scope ?? ""), baseVersion: Number(row.base_version) || 1, patch: parseJson<Partial<EmployeeRecord>>(row.patch_payload, {}), reason: String(row.reason ?? ""), status: status === "approved" || status === "rejected" ? status : "pending", reviewedBy: String(row.reviewed_by ?? ""), reviewedAt: String(row.reviewed_at ?? ""), reviewNote: String(row.review_note ?? ""), createdAt: String(row.created_at ?? ""), updatedAt: String(row.updated_at ?? "") }; }
export function auditFromRow(row: Record<string, unknown>, elevated: boolean): EmployeeAuditEvent { return { id: String(row.id), employeeId: String(row.employee_id), actorUsername: String(row.actor_username), action: String(row.action), detail: String(row.detail ?? ""), beforeSnapshot: elevated ? parseJson<Record<string, unknown>>(row.before_snapshot, {}) : {}, afterSnapshot: elevated ? parseJson<Record<string, unknown>>(row.after_snapshot, {}) : {}, createdAt: String(row.created_at) }; }
export function scopeFromRow(row: Record<string, unknown>): EmployeeHrbpScope { return { id: String(row.id), username: String(row.username), centerId: String(row.center_id), centerName: String(row.center_name ?? ""), departmentId: String(row.department_id), departmentName: String(row.department_name ?? ""), status: String(row.status) === "revoked" ? "revoked" : "active", assignedBy: String(row.assigned_by), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
export function managerScopeFromRow(row: Record<string, unknown>): EmployeeManagerScope { return { id: String(row.id), userId: String(row.user_id), username: String(row.username ?? row.username_snapshot ?? ""), centerId: String(row.center_id), centerName: String(row.center_name ?? ""), departmentId: String(row.department_id), departmentName: String(row.department_name ?? "") || (String(row.department_id || "") ? "" : "全部部门"), status: String(row.status) === "revoked" ? "revoked" : "active", assignedByUserId: String(row.assigned_by_user_id), assignedBy: String(row.assigned_by_username ?? ""), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
