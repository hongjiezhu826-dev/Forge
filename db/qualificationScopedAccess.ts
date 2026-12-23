import { env } from "cloudflare:workers";
import { hasQualificationOwnerAuthority } from "../app/qualification/accessPolicy";
import { getQualificationWorkflowEmployee, listQualificationEmployeeDirectory } from "./qualificationDirectory";
import { getEmployeeGovernanceAccess } from "./employeeGovernance";

import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { QualificationEmployee, QualificationWorkspaceData } from "../app/qualification/types";
import { synchronizeQualificationEmployees } from "../app/qualification/employeeRecordPicker.mjs";
import { listEmployeeGovernance } from "./employeeGovernance";
import { listOrganizationDirectory } from "./organizationDirectory";
import { getOwnerQualificationWorkspace, qualificationSourceFromRows, type QualificationWorkspaceRow } from "./qualification";
import { isQualificationObjectKeyInGroup } from "./qualificationFiles";
import { exactDepartmentScope } from "./qualificationReviewPolicy.mjs";

export async function getScopedQualificationRole(session: AuthenticatedUser): Promise<"department_manager" | "hrbp" | null> {
  const scope = requireTenantScope(session);
  if (scope.effectiveRole !== session.role || scope.actorUserId !== session.userId || scope.actorUsername.toLowerCase() !== session.username.toLowerCase())
    throw expectedHttpError("access_denied");
  return session.role === "department_manager" ? "department_manager" as const : null;
}

type IdpReviewReference = { employeeId: string; reviewId: string };

async function resolveIdpReviewSource(session: AuthenticatedUser, workspace: QualificationWorkspaceData, reference: IdpReviewReference) {
  const review = workspace.reviews.find((item) =>
    item.id === reference.reviewId && item.employeeId === reference.employeeId && item.status === "completed");
  const standard = review && workspace.standards.find((item) => item.id === review.standardId);
  const binding = workspace.employees.find((item) => item.id === reference.employeeId);
  if (!review || !standard || !binding?.employeeRecordId) return undefined;
  const master = await getQualificationWorkflowEmployee(session, binding.employeeRecordId);
  if (!master) return undefined;
  const [employee] = synchronizeQualificationEmployees([binding], [master]) as Array<QualificationEmployee & { employeeRecordId: string }>;
  return { employee, review, standard, employeeVersion: master.version };
}

export async function getScopedQualificationWorkspace(session: AuthenticatedUser, idpReview?: IdpReviewReference) {
  if (hasQualificationOwnerAuthority(session.role)) {
    const [workspace, employees, organizationDirectory, access] = await Promise.all([
      getOwnerQualificationWorkspace(session), listQualificationEmployeeDirectory(session),
      listOrganizationDirectory(requireTenantScope(session)), getEmployeeGovernanceAccess(session, "master"),
    ]);
    // Completed reviews resolve their persisted binding against the employee master. The roster still drives the visible employee directory.
    const idpSource = idpReview && await resolveIdpReviewSource(session, workspace, idpReview);
    const visibleEmployees = synchronizeQualificationEmployees(workspace.employees, employees) as QualificationWorkspaceData["employees"];
    return {
      workspace: { ...workspace, employees: visibleEmployees },
      access: { ...access, canView: true, canSubmitChanges: true, businessUnits: ["*"], organizationDirectory },
      idpSource,
    };
  }
  if (!await getScopedQualificationRole(session)) {
    throw expectedHttpError("access_denied");
  }
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw expectedHttpError("access_denied");
  const scope = requireTenantScope(session);
  await revalidateTenantScope(database,scope);
  const [governance, sources, directory] = await Promise.all([
    listEmployeeGovernance(session),
    database.prepare("SELECT username,payload,version,updated_at FROM qualification_workspaces WHERE account_group_id=? ORDER BY username")
      .bind(scope.accountGroupId).all<QualificationWorkspaceRow>(),
    listOrganizationDirectory(scope),
  ]);
  const merged = qualificationSourceFromRows(sources.results);
  const visibleEmployees = synchronizeQualificationEmployees(
    merged.employees,
    governance.employees,
    { includeUnbound: false },
  ) as QualificationWorkspaceData["employees"];
  const visibleEmployeeIds = new Set(visibleEmployees.map((employee) => employee.id));
  const visibleReviews = merged.reviews.filter((review) => visibleEmployeeIds.has(review.employeeId));
  const visibleIdps = merged.idps.filter((idp) => idp.source?.type !== "talent_assessment" && visibleEmployeeIds.has(idp.employeeId)
    && visibleReviews.some((review) => review.id === idp.reviewId && review.employeeId === idp.employeeId));
  const relevantStandardIds = new Set(visibleReviews.map((review) => review.standardId));
  const visibleStandards = merged.standards.filter((standard) => {
    if (relevantStandardIds.has(standard.id)) return true;
    if (standard.centerId && standard.departmentId) {
      return exactDepartmentScope(governance.access.scopes, {
        centerId: standard.centerId,
        departmentId: standard.departmentId,
      });
    }
    return false;
  });
  const visibleStandardGroups = new Set(visibleStandards.map((standard) => standard.sequenceCode || standard.jobFamily));
  const workspace: QualificationWorkspaceData = {
    ...merged,
    standardGroupOrder: (merged.standardGroupOrder ?? []).filter((group) => visibleStandardGroups.has(group)),
    standards: visibleStandards,
    employees: visibleEmployees,
    reviews: visibleReviews,
    idps: visibleIdps,
    trash: [],
    audit: [],
  };
  const allowedCenters = new Set(governance.access.scopes.map((scope) => scope.centerId));
  const organizationDirectory = {
    centers: directory.centers.filter((center) => allowedCenters.has(center.id)),
    departments: directory.departments.filter((department) => exactDepartmentScope(
      governance.access.scopes,
      { centerId: department.centerId, departmentId: department.id },
    )),
    positions: directory.positions.filter((position) => exactDepartmentScope(
      governance.access.scopes,
      { centerId: position.centerId, departmentId: position.departmentId },
    )),
  };
  const current = await getEmployeeGovernanceAccess(session, "master");
  if (governance.access.scopes.some(grant => !exactDepartmentScope(current.scopes,grant))) throw expectedHttpError("access_denied");
  await revalidateTenantScope(database,scope);
  return { workspace, access: { ...governance.access, organizationDirectory }, idpSource: undefined };
}

export async function canAccessScopedQualificationMaterial(session: AuthenticatedUser, objectKey: string) {
  if (!await getScopedQualificationRole(session)) return false;
  if (!isQualificationObjectKeyInGroup(requireTenantScope(session), objectKey)) return false;
  const { workspace } = await getScopedQualificationWorkspace(session);
  return workspace.employees.some((employee) => employee.materials.some((material) => material.objectKey === objectKey))
    || workspace.standards.some((standard) => standard.attachments.some((material) => material.objectKey === objectKey));
}
