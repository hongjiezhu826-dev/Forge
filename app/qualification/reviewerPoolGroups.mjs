function text(value) {
  return String(value ?? "").trim();
}

function tags(value) {
  try {
    const parsed = Array.isArray(value) ? value : JSON.parse(text(value) || "[]");
    return [...new Set(parsed.map(text).filter(Boolean))].slice(0, 12);
  } catch {
    return [];
  }
}

function compareLabel(left, right) {
  return text(left).localeCompare(text(right), "zh-CN");
}

/**
 * Project eligible reviewers and enrich their entries with optional pool metadata.
 */
export function buildAutomaticReviewerPool(rows) {
  const members = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const reviewerUserId = text(row.reviewer_user_id);
    const accountRole = text(row.account_role);
    const centerId = text(row.center_id);
    if (!reviewerUserId || text(row.account_status) !== "active") continue;
    if (accountRole !== "department_manager" && !(accountRole === "owner" && centerId)) continue;
    let member = members.get(reviewerUserId);
    if (!member) {
      const reviewerUsername = text(row.reviewer_username);
      member = {
        id: text(row.pool_id) || `AUTO-${reviewerUserId}`,
        reviewerUserId,
        reviewerUsername,
        displayName: text(row.display_name) || reviewerUsername,
        accountStatus: "active",
        accountRole,
        status: "active",
        expertiseTags: tags(row.expertise_tags),
        capacity: Math.max(1, Math.min(20, Number(row.capacity) || 3)),
        notes: text(row.notes),
        maintainedBy: text(row.maintained_by),
        createdAt: text(row.created_at),
        updatedAt: text(row.updated_at),
        scopes: [],
      };
      members.set(reviewerUserId, member);
    }
    const departmentId = text(row.department_id);
    if (!centerId) continue;
    const scopeKey = `${centerId}:${departmentId}`;
    if (!member.scopes.some((scope) => `${scope.centerId}:${scope.departmentId}` === scopeKey)) {
      member.scopes.push({
        centerId,
        centerName: text(row.center_name),
        departmentId,
        departmentName: text(row.department_name),
      });
    }
  }
  return [...members.values()]
    .map((member) => ({
      ...member,
      scopes: member.scopes.sort((left, right) => compareLabel(left.centerName, right.centerName) || compareLabel(left.departmentName, right.departmentName)),
    }))
    .sort((left, right) => compareLabel(left.displayName, right.displayName) || compareLabel(left.reviewerUsername, right.reviewerUsername));
}

/** A multi-department manager appears under every assigned center/department. */
export function groupReviewerPool(members, reviewCenters = []) {
  const centers = new Map(reviewCenters.map(center => [center.centerId, { ...center, departments: new Map() }]));
  for (const member of Array.isArray(members) ? members : []) {
    const scopes = member.scopes?.length ? member.scopes : [{
      centerId: "",
      centerName: "未分配中心",
      departmentId: "",
      departmentName: "未分配部门",
    }];
    for (const scope of scopes) {
      const centerId = text(scope.centerId);
      const centerKey = centerId || "__unassigned_center__";
      const departmentId = text(scope.departmentId);
      const departmentKey = departmentId || "__unassigned_department__";
      if (!centers.has(centerKey)) {
        centers.set(centerKey, {
          centerId,
          centerName: text(scope.centerName) || "未分配中心",
          departments: new Map(),
        });
      }
      const center = centers.get(centerKey);
      if (!center.departments.has(departmentKey)) {
        center.departments.set(departmentKey, {
          departmentId,
          departmentName: text(scope.departmentName) || (centerId && !departmentId ? "中心级评委" : "未分配部门"),
          members: [],
        });
      }
      const department = center.departments.get(departmentKey);
      if (!department.members.some((item) => item.reviewerUserId === member.reviewerUserId)) department.members.push(member);
    }
  }
  return [...centers.values()]
    .map((center) => ({
      centerId: center.centerId,
      centerName: center.centerName,
      departments: [...center.departments.values()]
        .map((department) => ({ ...department, members: department.members.sort((left, right) => compareLabel(left.displayName, right.displayName)) }))
        .sort((left, right) => Number(!left.departmentId) - Number(!right.departmentId) || compareLabel(left.departmentName, right.departmentName)),
    }))
    .sort((left, right) => Number(!left.centerId) - Number(!right.centerId) || compareLabel(left.centerName, right.centerName));
}

/**
 * Owner can only assign an HRBP whose stable scope covers the employee.
 * Display labels remain searchable, but never participate in authorization.
 */
export function filterHrbpOptionsForEmployee(options, employee, query = "") {
  const centerId = text(employee?.centerId);
  const departmentId = text(employee?.departmentId);
  if (!centerId || !departmentId) return [];
  const scoped = (Array.isArray(options) ? options : []).filter((option) =>
    option?.role === "hr_specialist" || (Array.isArray(option?.scopes) ? option.scopes : []).some((scope) =>
      text(scope.centerId) === centerId
      && (!text(scope.departmentId) || text(scope.departmentId) === departmentId)));
  const needle = text(query).toLocaleLowerCase("zh-CN");
  if (!needle) return scoped;
  return scoped.filter((option) => text([
    option.displayName,
    option.username,
    ...option.scopes.flatMap((scope) => [scope.centerName, scope.departmentId ? scope.departmentName : ""]),
  ].join(" ")).toLocaleLowerCase("zh-CN").includes(needle));
}
