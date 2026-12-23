import "server-only";
import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../../auth/accountGroupContext";
import type { AccessManifest } from "../../auth/accessTypes";
import { hasCapability } from "../../auth/capabilities";
import type { AuthenticatedUser } from "../../auth/singleUserAuth";
import { employeeDirectorySettings } from "../../../db/employee/archiveRoster";
import { getEmployeeGovernanceAccess } from "../../../db/employeeGovernance";
import type { EmployeeRecord } from "../../../db/employee/types";
import { tenantMutationGuard } from "../../../db/tenantScope";

export type RosterEmployee = Pick<EmployeeRecord, "id" | "employeeNo" | "name" | "centerName" | "departmentName" |
  "position" | "jobLevel" | "currentJobGrade" | "employmentStatus" | "hireDate" | "qualificationLevel" | "qualificationResult"> & { inReview?: number };

export async function readMobileRoster(session: AuthenticatedUser, manifest: AccessManifest, includeReview = false) {
  const scope = await revalidateTenantScope(env.DB, requireTenantScope(session));
  const { directory, managed } = await employeeDirectorySettings(env.DB, scope.accountGroupId, "archive");
  const access = manifest.capabilities["employees.governance"].canView ? await getEmployeeGovernanceAccess(session) : null;
  const personal = !access?.canView;
  if (personal && !hasCapability(scope.effectiveRole, "qualification.self.read")) {
    return { employees: [] as RosterEmployee[], scopeLabel: "无访问权限", canOpenArchive: false };
  }

  const guard = tenantMutationGuard(scope);
  const conditions = ["e.account_group_id=?", "e.status='active'", "e.deleted_at=''", "e.employment_status IN ('active','probation')", guard.sql];
  const bindings: unknown[] = [scope.accountGroupId, ...guard.bindings];
  if (personal) {
    conditions.push("EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=e.account_group_id AND b.user_id=? AND b.employee_id=e.id)");
    bindings.push(scope.actorUserId);
  } else if (access.departmentManagerReadOnly) {
    conditions.push(`EXISTS(SELECT 1 FROM employee_manager_scopes s
      JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
      JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.kind='department' AND d.center_id=c.id AND d.status='active'
      WHERE s.account_group_id=e.account_group_id AND s.user_id=? AND s.status='active'
        AND s.center_id=e.center_id AND s.department_id=e.department_id)`);
    bindings.push(scope.actorUserId);
  } else if (!access.businessUnits.includes("*")) {
    conditions.push("0");
  }

  if (directory === "archive") conditions.push("(src.account_group_id IS NULL OR m.employee_id IS NOT NULL)");
  const rosterJoin = directory === "archive" ? `LEFT JOIN employee_archive_roster_sources src ON src.account_group_id=e.account_group_id AND src.enabled=1
    LEFT JOIN employee_archive_roster_members m ON m.account_group_id=e.account_group_id AND m.source_key=src.source_key AND m.employee_id=e.id AND m.in_scope=1` : "";
  const canSeeReviews = includeReview && !personal && manifest.capabilities.qualification.canView &&
    (manifest.scopeSummary.includes("qualification:all-members") || manifest.scopeSummary.includes("qualification:managed-departments"));
  const sameDepartment = access?.departmentManagerReadOnly ? "AND c.center_id=e.center_id AND c.department_id=e.department_id" : "";
  const reviewColumn = canSeeReviews ? `,EXISTS(SELECT 1 FROM qualification_review_cases c WHERE c.account_group_id=e.account_group_id
    AND c.employee_record_id=e.id AND c.qualification_employee_id=e.qualification_employee_id AND c.archived_at=''
    AND c.status IN ('awaiting_ai_pre_review','awaiting_distribution','in_review','ready_for_synthesis','recommended') ${sameDepartment}) inReview` : "";
  const { results } = await env.DB.prepare(`SELECT e.id,${directory === "archive" ? "COALESCE(m.source_employee_no,e.employee_no)" : "e.employee_no"} employeeNo,e.name,
    e.center_name centerName,e.department_name departmentName,e.position,e.job_level jobLevel,e.current_job_grade currentJobGrade,
    e.employment_status employmentStatus,e.hire_date hireDate,e.qualification_level qualificationLevel,e.qualification_result qualificationResult${reviewColumn}
    FROM employee_records e ${rosterJoin} WHERE ${conditions.map(sql => "(" + sql + ")").join(" AND ")}
    ORDER BY e.center_name,e.department_name,e.name,e.id`).bind(...bindings).all<RosterEmployee>();
  return { employees: results, scopeLabel: personal ? "本人档案" : access.departmentManagerReadOnly ? "授权部门" : managed ? "飞书花名册" : "员工档案", canOpenArchive: !personal };
}
