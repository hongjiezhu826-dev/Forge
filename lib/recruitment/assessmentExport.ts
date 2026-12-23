import { buildMatchAssessmentHtml } from '../server/matchAssessmentHtml';
import type { MatchAssessmentInput } from '../server/matchAssessmentPoster';
import { companyContextPresentation } from './companyContextPresentation';
import type { RecruitmentMatchRating } from './matchRating';

type Value = Record<string, unknown>;
const record = (value: unknown): Value => value && typeof value === 'object' && !Array.isArray(value) ? value as Value : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
export function assessmentList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (typeof item === 'string') return [item];
    const row = record(item), seen = new Set<string>();
    const fields = [['point',''],['project',''],['value',''],['summary',''],['description',''],['evidence','证据'],['evidenceNeeded','待补证'],['reason','依据'],['verification','核验']] as const;
    const parts = fields.flatMap(([key,label]) => (Array.isArray(row[key]) ? row[key] as unknown[] : [row[key]]).flatMap(value => {
      const content = text(value).trim();
      if (!content || seen.has(content)) return [];
      seen.add(content); return [label ? `${label}：${content}` : content];
    }));
    return parts.length ? [parts.join('；')] : [];
  });
}
export function assessmentReportInput(output: object, meta: Omit<MatchAssessmentInput, 'analysis' | 'sections'>): MatchAssessmentInput {
  const source = record(output), company = record(source.companyContextAssessment), swot = record(source.swot);
  const storedRating = record(source.matchRating);
  const fields: Array<[string,unknown]> = [
    ['过往项目',source.projectHighlights],['优势',swot.strengths],['短板与待补证',swot.gaps ?? swot.weaknesses],
    ['机会',swot.opportunities],['风险',swot.threats],
    ['后续追问',source.followUpQuestions],['推进建议依据',source.recommendationReasons],['培养建议',source.developmentSuggestions],
    ['对前序判断的支持',source.supportsPrior],['对前序判断的修正',source.revisesPrior],['对前序判断的推翻',source.overturnsPrior],
  ];
  const context = companyContextPresentation(company);
  const contextItems = [
    ...(context.overallFit ? [`总体适配：${context.overallFit}`] : []),
    ...(context.summary ? [context.summary] : []),
    ...context.factors.map(factor => [
      [factor.title, factor.importance].filter(Boolean).join(' · '),
      ...factor.details.map(detail => `${detail.label}：${detail.value}`),
    ].filter(Boolean).join('\n')),
  ];
  return { ...meta, analysis: {
    matchScore: typeof source.matchScore === 'number' ? source.matchScore : null,
    ...(storedRating.version === 'five-star-v1' && Array.isArray(storedRating.dimensions) ? { matchRating: source.matchRating as RecruitmentMatchRating } : {}),
    overallScore: typeof source.overallScore === 'number' ? source.overallScore : null,
    grade: text(source.grade), summary: text(source.summary),
    strengths: assessmentList(source.strengths),gaps:assessmentList(source.gaps),risks:assessmentList(source.risks),
    criteria: Array.isArray(source.criteria) ? source.criteria.map(item => {const row=record(item);return {
      criterion:text(row.criterion) || text(row.requirement),judgment:text(row.judgment),evidence:text(row.evidence),
      score:typeof row.score === 'number' ? row.score : null,missingEvidence:text(row.missingEvidence),verificationQuestion:text(row.verificationQuestion),
    };}) : [],
  }, sections: [{title:'公司情境分析',items:contextItems},...fields.map(([title,value])=>({title,items:assessmentList(value)}))] };
}
export function downloadAssessmentHtml(output: object, meta: Omit<MatchAssessmentInput, 'analysis' | 'sections'>) {
  const html=buildMatchAssessmentHtml(assessmentReportInput(output,meta));
  const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;
  anchor.download=`FORGE-${meta.candidateName}-${meta.reportTitle || '简历匹配度评估'}.html`.replace(/[\\/:*?"<>|]/g,'-');
  anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
