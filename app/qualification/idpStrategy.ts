import type {
  QualificationEmployee,
  QualificationReview,
  QualificationStandard,
  IdpAction,
  IdpQuarterPlan,
  Requirement,
  ReviewItem,
} from "./types";

export type QualificationIdpStrategy = "next-level-gap" | "current-gap-next-level" | "current-level-gap";

export type IdpStrategyDecision = {
  strategy: QualificationIdpStrategy;
  strategyLabel: string;
  currentLevel: string;
  comparisonLevel: string;
  rationale: string;
};

export type IdpGoalSource = "current-level-gap" | "next-level-growth";

export type IdpGoalSeed = {
  source: IdpGoalSource;
  gap: string;
  category: string;
  title: string;
  rationale: string;
  completionStandard: string;
  evidence: string;
};

export const IDP_QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;

const LEVELS = ["L1", "L2", "L3", "L4", "L5"] as const;

function normalizedLevel(value: unknown, fallback = "L2") {
  const candidate = String(value ?? "").trim().toUpperCase();
  return LEVELS.includes(candidate as typeof LEVELS[number]) ? candidate : fallback;
}

export function nextQualificationLevel(value: string) {
  const index = LEVELS.indexOf(normalizedLevel(value) as typeof LEVELS[number]);
  return LEVELS[Math.min(LEVELS.length - 1, Math.max(0, index + 1))] ?? "L5";
}

function nextLevelOrCurrent(currentLevel: string) {
  const current = normalizedLevel(currentLevel);
  const next = nextQualificationLevel(current);
  return next === current ? "" : next;
}

function reviewExceedsCurrentLevel(review: Pick<QualificationReview, "scoreSummary">) {
  return Boolean(review.scoreSummary?.exceedsCurrentLevel)
    || Number(review.scoreSummary?.totalScore) >= 4;
}

export function deriveIdpStrategy(
  review: Pick<QualificationReview, "targetLevel" | "conclusion" | "scoreSummary">,
  employee: Pick<QualificationEmployee, "currentLevel">,
  standard?: Pick<QualificationStandard, "levels"> | null,
): IdpStrategyDecision {
  const currentLevel = normalizedLevel(employee.currentLevel || review.targetLevel);
  const nextLevel = nextLevelOrCurrent(currentLevel);
  const hasNextLevel = Boolean(nextLevel && standard?.levels.some((level) => level.level === nextLevel));
  if (reviewExceedsCurrentLevel(review) && hasNextLevel) {
    return {
      strategy: "next-level-gap",
      strategyLabel: "冲刺下一级",
      currentLevel,
      comparisonLevel: nextLevel,
      rationale: `当前评审结果已超出 ${currentLevel}，本计划对比 ${nextLevel} 任职资格，聚焦晋级差距。`,
    };
  }
  if (review.conclusion === "pass" && hasNextLevel) {
    return {
      strategy: "current-gap-next-level",
      strategyLabel: "巩固当前并提升",
      currentLevel,
      comparisonLevel: nextLevel,
      rationale: `当前已满足 ${currentLevel}，先补强当前薄弱项，再选择一项 ${nextLevel} 标准进行提升。`,
    };
  }
  return {
    strategy: "current-level-gap",
    strategyLabel: "补齐当前等级",
    currentLevel,
    comparisonLevel: currentLevel,
    rationale: `当前结果尚未稳定满足 ${currentLevel}，计划只聚焦当前等级最薄弱的能力或贡献。`,
  };
}

function criterionLabel(item: Pick<ReviewItem, "dimension" | "name">) {
  return [item.name, item.dimension].filter(Boolean).join(" · ") || "当前评审薄弱项";
}

function categoryLabel(item: Pick<ReviewItem, "category" | "dimension">) {
  if (item.category === "case-contribution" || item.dimension.includes("案例")) return "关键贡献";
  if (item.category === "organization-feedback" || item.dimension.includes("回馈")) return "组织回馈";
  return "关键能力";
}

function weakReviewItems(review: Pick<QualificationReview, "items" | "gaps">) {
  const items = review.items
    .filter((item) => item.category !== "key-difference" && String(item.category) !== "organization-feedback" && item.finalStatus !== "met")
    .sort((left, right) => (left.score ?? 0) - (right.score ?? 0));
  if (items.length) return items;
  return review.gaps.slice(0, 2).map((gap, index) => ({
    id: `GAP-${index}`,
    dimension: gap,
    requirement: gap,
    finalStatus: "gap" as const,
    systemStatus: "gap" as const,
    evidence: "来自评审差距汇总",
    note: "",
  } satisfies ReviewItem));
}

function nextLevelRequirements(standard: Pick<QualificationStandard, "levels"> | null | undefined, level: string) {
  return (standard?.levels.find((item) => item.level === level)?.requirements ?? [])
    .filter((item) => item.category !== "key-difference" && String(item.category) !== "organization-feedback");
}

