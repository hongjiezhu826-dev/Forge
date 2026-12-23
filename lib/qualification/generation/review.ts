import type { QualificationReview, ReviewItem } from "../../../app/qualification/types";
import { qualificationLevelFrom } from "../../../app/qualification/parameters";
import { qualificationCriterionKind, qualificationRatingFromScore, qualificationScoreFromLegacyRating, scoreQualificationReview, type QualificationCriterionKind } from "../../../app/qualification/reviewScoring";
import { evidenceLines, record, selectedRecord, stableId, stringList, text } from "./shared";
import { employeeFromInput } from "./profile";
import { fallbackStandard, standardFromInput } from "./standards";

export const ASSESSMENT_STATUSES = new Set<ReviewItem["systemStatus"]>(["met", "partial", "gap", "insufficient"]);

function criterionMaxScore(kind: QualificationCriterionKind) {
  if (kind === "key-capability") return 3;
  if (kind === "case-contribution") return 2;
  if (kind === "organization-feedback") return 0.5;
  return 0;
}

function scoreAllowed(kind: QualificationCriterionKind, value: number | null) {
  if (kind === "key-difference") return value === null;
  if (kind === "key-capability") return value === 0 || value === 1 || value === 2 || value === 3;
  if (kind === "case-contribution") return value === 0 || value === 1 || value === 2;
  return value === 0 || value === 0.5;
}

