const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const importanceOrder: Record<string, number> = { '关键': 0, '重要': 1, '补充': 2 };

/** Share analysis wording and ordering across the report page and HTML export. */
export function companyContextPresentation(value: unknown) {
  const assessment = record(value);
  const factors = (Array.isArray(assessment.relevantFactors) ? assessment.relevantFactors : []).map(value => {
    const factor = record(value);
    const fields = [
      ['companyRequirement', '公司要求'], ['candidateEvidence', '候选人证据'], ['fitJudgment', '适配判断'],
      ['impactOnRoleFit', '岗位影响'], ['candidateImplication', '候选人含义'], ['verificationQuestion', '核验问题'],
    ] as const;
    return {
      title: text(factor.focus) || text(factor.title),
      importance: text(factor.importance),
      details: fields.flatMap(([key, label]) => text(factor[key]) ? [{ label, value: text(factor[key]) }] : []),
      source: { knowledgeId: text(factor.knowledgeId), title: text(factor.title), evidenceGrade: text(factor.evidenceGrade) },
    };
  }).filter(factor => factor.title || factor.details.length)
    .sort((left, right) => (importanceOrder[left.importance] ?? 3) - (importanceOrder[right.importance] ?? 3));
  return { summary: text(assessment.summary), overallFit: text(assessment.overallFit), factors };
}
