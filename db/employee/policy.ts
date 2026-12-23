import { hasCompensationPermissions, hasOwnerPermissions } from "../../lib/auth/rolePermissions";
import type { EmployeeGovernanceAccess, EmployeeRecord, EmployeeScopeCoordinates } from "./types";

export type { EmployeeGovernanceAccess } from "./types";

type EmployeePolicyTarget = Pick<EmployeeRecord, "centerId" | "departmentId"> & Partial<Pick<EmployeeRecord, "centerName">>;

export type EmployeeGovernancePolicy = {
  access: EmployeeGovernanceAccess;
  canRead(employee: EmployeePolicyTarget): boolean;
  canEdit(employee: EmployeePolicyTarget): boolean;
  canApprove(employee: EmployeePolicyTarget): boolean;
  canDelete(employee: EmployeePolicyTarget): boolean;
};

export function emptyEmployeeGovernanceAccess(): EmployeeGovernanceAccess { return { canManageSalary: false, canView: false, canCreate: false, canEditDirectly: false, canSubmitChanges: false, canDelete: false, canRestore: false, canApprove: false, canManageScopes: false, departmentManagerReadOnly: false, scopes: [], legacyReadOnly: false, legacyBusinessUnits: [], businessUnits: [] }; }
export function employeeRoleCapabilities(role: string) {
  const elevated = hasOwnerPermissions(role);
  return {
    elevated,
    canView: elevated,
    canCreate: elevated,
    canEditDirectly: elevated,
    canDelete: elevated,
    canRestore: elevated,
    canApprove: elevated,
    canManageSalary: hasCompensationPermissions(role),
    canManageScopes: role === "owner" || role === "site_admin",
  };
}
export function employeeWithinScope(employee: Pick<EmployeeRecord, "centerId" | "centerName" | "departmentId">, access: EmployeeGovernanceAccess) { if (access.businessUnits.includes("*")) return true; if (access.scopes.length) return access.scopes.some((scope) => scope.centerId === employee.centerId && (!scope.departmentId || scope.departmentId === employee.departmentId)); return access.legacyReadOnly && access.legacyBusinessUnits.some((unit) => unit === "*" || unit === employee.centerName); }
export function resolveHrbpScopes(input: { stableScopes: EmployeeScopeCoordinates[]; memberships: Array<{ role: string; businessUnit: string; status: string }>; centers: Array<{ id: string; label: string; status: string }> }): EmployeeScopeCoordinates[] { const result: EmployeeScopeCoordinates[] = []; const seen = new Set<string>(); const add = (scope: EmployeeScopeCoordinates) => { const key = `${scope.centerId}:${scope.departmentId}`; if (scope.centerId && !seen.has(key)) { seen.add(key); result.push(scope); } }; input.stableScopes.forEach(add); for (const membership of input.memberships) { if (membership.role !== "hrbp" || membership.status !== "active") continue; const centers = membership.businessUnit === "*" ? input.centers.filter((center) => center.status === "active") : input.centers.filter((center) => center.status === "active" && center.label.toLocaleLowerCase() === membership.businessUnit.toLocaleLowerCase()); for (const center of centers) add({ centerId: center.id, centerName: center.label, departmentId: "", departmentName: "全部部门" }); } return result; }
export function hrbpAccessFromScopes(scopes: EmployeeScopeCoordinates[]): EmployeeGovernanceAccess | null { if (!scopes.length) return null; return { ...emptyEmployeeGovernanceAccess(), canView: true, canSubmitChanges: true, scopes, businessUnits: [...new Set(scopes.map((scope) => scope.centerName))] }; }
export function createEmployeeGovernancePolicy(access: EmployeeGovernanceAccess): EmployeeGovernancePolicy { const canRead = (employee: EmployeePolicyTarget) => employeeWithinScope({ ...employee, centerName: employee.centerName ?? "" }, access); return { access, canRead, canEdit: (employee) => access.canEditDirectly && canRead(employee), canApprove: (employee) => access.canApprove && canRead(employee), canDelete: (employee) => access.canDelete && canRead(employee) }; }
