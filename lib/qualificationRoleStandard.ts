import type { Requirement } from "../app/qualification/types";

export const QUALIFICATION_SHARED_WORKSPACE_KEY = '__qualification_shared__';
export type GoalStandardRef = {id:string;version:string;orgPositionId:string;requirement:string};
export type StandardClause = Pick<Requirement, "category" | "groupCode" | "dimension" | "name" | "code" | "description">;
export type StandardDetailLevel = { level: string; summary: string; requirements: StandardClause[] };
export type SkillLevelDetails = {
  level: string;
  summary: string;
  items: Array<Pick<StandardClause, "name" | "code" | "description">>;
};
export type RoleStandard = {
  id: string; version: string; orgPositionId: string; centerId: string; departmentId: string;
  title: string; requirements: string[];
  centerName?: string; departmentName?: string; jobFamily?: string;
  levels?: Array<{ level: string; summary: string; requirementCount: number }>;
  detailLevels?: StandardDetailLevel[];
};

type RoleStandardGroup = { level: string; summary: string; items: string[] };

const gradedRequirement = /^([A-Za-z]+\d+)\s*[·・:：]\s*(.+)$/u;
const explicitPositioning = /^(?:(?:(?:角色|岗位|价值|任职|等级)?定位|角色摘要)\s*[：:]|[A-Za-z]+\d+\s*级(?:[，,、·：:]|$))|(?:角色|岗位|价值)定位(?:为|[：:])/u;
const positioningHeadline = /^(?:常规|复杂|专业|战略)[^，。；：！？,.;:!?]{1,24}(?:导入(?:[/／]量产)?|研发|管理|建设|负责人|专家)$/u;
const experienceOrLedger = /^(?:(?:具备|具有|累计|至少)?(?:相关|本岗位|同类)?工作(?:经验|年限)|(?:具备|具有|至少)?(?:\d+|[一二三四五六七八九十]+)年(?:及?以上)?(?:相关|同类|的)?(?:工作|项目)?经验|(?:提交|提供)(?:完整|可核验|本人)?(?:的)?项目台账|(?:量产)?(?:自主|独立)?项目(?:等效)?[\sA-Z类]*[≥>＝=]|(?:案例经验|项目台账)(?:要求|门槛)[：:])/u;
const capabilityAction = /^(?:能(?:够)?|可|独立|自主)?(?:主导|复核|核验|组织|建立|制定|完成|识别|处理|协调|执行|解决|推动|验证|交付)/u;
const skillNameSeparators = /(?:(?:以及|并且|或者|[/／、和与及并或])\s*)+/gu;
const skillNameWords = new Intl.Segmenter("zh", { granularity: "word" });

export function groupRoleStandardRequirements(standard: RoleStandard): RoleStandardGroup[] {
  const groups = new Map<string, RoleStandardGroup>();
  const summaries = new Map(standard.levels?.map(({ level, summary }) => [level.trim().toUpperCase(), summary.trim()]));
  for (const requirement of standard.requirements) {
    const text = requirement.trim();
    const match = gradedRequirement.exec(text);
    const level = match?.[1] ?? "";
    const key = level.toUpperCase();
    const group = groups.get(key) ?? { level, summary: summaries.get(key) ?? "", items: [] };
    group.items.push(match?.[2].trim() ?? text);
    groups.set(key, group);
  }

  return [...groups.values()].map(group => {
    const [first, ...rest] = group.items;
    if (!group.level) return group;
    if (group.summary) return first === group.summary ? { ...group, items: rest } : group;
    if (explicitPositioning.test(first) || positioningHeadline.test(first)) {
      return { ...group, summary: first, items: rest };
    }
    return group;
  });
}

export function normalizeRoleSkillName(name: string) {
  return name.trim().normalize("NFKC").replace(/\s+/gu, " ").toLowerCase();
}

function shortenSkillName(phrase: string) {
  const characters = Array.from(phrase);
  if (characters.length <= 16) return phrase;

  const prefix = characters.slice(0, 16).join("");
  let atSeparator = "";
  for (const { index } of phrase.matchAll(skillNameSeparators)) {
    if (index >= prefix.length) break;
    const name = phrase.slice(0, index).trimEnd();
    if (Array.from(name).length >= 4) atSeparator = name;
  }
  if (atSeparator) return atSeparator;

  let end = 0;
  for (const { index, segment, isWordLike } of skillNameWords.segment(phrase)) {
    const next = index + segment.length;
    if (next > prefix.length) break;
    if (isWordLike && segment.replace(skillNameSeparators, "")) end = next;
  }
  const wholeWords = phrase.slice(0, end);
  if (Array.from(wholeWords).length >= 4) return wholeWords;
  return phrase.length <= 120 ? phrase : prefix.trimEnd();
}

function requirementName(description: string) {
  const action = description.replace(/^(?:在[^，。；]{1,16}指导下\s*|能够|能|须|独立|自主|熟练(?=掌握|使用|操作))+/u, "");
  const phrase = action.split(/[，,。；;！!？?\n]|[，,]?\s*从(?=需求|市场)/u, 1)[0].trim();
  return shortenSkillName(phrase || description);
}

