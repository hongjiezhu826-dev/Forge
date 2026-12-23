import "server-only";
import { env } from "cloudflare:workers";
import { hasCompensationPermissions } from "../../auth/roles";
import { requireTenantScope, revalidateTenantScope } from "../../auth/accountGroupContext";
import { resolveCompensationSalary } from "../../../lib/compensation/salaryBasis";
import type { AuthenticatedUser } from "../../auth/singleUserAuth";
import { employeeDirectorySettings, employeeDirectoryRows } from "../../../db/employee/archiveRoster";
import { getEmployeeById, type EmployeeRecord } from "../../../db/employeeGovernance";
import { tenantMutationGuard } from "../../../db/tenantScope";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { buildMonthlyPayroll, type PayrollRow } from "../../../lib/mobile/orgPayrollMetrics";

export type EmployeePay = Pick<EmployeeRecord, "currentSalary" | "fixedSalary" | "performanceSalary" | "salaryCurrency" | "salaryStandard" | "hasCommission"> & { standardMonthlySalary: number | null };

function requirePayrollScope(session: AuthenticatedUser) {
  const scope = requireTenantScope(session);
  if (!hasCompensationPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied");
  return scope;
}

export async function readMonthlyPayroll(session: AuthenticatedUser, now: Date) {
  const scope = await revalidateTenantScope(env.DB, requirePayrollScope(session));
  const { directory } = await employeeDirectorySettings(env.DB, scope.accountGroupId, "archive");
  const guard = tenantMutationGuard(scope);
  const { results } = await env.DB.prepare(`SELECT e.hire_date hireDate,e.center_name centerName,e.current_salary currentSalary,
    e.fixed_salary fixedSalary,e.performance_salary performanceSalary,e.salary_currency salaryCurrency FROM ${employeeDirectoryRows(directory)} e WHERE e.account_group_id=? AND e.status='active'
    AND e.deleted_at='' AND e.employment_status IN ('active','probation') AND (${guard.sql})`).bind(scope.accountGroupId, ...guard.bindings).all<PayrollRow>();
  return buildMonthlyPayroll(results, true, now);
}

export async function readEmployeePayroll(session: AuthenticatedUser, employeeId: string | null): Promise<EmployeePay> {
  requirePayrollScope(session);
  if (!employeeId || employeeId.length > 80) throw expectedHttpError("invalid_request");
  const employee = await getEmployeeById(session, employeeId);
  if (!employee || employee.status !== "active" || !["active", "probation"].includes(employee.employmentStatus)) {
    throw expectedHttpError("resource_not_found");
  }
  const { currentSalary, fixedSalary, performanceSalary, salaryCurrency, salaryStandard, hasCommission } = employee;
  const standardMonthlySalary = resolveCompensationSalary({ currentSalaryCents: currentSalary, fixedSalaryCents: fixedSalary, performanceSalaryCents: performanceSalary }).amountCents;
  return { currentSalary, fixedSalary, performanceSalary, salaryCurrency, salaryStandard, hasCommission, standardMonthlySalary };
}
