export type RecruitmentMatchDimension = {
  id: string; label: string; weight: number; stars: number | null; judgment: string;
  requirement: string; evidence: string; reason: string;
  confidence: 'high' | 'medium' | 'low'; verificationQuestion: string;
};
export type RecruitmentMatchRating = {
  version: 'five-star-v1'; overallStars: number | null; evidenceCoverage: number;
  recommendation: string; explanation: string; dimensions: RecruitmentMatchDimension[];
  criticalGaps: string[]; criticalUnknowns: string[];
};
type RatingOptions = { criteria?: unknown; mustHave?: unknown; jobNarrative?: string; companyAssessment?: unknown; requirementConflicts?: unknown };

export const MATCH_RATING_DIMENSIONS = [
  { id: 'professional', label: '专业能力', weight: 35 },
  { id: 'experience', label: '同类经验', weight: 25 },
  { id: 'achievements', label: '项目成果', weight: 20 },
  { id: 'company_context', label: '公司情境适配', weight: 15 },
  { id: 'transferability', label: '学习与迁移能力', weight: 5 },
] as const;

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const text = (value: unknown, max = 4_000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const normalized = (value: unknown) => (typeof value === 'string' ? value.trim() : '').replace(/\s+/gu, '').replace(/[。；;]$/u, '');
const rounded = (value: number) => Math.round(value * 10) / 10;
const points: Record<string, number> = { '超出要求': 5, '满足要求': 4, '部分满足': 3, '差距较大': 2, '明确不满足': 1 };

export function hasRecruitmentMatchEvidence(value: unknown) {
  const content = text(value);
  if (!content || /^(?:n\/?a|null|unknown|无|—|-)$/iu.test(content)) return false;
  return content.split(/[，,。；;\n]+/u).map(part => part.trim()).filter(Boolean).some(part => {
    if (/^(?:(?:简历|材料|档案|逐字稿|面试记录)(?:中)?)?(?:未提供|未提及|未见|暂无|未证明|未取得|待补充|待核验|无法判断|不详|证据不足|信息不足)/u.test(part)) return false;
    if (/^(?:仍|尚)?(?:需|需要|有待|尚待|待).*?(?:补充|核验|验证|确认|提供|核实)/u.test(part)) return false;
    if (/^(?:相关|具体|对应)?(?:案例|经历|证据|材料|数据|职责|成果)(?:仍|尚)?(?:待|需|需要)/u.test(part)) return false;
    return true;
  });
}
const hasEvidence = hasRecruitmentMatchEvidence;

function criterionState(row: Record<string, unknown>): 'met' | 'gap' | 'unknown' {
  if (!hasEvidence(row.evidence)) return 'unknown';
  const judgment = text(row.judgment, 40);
  if (['不满足', '不匹配', '明确不满足', '差距较大'].includes(judgment)) return 'gap';
  if (['满足', '满足要求', '超出要求', '匹配', '高度匹配', '较高匹配'].includes(judgment)) return 'met';
  return 'unknown';
}

/** The provider supplies evidence and anchored judgments; numbers and recommendations are computed here. */
export function createRecruitmentMatchRating(proposed: unknown, options: RatingOptions = {}): RecruitmentMatchRating {
  const rows = list(object(proposed).dimensions).map(object);
  const dimensions: RecruitmentMatchDimension[] = MATCH_RATING_DIMENSIONS.map(definition => {
    const row = rows.find(row => row.id === definition.id) ?? {};
    const requirement = text(row.requirement), evidence = text(row.evidence), reason = text(row.reason);
    const judgment = text(row.judgment, 40);
    const supported = Boolean(hasEvidence(requirement) && hasEvidence(evidence) && reason && Object.hasOwn(points, judgment));
    return { ...definition, stars: supported ? points[judgment] : null, judgment: supported ? judgment : '待核验',
      requirement, evidence, reason, confidence: row.confidence === 'high' || row.confidence === 'medium' ? row.confidence : 'low',
      verificationQuestion: text(row.verificationQuestion),
    };
  });

  const company = object(options.companyAssessment);
  const factors = list(company.relevantFactors).map(object);
  const supportedFactors = factors.filter(factor => text(factor.companyRequirement) && hasEvidence(factor.candidateEvidence)
    && ['匹配', '部分匹配', '不匹配'].includes(text(factor.fitJudgment, 40)));
  const companyDimension = dimensions.find(row => row.id === 'company_context')!;
  const proposedCompanyStars = companyDimension.stars;
  // The admitted company assessment, rather than a second provider score, determines this dimension.
  if (supportedFactors.length && company.overallFit !== '信息不足') {
    const weights: Record<string, number> = { '关键': 3, '重要': 2, '补充': 1 };
    const fitPoints: Record<string, number> = { '匹配': 4, '部分匹配': 3, '不匹配': 1 };
    const weight = supportedFactors.reduce((sum, factor) => sum + (weights[text(factor.importance)] ?? 2), 0);
    companyDimension.stars = rounded(supportedFactors.reduce((sum, factor) => sum + fitPoints[text(factor.fitJudgment)] * (weights[text(factor.importance)] ?? 2), 0) / weight);
    const criticalUnverified = factors.some(factor => factor.importance === '关键' && !supportedFactors.includes(factor));
    if (company.overallFit === '部分匹配' || criticalUnverified) companyDimension.stars = Math.min(companyDimension.stars, 3);
    else if (companyDimension.stars === 4 && proposedCompanyStars === 5
      && company.overallFit === '较匹配' && supportedFactors.length === factors.length
      && supportedFactors.every(factor => factor.fitJudgment === '匹配')) companyDimension.stars = 5;
    companyDimension.judgment = companyDimension.stars === 5 ? '超出要求' : companyDimension.stars >= 4 ? '满足要求' : companyDimension.stars >= 3 ? '部分满足' : companyDimension.stars >= 2 ? '差距较大' : '明确不满足';
    companyDimension.requirement = text(supportedFactors.map(row => text(row.companyRequirement)).join('；'));
    companyDimension.evidence = text(supportedFactors.map(row => text(row.candidateEvidence)).join('；'));
    companyDimension.reason = text(company.summary) || companyDimension.reason;
  } else {
    companyDimension.stars = null;
    companyDimension.judgment = '待核验';
  }

  const criticalGaps = new Set<string>(), criticalUnknowns = new Set<string>();
  const criteria = list(options.criteria).map(object);
  const jobNarrative = normalized(options.jobNarrative);
  const conflicts = list(options.requirementConflicts).map(object).filter(conflict => {
    const quotes = list(conflict.quotes).map(normalized).filter(Boolean);
    return text(conflict.requirement) && new Set(quotes).size >= 2 && quotes.every(quote => jobNarrative.includes(quote));
  });
  const conflictingRequirements = conflicts.map(conflict => normalized(conflict.requirement));
  for (const conflict of conflicts) criticalUnknowns.add(`岗位要求待确认：${text(conflict.requirement)}`);
  const recordCritical = (requirement: string, row: Record<string, unknown>) => {
    if (conflictingRequirements.some(conflict => normalized(requirement).includes(conflict) || conflict.includes(normalized(requirement)))) return;
    const state = criterionState(row);
    if (state === 'gap') criticalGaps.add(requirement);
    else if (state === 'unknown') criticalUnknowns.add(requirement);
  };
  for (const value of list(options.mustHave)) {
    const requirement = typeof value === 'string' ? text(value) : text(object(value).requirement || object(value).criterion);
    if (!requirement) continue;
    const row = criteria.find(row => normalized(row.requirement) === normalized(requirement) || normalized(row.criterion) === normalized(requirement));
    recordCritical(requirement, row ?? {});
  }
  for (const row of criteria) {
    // Free-text JDs are common. Critical conditions must quote an actual source requirement.
    const requirement = text(row.requirementSourceQuote) || text(row.requirement);
    if (row.importance === '关键' && requirement && jobNarrative.includes(normalized(requirement))) recordCritical(requirement, row);
  }
  for (const factor of factors.filter(factor => factor.importance === '关键')) {
    const requirement = text(factor.focus) || text(factor.companyRequirement);
    if (!requirement) continue;
    if (factor.fitJudgment === '不匹配' && hasEvidence(factor.candidateEvidence)) criticalGaps.add(requirement);
    else if (['待核验', '部分匹配'].includes(text(factor.fitJudgment)) || !hasEvidence(factor.candidateEvidence)) criticalUnknowns.add(requirement);
  }

  const rated = dimensions.filter(row => row.stars !== null);
  const evidenceCoverage = rated.reduce((sum, row) => sum + row.weight, 0);
  const missingCore = dimensions.slice(0, 2).filter(row => row.stars === null);
  const overallStars = evidenceCoverage >= 70 && !missingCore.length
    ? rounded(rated.reduce((sum, row) => sum + row.stars! * row.weight, 0) / evidenceCoverage) : null;
  let recommendation = '补充证据后评估';
  let explanation = missingCore.length ? `${missingCore.map(row => row.label).join('、')}的证据尚不足，已评维度可先作参考。`
    : overallStars === null ? '已有证据覆盖不足70%的评价权重，先补充待核验维度。' : `已有证据覆盖${evidenceCoverage}%的评价权重。`;
  if (criticalGaps.size) {
    recommendation = '关键条件存在差距，需复核';
    explanation = `需先复核关键条件：${[...criticalGaps].join('；')}。`;
  } else if (criticalUnknowns.size) {
    recommendation = '先核验关键条件';
    explanation = `推荐前需确认：${[...criticalUnknowns].join('；')}。`;
  } else if (overallStars !== null) {
    if (dimensions.slice(0, 2).some(row => row.confidence === 'low')) recommendation = '先核验关键证据';
    else recommendation = overallStars >= 4.5 ? '优先面试' : overallStars >= 3.5 ? '建议面试' : overallStars >= 2.5 ? '补充证据后评估' : '当前匹配较低';
  }
  return { version: 'five-star-v1', overallStars, evidenceCoverage, recommendation, explanation, dimensions,
    criticalGaps: [...criticalGaps], criticalUnknowns: [...criticalUnknowns],
  };
}
