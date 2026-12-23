import { groupRoleStandardRequirements, groupStandardSkills, orderSkillLevels,
  type RoleStandard, type SkillLevelDetails, type StandardSkillItem } from "../qualificationRoleStandard";
import type { SuccessionGroup, SuccessionPerson } from "./successionRoster";

export const skillReviewStates = { verified: "达到要求", gap: "需提升" } as const;
export type SkillReviewState = keyof typeof skillReviewStates;
export const skillLevels = ["L1", "L2", "L3", "L4", "L5"] as const;
export type SkillLevel = typeof skillLevels[number];
export const isSkillLevel = (value: unknown): value is SkillLevel => skillLevels.includes(value as SkillLevel);
export type SkillRequirement = { id: string; name: string; requiredLevel: string };
export type SkillReview = { employeeId: string; skillId: string; evidence: string } &
  ({ state: SkillReviewState; level?: never } | { level: SkillLevel; state?: never });
export type SkillTargetPatch = { skillId: string; level: SkillLevel | null };
export type SkillAssessmentPatch = SkillTargetPatch & { employeeId: string };
export type RoleStandardSkill = StandardSkillItem & { targetLevel: SkillLevel | null; hasManualTarget?: boolean };
export type SkillStandardReference = Pick<RoleStandard, "id" | "version"> | null;
export type SkillRosterPerson = SuccessionPerson & { qualificationLevel: string };
export type RoleSkillsRoster = Record<SuccessionGroup, SkillRosterPerson[]>;
type StandardSkillAxis = StandardSkillItem & { groupCode?: string };
type SkillTargetSet = {
  standardReference: SkillStandardReference;
  levels: SkillTargetPatch[];
};

export type RoleSkillsRecord = {
  requirements: SkillRequirement[];
  reviews: SkillReview[];
  updatedAt: string;
  basis?: Pick<RoleStandard,"id"|"version">;
  targets?: SkillTargetSet[];
};

export type RoleSkillsView = Omit<RoleSkillsRecord, "targets"> & {
  roleId: string;
  version: number;
  editable: boolean;
  standard: RoleStandard | null;
  standards: RoleStandard[];
  standardSkills?: RoleStandardSkill[];
  standardNotice?: string;
  roster: RoleSkillsRoster | null;
};

export function sameSkillStandard(left: SkillStandardReference, right: SkillStandardReference) {
  return left?.id === right?.id && left?.version === right?.version;
}

export function publishedSkillLevels(standard: RoleStandard | null | undefined) {
  if (!standard) return [];
  const levels = standard.levels ?? standard.detailLevels ?? groupRoleStandardRequirements(standard);
  const codes = new Set(levels.map(({ level }) => level.trim().toUpperCase()));
  return skillLevels.filter(level => codes.has(level));
}

export function nextSkillTarget(levels: SkillLevel[], qualificationLevel?: string) {
  const certified = qualificationLevel?.trim().toUpperCase();
  if (!isSkillLevel(certified)) return null;
  const rank = skillLevels.indexOf(certified);
  return levels.find(level => skillLevels.indexOf(level) > rank) ?? levels.at(-1) ?? null;
}

export function legacyRoleSkill({ id, name, requiredLevel }: SkillRequirement): RoleStandardSkill {
  return { id, name, targetLevel: isSkillLevel(requiredLevel) ? requiredLevel : null,
    levelDetails: requiredLevel ? [{ level: "", summary: "", items: [{ description: requiredLevel }] }] : [] };
}

function orderAxis(skill: StandardSkillItem): StandardSkillItem {
  return { ...skill, levelDetails: orderSkillLevels(skill.levelDetails) };
}

export function standardSkillAxes(standard: RoleStandard, hasLegacySkills: boolean): StandardSkillAxis[] {
  const groups = groupStandardSkills(standard);
  const capabilities = groups.filter(group => group.capability);
  const namedLegacy = groups.filter(group => group.legacy && !["历史标准条款", "等级定位"].includes(group.name));
  if (!capabilities.length && hasLegacySkills) return [];
  const named = capabilities.length ? capabilities : namedLegacy;
  if (!named.length) return groups.filter(group => group.name === "历史标准条款").flatMap(group => group.skills.map(orderAxis));
  const axes: StandardSkillAxis[] = named.map(group => {
    const byLevel = new Map<string, SkillLevelDetails>();
    for (const skill of group.skills) {
      for (const detail of skill.levelDetails) {
        const present = byLevel.get(detail.level);
        if (present) present.items.push(...detail.items);
        else byLevel.set(detail.level, { ...detail, items: [...detail.items] });
      }
    }
    return { ...orderAxis({ id: group.id, name: group.name, levelDetails: [...byLevel.values()] }), groupCode: group.code };
  });
  if (axes.length < 3) {
    const names = new Set(axes.map(skill => skill.name));
    for (const skill of named.flatMap(group => group.skills)) {
      if (names.has(skill.name)) continue;
      axes.push(orderAxis(skill));
      names.add(skill.name);
      if (axes.length === 3) break;
    }
  }
  return axes;
}

export function readRoleSkills(raw: string | null | undefined): RoleSkillsRecord {
  if (raw) {
    try {
      const snapshot = JSON.parse(raw) as RoleSkillsRecord | null;
      if (snapshot && Array.isArray(snapshot.requirements) && Array.isArray(snapshot.reviews) &&
          typeof snapshot.updatedAt === "string") return snapshot;
    } catch { /* old key role snapshots predate the skill workspace */ }
  }
  return {requirements: [], reviews: [], updatedAt: ""};
}
