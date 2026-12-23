import type { QualificationLevel, QualificationStandard, Requirement } from "../../../app/qualification/types";
import { isQualificationLevelCode, qualificationLevelFrom, type QualificationLevelCode } from "../../../app/qualification/parameters";
import { completeQualificationCapabilityCodes } from "../../../app/qualification/standardCodes";
import { mergeExtractedQualificationLevels, qualificationDimensionsMatch, qualificationLevelExtractionFromSources } from "../../../app/qualification/standardExtraction";
import { evidenceLines, materialList, record, selectedRecord, sourceFragments, sourceLevelFragments, stableId, text } from "./shared";

const STANDARD_CATEGORIES = new Set(["key-difference", "key-capability", "key-contribution"]);

function requirement(
  idSeed: string,
  dimension: string,
  description: string,
  metadata: Pick<Requirement, "category" | "groupCode" | "code" | "name"> = {},
): Requirement {
  return { id: stableId("REQ", idSeed, dimension, description), ...metadata, dimension, description };
}

function continuousQualificationLevels(levels: QualificationLevelCode[]) {
  if (levels.length < 2) return levels;
  const ranks = levels.map((level) => Number(level.slice(1)));
  const minimum = Math.min(...ranks);
  const maximum = Math.max(...ranks);
  return Array.from(
    { length: maximum - minimum + 1 },
    (_, index) => `L${minimum + index}` as QualificationLevelCode,
  );
}

export function fallbackStandard(input: Record<string, unknown>): QualificationStandard {
  const existing = selectedRecord(input, ["standard"], "standards", "standardId");
  const merged = { ...input, ...existing };
  const sources = sourceFragments(input);
  const materialText = sources.join("\n").slice(0, 120_000);
  const lines = evidenceLines(materialText.replace(/\s+(?=[\p{L}\d][^：:\s]{1,20}[：:])/gu, "\n"));
  const position = text(merged.position ?? merged.jobTitle, "待确认岗位", 120);
  const jobFamily = text(merged.jobFamily, /HRBP|人力|招聘|薪酬|组织/i.test(position) ? "人力资源中心" : "待确认所属中心/部门", 120);
  const existingLevels = Array.isArray(merged.levels) ? merged.levels : [];
  const levelFromText = materialText.match(/\b(L[1-5])\b/i)?.[1]?.toUpperCase();
  const targetLevel = qualificationLevelFrom(levelFromText ?? record(existingLevels[0]).level, "L2");
  const sourceLevelExtraction = qualificationLevelExtractionFromSources(sourceLevelFragments(input));
  const sourceLevels = sourceLevelExtraction.levels;
  const requiredLevels = continuousQualificationLevels(sourceLevels);
  const inferredLevels = new Set<QualificationLevelCode>([
    ...sourceLevelExtraction.inferredLevels,
    ...requiredLevels.filter((level) => !sourceLevels.includes(level)),
  ]);
  const parsedRequirements = lines.flatMap((line, index) => {
    const match = line.match(/^([^：:]{2,24})[：:]\s*(.{6,})$/);
    if (!match || /任职资格标准/.test(match[1])) return [];
    return [requirement(`${position}-${targetLevel}-material-${index}`, match[1].trim(), match[2].trim())];
  }).slice(0, 12);
  const fullRequirements = (level: string) => {
    const informationMissing = inferredLevels.has(level as typeof sourceLevels[number]);
    const description = (dimension: string, fallback: string) => informationMissing
      ? `信息不足：来源未提供 ${level} 的独立等级标题；请补充“${dimension}”要求后由人工确认。`
      : parsedRequirements.find((item) => qualificationDimensionsMatch(item.dimension, dimension))?.description ?? fallback;
    const capabilitySource = parsedRequirements.filter((item) => !/定位|产出|贡献|案例|回馈/u.test(item.dimension)).slice(0, 8);
    const capabilities = (capabilitySource.length ? capabilitySource : [{
      dimension: "专业任务质量",
      description: `${position} ${level} 能稳定完成本等级的关键专业任务并形成可核验结果。`,
    }]).map((item, index) => {
      return requirement(
        `${position}-${level}-CAP-${index}`,
        item.dimension,
        informationMissing ? `信息不足：请补充 ${level} 在“${item.dimension}”方面的独立能力要求。` : item.description,
        { category: "key-capability" },
      );
    });
    return [
      requirement(`${position}-${level}-KD-VP`, "价值定位差异", description("价值定位差异", `${position} ${level} 相对上一等级新增承担专业判断与责任边界。`), { category: "key-difference", groupCode: "KD", code: `${level}-KD-VP` }),
      requirement(`${position}-${level}-KD-OUT`, "关键产出差异", description("关键产出差异", `${position} ${level} 应形成与本等级匹配的可验证关键产出。`), { category: "key-difference", groupCode: "KD", code: `${level}-KD-OUT` }),
      ...capabilities,
      requirement(`${position}-${level}-KC-CASE`, "案例经验要求", description("案例经验要求", `${position} ${level} 应完成并复盘至少一个与本等级复杂度相符的案例。`), { category: "key-contribution", groupCode: "KC-CASE", code: `${level}-KC-CASE-01` }),
      requirement(`${position}-${level}-KC-ORG`, "组织回馈要求", description("组织回馈要求", `${position} ${level} 应形成可复用的知识资产、方法或人才培养贡献。`), { category: "key-contribution", groupCode: "KC-ORG", code: `${level}-KC-ORG-01` }),
    ];
  };
  const levels: QualificationLevel[] = [
    {
      level: "L1",
      summary: `能独立完成${position}的常规任务，并对交付质量负责。`,
      requirements: [
        requirement(`${position}-L1`, "专业基础", `掌握${position}岗位所需的核心知识、流程与工具`),
        requirement(`${position}-L1`, "独立交付", "能在明确目标下独立完成常规任务并按期闭环"),
        requirement(`${position}-L1`, "协作沟通", "能识别协作对象并清晰同步进展、风险与结论"),
      ],
    },
    {
      level: "L2",
      summary: `能解决${position}领域的复杂问题，形成跨场景可复用的方法。`,
      requirements: [
        requirement(`${position}-L2`, "问题诊断", "基于事实和数据识别关键问题、原因与优先级"),
        requirement(`${position}-L2`, "复杂交付", "主导跨角色或跨模块任务，并处理关键风险和分歧"),
        requirement(`${position}-L2`, "机制建设", "将成功实践沉淀为可复用的标准、工具或运行机制"),
        requirement(`${position}-L2`, "结果影响", "用可验证结果说明专业工作对业务或组织的影响"),
      ],
    },
    {
      level: "L3",
      summary: `能牵引${position}领域的系统性建设，并影响组织级关键决策。`,
      requirements: [
        requirement(`${position}-L3`, "战略连接", "将业务战略转化为本专业领域的目标、重点与资源安排"),
        requirement(`${position}-L3`, "组织影响", "推动跨部门复杂议题达成共识并持续取得结果"),
        requirement(`${position}-L3`, "专业引领", "形成被多个团队采用的方法体系并培养专业骨干"),
      ],
    },
  ].filter((item) => requiredLevels.includes(item.level as typeof requiredLevels[number]));
  for (const level of levels) level.requirements = fullRequirements(level.level);
  for (const level of levels) {
    if (inferredLevels.has(level.level as typeof sourceLevels[number])) {
      level.summary = `信息不足：${level.level} 为系统按连续等级生成的待人工确认草稿。`;
    }
  }
  for (const level of requiredLevels) {
    if (!levels.some((item) => item.level === level)) {
      levels.push({
        level,
        summary: `${position} ${level} 任职资格要求；请依据来源文件与组织规则人工确认。`,
        requirements: fullRequirements(level),
      });
    }
  }
  levels.sort((left, right) => Number(left.level.slice(1)) - Number(right.level.slice(1)));
  if (parsedRequirements.length >= 2) {
    const existingLevel = existingLevels.map(record).find((item) => text(item.level, "", 40) === targetLevel);
    const summary = text(existingLevel?.summary, `从附件识别的 ${position} ${targetLevel} 任职要求，发布前请人工确认。`, 2_000);
    const extractedLevel = levels.find((item) => item.level === targetLevel);
    if (extractedLevel) extractedLevel.summary = summary;
  }
  const attachments = materialList(input.attachments ?? input.materials);
  const updatedAt = new Date().toISOString();
  return completeQualificationCapabilityCodes({
    id: text(merged.id, stableId("STD", jobFamily, position), 100),
    jobFamily,
    position,
    version: text(merged.version, "V1.0", 40),
    status: "draft",
    levels,
    attachments,
    updatedAt,
  }, input.codeReferences);
}

