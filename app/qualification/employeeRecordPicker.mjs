const P_LEVELS = new Set(["P1", "P2", "P3", "P4", "P5", "P6", "P7"]);
const QUALIFICATION_LEVELS = new Set(["L1", "L2", "L3", "L4", "L5"]);
const QUALIFICATION_LEVEL_BY_P_LEVEL = {
  P1: "L1", P2: "L1", P3: "L2", P4: "L2", P5: "L3", P6: "L4", P7: "L5",
};

function normalized(value) {
  return String(value ?? "").normalize("NFKC").trim().toLocaleLowerCase("zh-CN");
}

export function filterEmployeeRecordOptions(options, query, selectedId = "") {
  const safeOptions = Array.isArray(options) ? options.filter((item) => item && item.id) : [];
  const tokens = normalized(query).split(/\s+/u).filter(Boolean);
  const matched = tokens.length
    ? safeOptions.filter((item) => {
        const searchable = normalized([
          item.name,
          item.employeeNo,
          item.centerName,
          item.departmentName,
          item.position,
        ].join(" "));
        return tokens.every((token) => searchable.includes(token));
      })
    : [...safeOptions];
  const selected = safeOptions.find((item) => item.id === selectedId);
  return selected && !matched.some((item) => item.id === selected.id)
    ? [selected, ...matched]
    : matched;
}

export function qualificationEmployeeFromRecord(record, qualificationEmployeeId, updatedAt) {
  return {
    id: qualificationEmployeeId,
    employeeRecordId: String(record?.id ?? ""),
    centerId: String(record?.centerId ?? "").trim(),
    centerName: String(record?.centerName ?? "").trim() || "未分配中心",
    departmentId: String(record?.departmentId ?? "").trim(),
    name: String(record?.name ?? "").trim(),
    department: String(record?.departmentName ?? "").trim() || "未归类部门",
    position: String(record?.position ?? "").trim() || "岗位待补充",
    // Canonical employee data proves identity and organization only. Job grade
    // and qualification levels are HRBP-owned draft fields and must not be
    // inferred or copied before the qualification flow is completed.
    currentJobLevel: "",
    currentLevel: "",
    targetLevel: "",
    qualificationProfileStatus: "pending",
    summary: "",
    experiences: [],
    achievements: [],
    certifications: [],
    qualificationHistory: [],
    materials: [],
    updatedAt,
  };
}

export function normalizeQualificationProfileDraft(input) {
  const currentJobLevel = String(input?.currentJobLevel ?? "").normalize("NFKC").trim().toUpperCase();
  const targetLevel = String(input?.targetLevel ?? "").normalize("NFKC").trim().toUpperCase();
  if (currentJobLevel && !P_LEVELS.has(currentJobLevel)) throw new TypeError("当前职级仅支持 P1—P7，或留空待补录。");
  if (targetLevel && !QUALIFICATION_LEVELS.has(targetLevel)) throw new TypeError("本次申报任职资格仅支持 L1—L5，或留空待补录。");
  // The certified level is owned by a completed passing review. Never accept
  // it from an imported employee row or a profile-draft request.
  return { currentJobLevel, currentLevel: "", targetLevel };
}

export function recognizedQualificationLevel(value) {
  const code = String(value ?? "").normalize("NFKC").trim().toUpperCase();
  if (QUALIFICATION_LEVELS.has(code)) return code;
  return P_LEVELS.has(code) ? QUALIFICATION_LEVEL_BY_P_LEVEL[code] : "";
}

export function groupQualificationEmployeesByOrganization(employees, directory = {}) {
  const centers = (Array.isArray(directory?.centers) ? directory.centers : [])
    .filter((item) => item?.id && item.status !== "disabled");
  const departments = (Array.isArray(directory?.departments) ? directory.departments : [])
    .filter((item) => item?.id && item.status !== "disabled");
  const centerById = new Map(centers.map((item) => [String(item.id), item]));
  const departmentById = new Map(departments.map((item) => [String(item.id), item]));
  const departmentsByLabel = new Map();
  for (const department of departments) {
    const label = String(department.label ?? "").trim();
    if (!label) continue;
    departmentsByLabel.set(label, [...(departmentsByLabel.get(label) ?? []), department]);
  }
  const groupedCenters = new Map();

  for (const employee of Array.isArray(employees) ? employees : []) {
    if (!employee?.id) continue;
    const rawDepartmentName = String(employee.department ?? "").trim();
    const stableDepartment = departmentById.get(String(employee.departmentId ?? "").trim());
    const uniqueLegacyDepartment = !stableDepartment && !employee.centerId && !employee.centerName
      && (departmentsByLabel.get(rawDepartmentName)?.length === 1)
      ? departmentsByLabel.get(rawDepartmentName)[0]
      : undefined;
    const directoryDepartment = stableDepartment ?? uniqueLegacyDepartment;
    const centerId = String(employee.centerId ?? directoryDepartment?.centerId ?? "").trim();
    const directoryCenter = centerById.get(centerId);
    const centerName = String(directoryCenter?.label ?? employee.centerName ?? "").trim() || "未归类中心";
    const centerKey = centerId || (centerName === "未归类中心" ? "unassigned-center" : `name:${centerName}`);
    const departmentId = String(employee.departmentId ?? directoryDepartment?.id ?? "").trim();
    const departmentName = String(directoryDepartment?.label ?? rawDepartmentName).trim() || "未归类部门";
    const departmentKey = departmentId || (departmentName === "未归类部门" ? "unassigned-department" : `name:${departmentName}`);
    const center = groupedCenters.get(centerKey) ?? {
      key: centerKey,
      name: centerName,
      canonical: Boolean(directoryCenter),
      sortOrder: Number(directoryCenter?.sortOrder ?? Number.MAX_SAFE_INTEGER),
      departments: new Map(),
    };
    const department = center.departments.get(departmentKey) ?? {
      key: departmentKey,
      name: departmentName,
      canonical: Boolean(directoryDepartment),
      sortOrder: Number(directoryDepartment?.sortOrder ?? Number.MAX_SAFE_INTEGER),
      employees: [],
    };
    department.employees.push(employee);
    center.departments.set(departmentKey, department);
    groupedCenters.set(centerKey, center);
  }

  const compareGroup = (left, right, unassignedKey) =>
    Number(left.key === unassignedKey) - Number(right.key === unassignedKey)
    || Number(right.canonical) - Number(left.canonical)
    || left.sortOrder - right.sortOrder
    || left.name.localeCompare(right.name, "zh-CN");
  return [...groupedCenters.values()]
    .sort((left, right) => compareGroup(left, right, "unassigned-center"))
    .map((center) => ({
      key: center.key,
      name: center.name,
      departments: [...center.departments.values()]
        .sort((left, right) => compareGroup(left, right, "unassigned-department"))
        .map((department) => ({
          key: department.key,
          name: department.name,
          employees: department.employees,
        })),
    }));
}

