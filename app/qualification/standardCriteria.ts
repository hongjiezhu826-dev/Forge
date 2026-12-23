import type {
  QualificationCriterionCategory,
  QualificationLevel,
  Requirement,
} from "./types";

export const QUALIFICATION_CRITERION_CATEGORIES = [
  "key-difference",
  "key-capability",
  "key-contribution",
] as const satisfies readonly QualificationCriterionCategory[];

export const KEY_DIFFERENCE_DIMENSIONS = ["价值定位差异", "关键产出差异"] as const;
export const CONTRIBUTION_DIMENSIONS = ["案例经验要求", "组织回馈要求"] as const;

export type QualificationCapabilityGroup = {
  draftGroupId?: string;
  groupCode: string;
  dimension: string;
  elements: Requirement[];
};

export type GroupedQualificationCriteria = {
  differences: Requirement[];
  capabilities: QualificationCapabilityGroup[];
  contributions: {
    caseExperience: Requirement[];
    organizationFeedback: Requirement[];
  };
  legacy: Requirement[];
};

function normalized(value: string | undefined) {
  return String(value ?? "").trim();
}

export function isQualificationCriterionCategory(value: unknown): value is QualificationCriterionCategory {
  return typeof value === "string" && QUALIFICATION_CRITERION_CATEGORIES.includes(value as QualificationCriterionCategory);
}

export function groupQualificationCriteria(level: Pick<QualificationLevel, "requirements">): GroupedQualificationCriteria {
  const differences: Requirement[] = [];
  const capabilityGroups = new Map<string, QualificationCapabilityGroup>();
  const caseExperience: Requirement[] = [];
  const organizationFeedback: Requirement[] = [];
  const legacy: Requirement[] = [];

  for (const requirement of level.requirements) {
    if (requirement.category === "key-difference") {
      differences.push(requirement);
      continue;
    }
    if (requirement.category === "key-capability") {
      const groupCode = normalized(requirement.groupCode);
      const dimension = normalized(requirement.dimension);
      const draftGroupId = normalized(requirement.draftGroupId);
      const key = draftGroupId ? `draft:${draftGroupId}` : `${groupCode}\u0000${dimension}`;
      const group = capabilityGroups.get(key) ?? {
        ...(draftGroupId ? { draftGroupId } : {}),
        groupCode,
        dimension,
        elements: [],
      };
      group.elements.push(requirement);
      capabilityGroups.set(key, group);
      continue;
    }
    if (requirement.category === "key-contribution") {
      if (requirement.dimension === "案例经验要求" || requirement.groupCode === "KC-CASE") caseExperience.push(requirement);
      else if (requirement.dimension === "组织回馈要求" || requirement.groupCode === "KC-ORG") organizationFeedback.push(requirement);
      else legacy.push(requirement);
      continue;
    }
    legacy.push(requirement);
  }

  return {
    differences,
    capabilities: [...capabilityGroups.values()],
    contributions: { caseExperience, organizationFeedback },
    legacy,
  };
}

export function validateQualificationCriteria(level: Pick<QualificationLevel, "level" | "requirements">) {
  const errors: string[] = [];
  const prefix = normalized(level.level) || "未命名等级";
  const grouped = groupQualificationCriteria(level);
  const seenCodes = new Set<string>();

  for (const requirement of level.requirements) {
    if (!isQualificationCriterionCategory(requirement.category)) {
      errors.push(`${prefix}：存在不属于关键差异、关键能力或关键贡献的旧条目。`);
      continue;
    }
    const code = normalized(requirement.code);
    if (!code) errors.push(`${prefix}：${normalized(requirement.dimension) || "未命名条目"}缺少条目编码。`);
    else if (seenCodes.has(code)) errors.push(`${prefix}：条目编码 ${code} 重复。`);
    else seenCodes.add(code);
    if (!normalized(requirement.description)) errors.push(`${prefix}：${code || normalized(requirement.dimension) || "未命名条目"}缺少要求内容。`);
    if (requirement.category !== "key-difference" && !normalized(requirement.groupCode)) {
      errors.push(`${prefix}：${code || normalized(requirement.dimension) || "未命名条目"}缺少一级分组编码。`);
    }
  }

  for (const dimension of KEY_DIFFERENCE_DIMENSIONS) {
    const matching = grouped.differences.filter((item) => item.dimension === dimension);
    if (matching.length !== 1) errors.push(`${prefix}：关键差异必须且只能包含一条“${dimension}”。`);
  }
  if (grouped.differences.length !== KEY_DIFFERENCE_DIMENSIONS.length) {
    errors.push(`${prefix}：关键差异只能包含价值定位差异和关键产出差异。`);
  }
  if (!grouped.capabilities.some((group) => group.elements.length > 0)) {
    errors.push(`${prefix}：至少需要一个关键能力要素。`);
  }

  return { valid: errors.length === 0, errors };
}