export function extractLevelSkillDrafts(standard: RoleStandard, level: string): Array<{ name: string; requiredLevel: string }> {
  const group = groupRoleStandardRequirements(standard).find(group => group.level === level);
  if (!group?.level) return [];

  const drafts = new Map<string, { name: string; requiredLevel: string }>();
  for (const item of group.items) {
    if (explicitPositioning.test(item)) continue;
    let capability = item;
    if (experienceOrLedger.test(item)) {
      const followUp = item.split(/[；;]/u).slice(1).map(text => text.trim()).find(text => capabilityAction.test(text));
      if (!followUp) continue;
      capability = followUp;
    }
    const name = requirementName(capability);
    const key = normalizeRoleSkillName(name);
    if (!key || drafts.has(key)) continue;
    const requiredLevel = item.length <= 160 ? item : item.slice(0, 159).replace(/[\uD800-\uDBFF]$/u, "").trimEnd() + "…";
    drafts.set(key, { name, requiredLevel });
    if (drafts.size === 12) break;
  }

  // Leave short levels available for manual setup without inventing extra skills.
  return drafts.size >= 3 ? [...drafts.values()] : [];
}

export type StandardSkillItem = { id: string; name: string; levelDetails: SkillLevelDetails[] };
type StandardSkillGroup = {
  id: string;
  name: string;
  capability: boolean;
  legacy: boolean;
  code?: string;
  skills: StandardSkillItem[];
};

const standardLevelOrder = new Intl.Collator("zh", { numeric: true });

export function orderSkillLevels(levels: SkillLevelDetails[]) {
  return [...levels].sort((a, b) => standardLevelOrder.compare(a.level, b.level));
}

export function groupStandardSkills(standard: RoleStandard): StandardSkillGroup[] {
  const detailLevels = standard.detailLevels?.length ? standard.detailLevels : groupRoleStandardRequirements(standard)
    .map(({ level, summary, items }) => ({ level, summary, requirements: items.map(description => ({ dimension: "", description })) }));
  const groups = new Map<string, StandardSkillGroup>();
  const skills = new Map<string, StandardSkillItem>();
  for (const { level, summary, requirements } of detailLevels) {
    const clauses: StandardClause[] = requirements.length ? requirements
      : summary ? [{ dimension: "等级定位", name: "等级定位", description: summary }] : [];
    for (const clause of clauses) {
      const { category, groupCode, dimension, code, description } = clause;
      const capability = category === "key-capability" && Boolean(dimension);
      const groupName = capability ? dimension : category === "key-difference" ? "关键差异"
        : category === "key-contribution" ? "关键贡献" : dimension || "历史标准条款";
      const groupKey = JSON.stringify([category, normalizeRoleSkillName(groupName)]);
      let group = groups.get(groupKey);
      if (!group) {
        group = { id: groupKey, name: groupName, capability, legacy: !category, code: groupCode, skills: [] };
        groups.set(groupKey, group);
      }
      const name = clause.name || (!capability && dimension ? dimension : requirementName(description));
      const skillKey = JSON.stringify([groupKey, normalizeRoleSkillName(name)]);
      let skill = skills.get(skillKey);
      if (!skill) {
        skill = { id: skillKey, name, levelDetails: [] };
        skills.set(skillKey, skill);
        group.skills.push(skill);
      }
      let detail = skill.levelDetails.find(item => item.level === level);
      if (!detail) {
        detail = { level, summary, items: [] };
        skill.levelDetails.push(detail);
      }
      detail.items.push({ ...(clause.name && { name: clause.name }), ...(code && { code }), description });
    }
  }
  return [...groups.values()];
}

function readDetailLevels(value: unknown): StandardDetailLevel[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((level): level is StandardDetailLevel => level && typeof level.level === "string" &&
    typeof level.summary === "string" && Array.isArray(level.requirements) && level.requirements.every((item: StandardClause) =>
      item && typeof item.dimension === "string" && typeof item.description === "string" &&
      [item.name, item.code, item.groupCode].every(field => field === undefined || typeof field === "string")));
}

export function readRoleStandard(value: unknown): RoleStandard | null {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const s = value as Record<string,unknown>;
  const keys = ['id','version','orgPositionId','centerId','departmentId','title'] as const;
  if (!keys.every(key => typeof s[key] === 'string' && s[key]) ||
      !Array.isArray(s.requirements) || !s.requirements.length || !s.requirements.every(line => typeof line === 'string' && line.trim())) return null;
  const { centerName, departmentName, jobFamily } = s;
  const levels = Array.isArray(s.levels) ? s.levels.filter((level): level is NonNullable<RoleStandard['levels']>[number] =>
    level && typeof level.level === 'string' && typeof level.summary === 'string' && Number.isSafeInteger(level.requirementCount)) : undefined;
  const detailLevels = readDetailLevels(s.detailLevels);
  return {id:String(s.id),version:String(s.version),orgPositionId:String(s.orgPositionId),centerId:String(s.centerId),
    departmentId:String(s.departmentId),title:String(s.title),requirements:[...s.requirements],
    ...(typeof centerName === 'string' && { centerName }), ...(typeof departmentName === 'string' && { departmentName }),
    ...(typeof jobFamily === 'string' && { jobFamily }), ...(levels && { levels }), ...(detailLevels && { detailLevels })};
}

export function roleStandardLabel(standard: RoleStandard) {
  return `${standard.title} · ${standard.version}（已发布任职资格标准）`;
}
