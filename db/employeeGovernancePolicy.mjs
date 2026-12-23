import { recognizedQualificationLevel } from "../app/qualification/employeeRecordPicker.mjs";
import { hasOwnerPermissions } from "../app/auth/roles.ts";

/**
 * Pure employee-governance authorization policy. Keeping this module free of
 * framework and database imports makes the most sensitive role/scope rules
 * directly executable in unit tests.
 */
export function employeeRoleCapabilities(role) {
  const elevated = hasOwnerPermissions(role);
  return {
    elevated,
    canView: elevated,
    canCreate: elevated,
    canEditDirectly: elevated,
    canDelete: elevated,
    canRestore: elevated,
    canApprove: elevated,
    canManageScopes: role === "owner" || role === "site_admin",
  };
}

export function employeeScopeMatches(employee, access) {
  if (access.businessUnits.includes("*")) return true;
  if (access.scopes.length) {
    return access.scopes.some((scope) => (
      scope.centerId === employee.centerId
      && (!scope.departmentId || scope.departmentId === employee.departmentId)
    ));
  }
  return access.legacyReadOnly && access.legacyBusinessUnits.some((unit) => (
    unit === "*" || unit === employee.centerName
  ));
}

export function resolveHrbpScopes({ stableScopes, memberships, centers }) {
  const activeCenters = centers.filter((center) => center.status === "active");
  const result = [];
  const seen = new Set();
  const add = (scope) => {
    const key = `${scope.centerId}:${scope.departmentId}`;
    if (!scope.centerId || seen.has(key)) return;
    seen.add(key);
    result.push(scope);
  };
  stableScopes.forEach(add);
  for (const membership of memberships) {
    if (membership.role !== "hrbp" || membership.status !== "active") continue;
    const targets = membership.businessUnit === "*"
      ? activeCenters
      : activeCenters.filter((center) => center.label.toLocaleLowerCase() === String(membership.businessUnit).toLocaleLowerCase());
    for (const center of targets) {
      add({
        centerId: center.id,
        centerName: center.label,
        departmentId: "",
        departmentName: "全部部门",
      });
    }
  }
  return result;
}

export function hrbpAccessFromScopes(scopes) {
  if (!scopes.length) return null;
  return {
    canView: true,
    canCreate: false,
    canEditDirectly: false,
    canSubmitChanges: true,
    canDelete: false,
    canRestore: false,
    canApprove: false,
    canManageScopes: false,
    departmentManagerReadOnly: false,
    scopes,
    legacyReadOnly: false,
    legacyBusinessUnits: [],
    businessUnits: [...new Set(scopes.map((scope) => scope.centerName))],
  };
}

function latestBy(items, selector) {
  return [...items].sort((left, right) => selector(right).localeCompare(selector(left)))[0];
}

function boundedProgress(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, Math.round(parsed))) : 0;
}

export function buildQualificationProjection(employee, reviews, idps) {
  const completedReviews = reviews.filter((review) => review.employeeId === employee.id && review.status === "completed");
  const latestReview = latestBy(completedReviews, (review) => review.updatedAt || "");
  const latestPlan = latestBy(idps.filter((plan) => plan.employeeId === employee.id), (plan) => plan.updatedAt || "");
  const progress = latestPlan?.actions?.length
    ? Math.round(latestPlan.actions.reduce((sum, action) => sum + boundedProgress(action.progress), 0) / latestPlan.actions.length)
    : 0;
  const latestRecord = latestBy(employee.qualificationHistory || [], (item) => item.decidedAt || "");
  const latestPassingRecord = latestBy(
    (employee.qualificationHistory || [])
      .map((item) => ({ ...item, level: recognizedQualificationLevel(item.level) }))
      .filter((item) => item.conclusion === "pass" && item.level),
    (item) => item.decidedAt || "",
  );
  const qualificationResult = latestReview?.conclusion || latestRecord?.conclusion || "pending";
  const idpPlan = latestPlan ? { ...latestPlan, progress } : null;
  return {
    // The qualification domain changes currentLevel only after a passing
    // decision. History can contain conditional and failed target levels.
    qualificationLevel: latestPassingRecord?.level || "",
    qualificationResult,
    qualificationHistory: (employee.qualificationHistory || []).slice(0, 80),
    qualificationMaterials: (employee.materials || []).slice(0, 80),
    idpPlan,
    idpProgress: progress,
  };
}

export function qualificationProjectionMatches(existing, projection) {
  return JSON.stringify({
    qualificationLevel: existing.qualificationLevel || "",
    qualificationResult: existing.qualificationResult || "",
    qualificationHistory: (existing.qualificationHistory || []).slice(0, 80),
    qualificationMaterials: (existing.qualificationMaterials || []).slice(0, 80),
    idpPlan: existing.idpPlan || null,
    idpProgress: boundedProgress(existing.idpProgress),
  }) === JSON.stringify(projection);
}
