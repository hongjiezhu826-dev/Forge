import { DomainError } from "../../lib/server/httpErrors";
import type { EmployeeChangeRequest, EmployeeRecord } from "./types";

const numberFields = ["employeeNo", "employee_no", "rosterNumber", "sourceEmployeeNo", "source_employee_no"] as const;
const rosterFields = [...numberFields, "sourceNumberVerified", "source_number_verified", "name", "centerId", "centerName", "departmentId", "departmentName", "position", "hireDate", "employmentStatus"] as const;

export function includesRosterFields(patch: object) {
  return rosterFields.some(key => Object.hasOwn(patch, key));
}

export function requireEditableRosterFields(employee: EmployeeRecord, patch: object) {
  if (employee.rosterNumber && includesRosterFields(patch)) throw new DomainError({
    code: "EMPLOYEE_ARCHIVE_ROSTER_FIELDS", status: 409, reasonCode: "employee_archive_roster_fields",
    publicMessage: "工号、姓名、中心、部门、岗位、入职日期和在职状态由飞书花名册维护。请在花名册中修改。",
  });
}

export function employeeForArchive(employee: EmployeeRecord): EmployeeRecord {
  return employee.rosterNumber ? { ...employee, employeeNo: employee.rosterNumber.value } : employee;
}

// Historical snapshots stay intact in storage. Their internal numbers are not part of the managed archive response.
export function withoutSystemNumber(fields: Record<string, unknown>) {
  const result = { ...fields };
  for (const key of numberFields) delete result[key];
  return result;
}

export function requestForRoster(request: EmployeeChangeRequest): EmployeeChangeRequest {
  return includesRosterFields(request.patch)
    ? { ...request, patch: withoutSystemNumber(request.patch), rosterFieldsLocked: true } : request;
}
