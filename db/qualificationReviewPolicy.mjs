export const QUALIFICATION_REVIEW_RATINGS = new Set(["met", "partial", "gap", "insufficient"]);
export const QUALIFICATION_REVIEW_RECOMMENDATIONS = new Set(["pass", "conditional", "not_pass"]);

export function exactDepartmentScope(scopes, subject) {
  return scopes.some((scope) => (
    scope.centerId === subject.centerId
    && (!scope.departmentId || scope.departmentId === subject.departmentId)
  ));
}

export function resolveWorkflowRole(baseRole, canAdminWrite) {
  if (canAdminWrite) return "owner";
  if (baseRole === "department_manager") return "department_manager";
  return null;
}

export function canCancelQualificationReviewCase(role, status) {
  if (status === "awaiting_ai_pre_review" || status === "awaiting_distribution") return role === "owner" || role === "hrbp";
  return (role === "owner" || role === "hrbp") && (status === "in_review" || status === "ready_for_synthesis");
}

export function canArchiveQualificationReviewCase(role, status) {
  return (role === "owner" || role === "hrbp")
    && (status === "recommended" || status === "completed" || status === "rejected");
}

export function normalizeReviewItems(input, requirements) {
  const incoming = new Map(
    (Array.isArray(input) ? input : [])
      .filter((item) => item && typeof item === "object")
      .map((item) => [String(item.requirementId || ""), item]),
  );
  return requirements.map((requirement) => {
    const value = incoming.get(String(requirement.id)) || {};
    const submittedScore = typeof value.score === "number" && Number.isFinite(value.score) ? value.score : null;
    const rating = QUALIFICATION_REVIEW_RATINGS.has(value.rating) ? value.rating : "unrated";
    return {
      requirementId: String(requirement.id),
      category: typeof requirement.category === "string" ? requirement.category : undefined,
      groupCode: typeof requirement.groupCode === "string" ? requirement.groupCode : undefined,
      dimension: String(requirement.dimension || ""),
      ...(typeof requirement.name === "string" && requirement.name.trim() ? { name: requirement.name.trim() } : {}),
      requirement: String(requirement.description || ""),
      score: submittedScore,
      rating,
      comment: typeof value.comment === "string" ? value.comment.trim().slice(0, 4_000) : "",
    };
  });
}

function validReviewItemScore(item) {
  if (item.category === "key-difference" || item.groupCode === "KD") return true;
  if (typeof item.score !== "number" || !Number.isFinite(item.score)) {
    return QUALIFICATION_REVIEW_RATINGS.has(item.rating);
  }
  if (item.category === "key-capability") return [0, 1, 2, 3].includes(item.score);
  if (item.category === "key-contribution" && item.groupCode === "KC-ORG") return item.score === 0 || item.score === 0.5;
  if (item.category === "key-contribution") return [0, 1, 2].includes(item.score);
  return QUALIFICATION_REVIEW_RATINGS.has(item.rating);
}

export function reviewSubmissionComplete(items, recommendation) {
  return items.length > 0
    && items.every((item) => validReviewItemScore(item))
    && QUALIFICATION_REVIEW_RECOMMENDATIONS.has(recommendation);
}

export function safeCsvCell(value) {
  const text = String(value ?? "").replace(/\r\n?|\n/g, " ").replace(/\u0000/g, "");
  // Spreadsheet applications may ignore leading whitespace/control characters
  // before interpreting a formula. Prefix every such payload with an apostrophe
  // so exported reviewer comments remain inert data when opened in Excel.
  const guarded = /^[\t\f\v]|^\s*[=+\-@]/u.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
}