function levelRank(value: string) {
  const parsed = Number(value.match(/\d+/)?.[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

function relatedEvidence(dimension: string, description: string, lines: string[]) {
  const rules: Array<[RegExp, RegExp]> = [
    [/业务|经营|战略|客户/, /业务|经营|战略|客户|收入|利润|目标|指标/],
    [/组织|人才|岗位/, /组织|人才|岗位|盘点|继任|能力|人员/],
    [/机制|标准|工具|方法|流程/, /机制|标准|工具|方法|流程|制度|模板|手册/],
    [/协同|影响|决策|沟通/, /协同|决策|负责人|管理层|共识|沟通|推动/],
    [/数据|分析|诊断/, /数据|分析|诊断|指标|基线|对比|漏斗/],
    [/交付|项目|复杂/, /项目|交付|主导|完成|里程碑|风险|复盘/],
  ];
  const matchedRule = rules.find(([dimensionRule]) => dimensionRule.test(`${dimension}${description}`));
  const exactTokens = [dimension, ...description.split(/[，。、；：\s]/).filter((item) => item.length >= 4)].slice(0, 5);
  return lines.filter((line) => exactTokens.some((token) => line.includes(token)) || (matchedRule ? matchedRule[1].test(line) : false)).slice(0, 3);
}

export function fallbackReview(input: Record<string, unknown>): QualificationReview {
  const employee = employeeFromInput(input);
  const standard = standardFromInput(input);
  const targetLevel = qualificationLevelFrom(input.targetLevel ?? employee.targetLevel, "L2");
  const selectedLevel = standard.levels.find((level) => level.level === targetLevel)
    ?? standard.levels.find((level) => levelRank(level.level) >= levelRank(targetLevel))
    ?? standard.levels.at(-1)
    ?? fallbackStandard({ position: standard.position }).levels[1];
  const corpusLines = evidenceLines([
    employee.summary,
    ...employee.experiences,
    ...employee.achievements,
    ...employee.certifications,
    ...employee.materials.flatMap((material) => [material.name, material.excerpt]),
  ].join("\n"));
  const knownGaps = stringList(input.knownGaps, 20, 2_000).join(" ");
  const items = selectedLevel.requirements.map((requirementItem) => {
    const category = qualificationCriterionKind(requirementItem);
    const criterionLabel = [requirementItem.dimension, requirementItem.name].filter(Boolean).join(" ");
    const evidence = relatedEvidence(criterionLabel, requirementItem.description, corpusLines);
    const explicitlyMissing = knownGaps.includes(requirementItem.dimension) || Boolean(requirementItem.name && knownGaps.includes(requirementItem.name)) || knownGaps.includes(requirementItem.description);
    const strongEvidence = evidence.some((line) => /\d|主导|建立|推动|实现|提升|降低|缩短|沉淀|复用/u.test(line));
    const score = category === "key-difference"
      ? null
      : explicitlyMissing || !evidence.length
        ? 0
        : category === "key-capability"
          ? strongEvidence ? 3 : 2
          : category === "case-contribution"
            ? strongEvidence ? 2 : 1
            : 0.5;
    const status: ReviewItem["systemStatus"] = category === "key-difference"
      ? explicitlyMissing ? "gap" : evidence.length ? strongEvidence ? "met" : "partial" : "insufficient"
      : evidence.length ? qualificationRatingFromScore(category, score) : "insufficient";
    const evidenceState: NonNullable<ReviewItem["evidenceState"]> = evidence.length
      ? status === "met" ? "supported" : "partial"
      : "not-found";
    return {
      id: stableId("RVI", employee.id, standard.id, targetLevel, requirementItem.id),
      requirementId: requirementItem.id,
      category,
      dimension: requirementItem.dimension,
      name: requirementItem.name,
      requirement: requirementItem.description,
      systemStatus: status,
      finalStatus: status,
      score,
      maxScore: criterionMaxScore(category),
      evidenceState,
      evidence: evidence.join("；") || "该项未找到直接证据。",
      note: status === "met" ? "材料语义与要求相符，请由经理复核。" : status === "partial" ? "已有相关内容，范围或结果仍需经理确认。" : status === "gap" ? "材料显示存在差距，请由经理复核。" : "本次材料未直接覆盖该项，不代表员工不具备。",
    } satisfies ReviewItem;
  });
  const scoreSummary = scoreQualificationReview(items.map((item) => ({
    requirementId: item.requirementId ?? item.id,
    score: item.score,
    rating: item.finalStatus,
  })), selectedLevel.requirements);
  const conclusion: QualificationReview["conclusion"] = scoreSummary.recommendation === "not_pass"
    ? "not-pass"
    : scoreSummary.recommendation;
  const strengths = items.filter((item) => item.maxScore && item.score === item.maxScore);
  const gaps = items.filter((item) => item.category !== "key-difference" && item.score !== item.maxScore);
  return {
    id: stableId("REV", employee.id, standard.id, targetLevel),
    employeeId: employee.id,
    standardId: standard.id,
    targetLevel,
    status: "calibration",
    items,
    strengths: strengths.map((item) => `${item.name || item.dimension}：已有材料能够支持该项要求。`).slice(0, 6),
    gaps: gaps.map((item) => `${item.name || item.dimension}：${item.note}`).slice(0, 8),
    conclusion,
    reviewer: "",
    calibrationNote: "AI 已按语义归纳材料并映射到锁定标准；逐项分数和总分仅供经理参考。",
    scoreSummary,
    standardSnapshot: standard,
    employeeSnapshot: employee,
    capturedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function assessmentStatus(value: unknown, fallback: ReviewItem["systemStatus"]) {
  const candidate = text(value, "", 40) as ReviewItem["systemStatus"];
  return ASSESSMENT_STATUSES.has(candidate) ? candidate : fallback;
}

export function normalizeReviewRecord(value: Record<string, unknown>, fallback: QualificationReview) {
  const rawItems = Array.isArray(value.items) ? value.items.slice(0, 30).map(record) : [];
  const byRequirementId = new Map<string, Record<string, unknown>>();
  for (const item of rawItems) {
    const requirementId = text(item.requirementId ?? item.id, "", 100);
    if (requirementId) byRequirementId.set(requirementId, item);
  }
  const evidenceStates = new Set<NonNullable<ReviewItem["evidenceState"]>>(["supported", "partial", "not-found", "unreadable"]);
  const items = fallback.items.map((base, index) => {
    const item = byRequirementId.get(base.requirementId ?? "")
      ?? rawItems.find((candidate) => text(candidate.dimension, "", 120) === base.dimension)
      ?? rawItems[index]
      ?? {};
    const category = base.category ?? "key-capability";
    const proposedEvidenceState = text(item.evidenceState, "", 40) as NonNullable<ReviewItem["evidenceState"]>;
    const evidenceState = evidenceStates.has(proposedEvidenceState) ? proposedEvidenceState : base.evidenceState ?? "not-found";
    const semanticRating = assessmentStatus(item.finalStatus ?? item.systemStatus, base.systemStatus);
    const numericScore = typeof item.score === "number" && Number.isFinite(item.score) ? item.score : undefined;
    const inferredScore = qualificationScoreFromLegacyRating(category, semanticRating);
    const proposedScore = category === "key-difference" ? null : numericScore ?? inferredScore;
    const score = scoreAllowed(category, proposedScore) ? proposedScore : base.score ?? null;
    const systemStatus = category === "key-difference"
      ? semanticRating
      : evidenceState === "not-found" || evidenceState === "unreadable"
        ? "insufficient"
        : qualificationRatingFromScore(category, score);
    return {
      id: base.id,
      requirementId: base.requirementId,
      category,
      dimension: base.dimension,
      name: base.name,
      requirement: base.requirement,
      systemStatus,
      finalStatus: systemStatus,
      score,
      maxScore: criterionMaxScore(category),
      evidenceState,
      evidence: text(item.evidence, base.evidence || "该项未找到直接证据。", 4_000),
      note: text(item.note, base.note, 2_000),
    } satisfies ReviewItem;
  });
  const lockedRequirements = fallback.standardSnapshot?.levels
    ?.find((level) => level.level === fallback.targetLevel)?.requirements ?? [];
  const scoreSummary = scoreQualificationReview(items.map((item) => ({
    requirementId: item.requirementId ?? item.id,
    score: item.score,
    rating: item.finalStatus,
  })), lockedRequirements);
  const conclusion: QualificationReview["conclusion"] = scoreSummary.recommendation === "not_pass"
    ? "not-pass"
    : scoreSummary.recommendation;
  return {
    ...fallback,
    items,
    strengths: stringList(value.strengths, 10, 2_000).length ? stringList(value.strengths, 10, 2_000) : fallback.strengths,
    gaps: stringList(value.gaps, 12, 2_000).length ? stringList(value.gaps, 12, 2_000) : fallback.gaps,
    conclusion,
    status: "calibration",
    reviewer: "",
    calibrationNote: "AI 已按语义归纳材料并映射到锁定标准；逐项分数和总分仅供经理参考。",
    scoreSummary,
  } satisfies QualificationReview;
}

export function reviewFromInput(input: Record<string, unknown>) {
  const existing = selectedRecord(input, ["review"], "reviews", "reviewId");
  return Object.keys(existing).length
    ? normalizeReviewRecord(existing, fallbackReview({ ...input, review: undefined }))
    : fallbackReview(input);
}