function safeQualificationHistory(value) {
  return (Array.isArray(value) ? value : []).filter((item) => item && typeof item === "object"
    && item.id && item.reviewId && item.standardId && item.level && item.decidedAt);
}

function mergeQualificationHistory(...values) {
  const merged = new Map();
  for (const value of values) {
    for (const item of safeQualificationHistory(value)) {
      const current = merged.get(String(item.id));
      if (!current || String(item.decidedAt) > String(current.decidedAt)) merged.set(String(item.id), item);
    }
  }
  return [...merged.values()].sort((left, right) => String(right.decidedAt).localeCompare(String(left.decidedAt)));
}

function certifiedLevelFromHistory(history) {
  const passing = history.find((item) => item.conclusion === "pass" && recognizedQualificationLevel(item.level));
  return passing ? recognizedQualificationLevel(passing.level) : "";
}

export function synchronizeQualificationEmployees(existingEmployees, employeeRecords, options = {}) {
  const existing = Array.isArray(existingEmployees) ? existingEmployees : [];
  const byRecordId = new Map(existing.filter((employee) => employee?.employeeRecordId)
    .map((employee) => [String(employee.employeeRecordId), employee]));
  const synced = [];
  const seen = new Set();
  for (const record of Array.isArray(employeeRecords) ? employeeRecords : []) {
    const employeeRecordId = String(record?.id ?? "").trim();
    if (!employeeRecordId || seen.has(employeeRecordId)) continue;
    seen.add(employeeRecordId);
    const previous = byRecordId.get(employeeRecordId);
    const linkedQualificationEmployeeId = String(record?.qualificationEmployeeId ?? "").trim();
    const rawCanonicalJobLevel = String(record?.currentJobGrade ?? "").trim().toUpperCase();
    const canonicalJobLevel = P_LEVELS.has(rawCanonicalJobLevel) ? rawCanonicalJobLevel : "";
    const canonicalHistory = safeQualificationHistory(record?.qualificationHistory);
    const qualificationHistory = mergeQualificationHistory(previous?.qualificationHistory, canonicalHistory);
    const currentLevel = certifiedLevelFromHistory(qualificationHistory);
    synced.push({
      ...(previous ?? qualificationEmployeeFromRecord(record, linkedQualificationEmployeeId || `EMP-SYNC-${employeeRecordId}`, String(record?.updatedAt ?? options.updatedAt ?? ""))),
      employeeRecordId,
      employeeNo: String(record?.employeeNo ?? previous?.employeeNo ?? "").trim(),
      centerId: String(record?.centerId ?? previous?.centerId ?? "").trim(),
      centerName: String(record?.centerName ?? previous?.centerName ?? "").trim() || "未分配中心",
      departmentId: String(record?.departmentId ?? previous?.departmentId ?? "").trim(),
      name: String(record?.name ?? previous?.name ?? "").trim(),
      department: String(record?.departmentName ?? previous?.department ?? "").trim() || "未归类部门",
      position: String(record?.position ?? previous?.position ?? "").trim() || "岗位待补充",
      currentJobLevel: canonicalJobLevel,
      currentLevel,
      qualificationProfileStatus: currentLevel ? "verified" : "pending",
      qualificationHistory,
      updatedAt: String(previous?.updatedAt ?? record?.updatedAt ?? options.updatedAt ?? ""),
    });
  }
  if (options.includeUnbound !== false) synced.push(...existing.filter((employee) => !employee?.employeeRecordId));
  return synced;
}

export function resolveBoundQualificationEmployee(existingEmployees, employeeRecords, qualificationEmployeeId) {
  const requestedId = String(qualificationEmployeeId ?? "").trim();
  if (!requestedId) return undefined;
  return synchronizeQualificationEmployees(existingEmployees, employeeRecords, { includeUnbound: false })
    .find((employee) => employee.id === requestedId && employee.employeeRecordId);
}
