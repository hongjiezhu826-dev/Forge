import { clip } from "./mappers";
import type { EmployeeBulkImportRow, EmployeeOrganizationSelection, EmployeeRecord } from "./types";

export const MAX_EMPLOYEE_IMPORT_ROWS = 100;

export type EmployeeImportError = {
  row: number;
  employeeNo: string;
  code: "duplicate-employee-no" | "invalid-organization" | "invalid-field" | "recycled-record" | "batch-too-large";
  message: string;
};

export type EmployeeImportPlanItem = {
  row: number;
  mode: "create" | "update";
  existingId?: string;
  expectedVersion?: number;
  value: EmployeeBulkImportRow;
  organization: EmployeeOrganizationSelection;
};

export type EmployeeImportPlan = { valid: EmployeeImportPlanItem[]; errors: EmployeeImportError[] };

export type EmployeeImportOrganization = {
  organizationsByIndex: ReadonlyMap<number, EmployeeOrganizationSelection>;
  existingByEmployeeNo: ReadonlyMap<string, Pick<EmployeeRecord, "id" | "employeeNo" | "status" | "version">>;
};

function normalized(value: unknown, max = 240) { return clip(value, max).toLocaleLowerCase(); }
function sourceRow(value: EmployeeBulkImportRow, index: number) { const parsed = Math.round(Number(value.sourceRow)); return Number.isFinite(parsed) && parsed >= 2 ? parsed : index + 2; }
function invalidDate(value: unknown) {
  const text = clip(value, 32);
  if (!text) return false;
  const match = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/u);
  if (!match) return true;
  const date = new Date(`${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}T00:00:00.000Z`);
  return Number.isNaN(date.valueOf()) || date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() + 1 !== Number(match[2]) || date.getUTCDate() !== Number(match[3]);
}

function invalidStatus(value: unknown) {
  const status = normalized(value, 32);
  return Boolean(status) && !["probation", "active", "leave", "试用期", "在职", "离职", "离岗", "离职/离岗"].includes(status);
}

export function planEmployeeImport(rows: EmployeeBulkImportRow[], organization: EmployeeImportOrganization): EmployeeImportPlan {
  if (rows.length > MAX_EMPLOYEE_IMPORT_ROWS) return {
    valid: [],
    errors: [{ row: 0, employeeNo: "", code: "batch-too-large", message: `单次最多导入 ${MAX_EMPLOYEE_IMPORT_ROWS} 条员工记录。` }],
  };

  const valid: EmployeeImportPlanItem[] = [];
  const errors: EmployeeImportError[] = [];
  const seen = new Map<string, number>();
  const existing = new Map([...organization.existingByEmployeeNo.entries()].map(([employeeNo, record]) => [normalized(employeeNo, 80), record]));

  for (const [index, value] of rows.entries()) {
    const row = sourceRow(value, index);
    const employeeNo = clip(value.employeeNo, 80);
    const key = normalized(employeeNo, 80);
    if (!employeeNo || !clip(value.name, 120) || !clip(value.centerName) || !clip(value.departmentName) || invalidDate(value.hireDate) || invalidStatus(value.employmentStatus)) {
      errors.push({ row, employeeNo, code: "invalid-field", message: "员工导入字段无效。" });
      continue;
    }
    if (seen.has(key)) {
      errors.push({ row, employeeNo, code: "duplicate-employee-no", message: `工号重复（首次出现于第 ${seen.get(key)} 行）。` });
      continue;
    }
    seen.set(key, row);
    const selection = organization.organizationsByIndex.get(index);
    if (!selection) {
      errors.push({ row, employeeNo, code: "invalid-organization", message: "找不到已启用的组织。" });
      continue;
    }
    const current = existing.get(key);
    if (current?.status === "deleted") {
      errors.push({ row, employeeNo, code: "recycled-record", message: "员工记录位于回收站。" });
      continue;
    }
    valid.push(current
      ? { row, mode: "update", existingId: current.id, expectedVersion: current.version, value, organization: selection }
      : { row, mode: "create", value, organization: selection });
  }
  return { valid, errors };
}