function draftRequirement(
  level: string,
  suffix: string,
  value: Omit<Requirement, "id">,
): Requirement {
  return { id: `DRAFT-${level}-${suffix}`, ...value };
}

/**
 * Produces the editable three-part shape while keeping legacy drafts readable.
 * Historical snapshots are never rewritten; this adapter is used only when a
 * user explicitly opens a draft or creates its successor.
 */
export function createQualificationCriteriaDraft(level: string, requirements: Requirement[] = []) {
  const grouped = groupQualificationCriteria({ requirements });
  const legacy = [...grouped.legacy];
  const takeLegacy = (patterns: RegExp[]) => {
    const index = legacy.findIndex((item) => patterns.some((pattern) => pattern.test(item.dimension)));
    return index >= 0 ? legacy.splice(index, 1)[0] : undefined;
  };
  const valueDifference = grouped.differences.find((item) => item.dimension === "价值定位差异")
    ?? takeLegacy([/价值定位差异/u, /角色定位差异/u]);
  const outputDifference = grouped.differences.find((item) => item.dimension === "关键产出差异")
    ?? takeLegacy([/关键产出差异/u, /关键贡献差异/u]);
  const caseRequirements = [...grouped.contributions.caseExperience];
  const organizationRequirements = [...grouped.contributions.organizationFeedback];
  for (let index = legacy.length - 1; index >= 0; index -= 1) {
    const item = legacy[index];
    if (/案例|经验/u.test(item.dimension)) {
      legacy.splice(index, 1);
      caseRequirements.unshift({ ...item, category: "key-contribution", groupCode: "KC-CASE", dimension: "案例经验要求", code: item.code || `${level}-KC-CASE-${String(caseRequirements.length + 1).padStart(2, "0")}` });
    } else if (/组织回馈|行业标准|专利|授课|导师|评委/u.test(item.dimension)) {
      legacy.splice(index, 1);
      organizationRequirements.unshift({ ...item, category: "key-contribution", groupCode: "KC-ORG", dimension: "组织回馈要求", code: item.code || `${level}-KC-ORG-${String(organizationRequirements.length + 1).padStart(2, "0")}` });
    }
  }
  const capabilities = grouped.capabilities.flatMap((group) => group.elements);
  legacy.forEach((item, index) => capabilities.push({
    ...item,
    category: "key-capability",
    groupCode: item.groupCode || `CAP-${String(index + 1).padStart(2, "0")}`,
    code: item.code || `CAP-${String(index + 1).padStart(2, "0")}-A`,
  }));

  return [
    valueDifference
      ? { ...valueDifference, category: "key-difference" as const, groupCode: "KD", dimension: "价值定位差异", code: valueDifference.code || `${level}-KD-VP` }
      : draftRequirement(level, "KD-VP", { category: "key-difference", groupCode: "KD", dimension: "价值定位差异", code: `${level}-KD-VP`, description: "" }),
    outputDifference
      ? { ...outputDifference, category: "key-difference" as const, groupCode: "KD", dimension: "关键产出差异", code: outputDifference.code || `${level}-KD-OUT` }
      : draftRequirement(level, "KD-OUT", { category: "key-difference", groupCode: "KD", dimension: "关键产出差异", code: `${level}-KD-OUT`, description: "" }),
    ...(capabilities.length ? capabilities : [draftRequirement(level, "CAP-1-1", { category: "key-capability", groupCode: "", dimension: "", code: "", description: "" })]),
    ...caseRequirements,
    ...organizationRequirements,
  ];
}

export function qualificationCriteriaForSubmission(requirements: Requirement[]) {
  return requirements
    .filter((item) => normalized(item.description))
    .map((item) => {
      const submitted = { ...item };
      delete submitted.draftGroupId;
      delete submitted.evidence;
      return submitted;
    });
}