function goalFromCurrent(item: Pick<ReviewItem, "dimension" | "name" | "category" | "requirement" | "evidence">, currentLevel: string): IdpGoalSeed {
  const label = criterionLabel(item);
  return {
    source: "current-level-gap",
    gap: `${currentLevel} · ${label}`,
    category: categoryLabel(item),
    title: `补强${label}，完成一次可核验的业务闭环`,
    rationale: `围绕 ${currentLevel} 的 ${label} 补齐行动、结果与复盘证据。`,
    completionStandard: "提交一项真实业务成果，说明本人行动、结果数据、复盘结论，并由直属主管确认。",
    evidence: item.evidence || "来自正式评审差距汇总。",
  };
}

function goalFromNext(item: Requirement, currentLevel: string, nextLevel: string): IdpGoalSeed {
  const label = [item.name, item.dimension].filter(Boolean).join(" · ") || "下一级关键要求";
  return {
    source: "next-level-growth",
    gap: `${currentLevel} → ${nextLevel} · ${label}`,
    category: item.category === "key-contribution" ? "关键贡献" : "关键能力",
    title: `对齐${nextLevel}，实践${label}`,
    rationale: `选择一项 ${nextLevel} 标准，在真实业务中完成从当前等级到下一级的能力或贡献验证。`,
    completionStandard: `提交符合 ${nextLevel} 要求的业务成果，包含目标、本人主导动作、结果数据和组织反馈。`,
    evidence: "来自下一任职资格等级标准，待计划执行中补充成果证据。",
  };
}

function reinforcementGoal(currentLevel: string, index: number): IdpGoalSeed {
  return {
    source: "current-level-gap",
    gap: `${currentLevel} · 稳定交付与复用`,
    category: "关键能力",
    title: index === 0 ? `巩固${currentLevel}关键要求并完成一次复盘` : `将${currentLevel}实践沉淀为可复用方法`,
    rationale: `缺少可直接拆解的单项差距，先用真实任务验证 ${currentLevel} 的稳定交付与复用。`,
    completionStandard: "形成可复用成果或案例，说明应用范围、结果和后续改进，并由直属主管确认。",
    evidence: "当前正式评审未提供足够细分差距，计划执行中补充。",
  };
}

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(value.getTime())) return date;
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function quarterPlans(seed: IdpGoalSeed): IdpQuarterPlan[] {
  const phases = [
    ["明确目标与基线", "提交目标基线、行动清单和直属主管确认记录。"],
    ["完成真实场景实践", "提交一次业务实践过程记录和阶段结果。"],
    ["验证结果与组织影响", "提交结果数据、协同反馈和必要的修正记录。"],
    ["复盘并沉淀复用", "提交最终成果、复盘结论和可复用方法或案例。"],
  ] as const;
  return IDP_QUARTERS.map((quarter, index) => ({
    quarter,
    milestone: `${phases[index]?.[0] ?? "阶段推进"}：${seed.title}`,
    deliverable: phases[index]?.[1] ?? "提交阶段成果并由直属主管确认。",
  }));
}

export function buildIdpActions(seeds: IdpGoalSeed[], owner: string, startDate: string): IdpAction[] {
  return seeds.slice(0, 2).map((seed, index) => ({
    id: `IDPA-${index + 1}`,
    gap: seed.gap,
    category: seed.category,
    title: seed.title,
    owner: owner || "待确认",
    dueDate: shiftDate(startDate, 90 * (index + 1)),
    completionStandard: seed.completionStandard,
    progress: 0,
    evidence: seed.evidence,
    status: "not-started",
    quarters: quarterPlans(seed),
  }));
}

export function buildIdpGoalSeeds(
  decision: IdpStrategyDecision,
  review: Pick<QualificationReview, "items" | "gaps">,
  standard?: Pick<QualificationStandard, "levels"> | null,
): IdpGoalSeed[] {
  const weak = weakReviewItems(review);
  const next = decision.comparisonLevel !== decision.currentLevel
    ? nextLevelRequirements(standard, decision.comparisonLevel)
    : [];
  let goals: IdpGoalSeed[];
  if (decision.strategy === "next-level-gap") {
    goals = next.slice(0, 2).map((item) => goalFromNext(item, decision.currentLevel, decision.comparisonLevel));
  } else if (decision.strategy === "current-gap-next-level") {
    const current = weak[0] ? goalFromCurrent(weak[0], decision.currentLevel) : reinforcementGoal(decision.currentLevel, 0);
    const growth = next[0] ? goalFromNext(next[0], decision.currentLevel, decision.comparisonLevel) : reinforcementGoal(decision.currentLevel, 1);
    goals = [current, growth];
  } else {
    goals = weak.slice(0, 2).map((item) => goalFromCurrent(item, decision.currentLevel));
  }
  while (goals.length < 2) goals.push(reinforcementGoal(decision.currentLevel, goals.length));
  return goals.slice(0, 2);
}