function normalizedRequirements(value: unknown, seed: string) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).flatMap((raw, index) => {
    const item = record(raw);
    const category = text(item.category, "", 40);
    if (!STANDARD_CATEGORIES.has(category)) return [];
    const dimension = text(item.dimension, `要求${index + 1}`, 120);
    const description = text(item.description ?? item.requirement, "待补充任职要求", 2_000);
    return [{
      id: text(item.id, stableId("REQ", seed, dimension, description), 100),
      category: category as Requirement["category"],
      groupCode: text(item.groupCode, category === "key-difference" ? "KD" : "", 120),
      dimension,
      code: text(item.code, "", 160),
      name: text(item.name, "", 160),
      description,
    } satisfies Requirement];
  });
}

export function normalizeStandardRecord(value: Record<string, unknown>, fallback: QualificationStandard) {
  const levels = Array.isArray(value.levels)
    ? value.levels.slice(0, 10).map((raw, index): QualificationLevel | null => {
        const item = record(raw);
        const level = text(item.level, fallback.levels[index]?.level ?? "", 40).toUpperCase();
        if (!isQualificationLevelCode(level)) return null;
        const baseline = fallback.levels.find((entry) => entry.level === level) ?? fallback.levels[index];
        const generatedRequirements = normalizedRequirements(item.requirements, `${fallback.position}-${level}`);
        const requirements = generatedRequirements.length ? generatedRequirements : baseline?.requirements ?? [];
        return {
          ...baseline,
          level,
          summary: text(item.summary, baseline?.summary ?? "待补充任职资格说明", 2_000),
          requirements,
        };
      }).filter((level): level is QualificationLevel => level !== null && level.requirements.length > 0)
    : [];
  return {
    ...fallback,
    jobFamily: text(value.jobFamily, fallback.jobFamily, 120),
    position: text(value.position, fallback.position, 120),
    version: text(value.version, fallback.version, 40),
    levels: fallback.levels.length ? mergeExtractedQualificationLevels(fallback.levels, levels) : levels,
  } satisfies QualificationStandard;
}

export function standardFromInput(input: Record<string, unknown>) {
  const existing = selectedRecord(input, ["standard"], "standards", "standardId");
  const fallback = fallbackStandard({ ...input, ...existing });
  return Object.keys(existing).length
    ? normalizeStandardRecord(existing, { ...fallback, levels: [] })
    : fallback;
}
