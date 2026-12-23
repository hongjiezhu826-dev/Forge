/** Display only evidence present in the saved report, including pre-structured legacy results. */
export function mailAnalysisReport(value: Record<string, unknown>) {
  const text = (item: unknown) => typeof item === 'string' ? item.trim() : '';
  const object = (item: unknown): Record<string, unknown> => item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : {};
  const lines = (list: unknown, fields: string[] = []) => Array.isArray(list) ? list.map(entry =>
    typeof entry === 'string' ? entry : fields.map(field => text(object(entry)[field])).filter(Boolean).join(' · ')).filter(Boolean) : [];
  const swot = object(value.swot), basic = object(value.basicInfo);
  return {
    summary:text(value.summary), conclusion:text(value.conclusion),
    strengths:lines(value.strengths,['point','evidence']), gaps:lines(value.gaps,['point','evidenceNeeded']),
    risks:lines(value.risks,['point','reason','verification']), projectHighlights:lines(value.projectHighlights,['project','value','evidence']),
    missingEvidence:lines(value.missingEvidence), swot:{strengths:lines(swot.strengths),weaknesses:lines(swot.weaknesses),
      opportunities:lines(swot.opportunities),threats:lines(swot.threats)},
    candidateSnapshot:{name:text(basic.name),currentTitle:text(basic.currentTitle),education:text(basic.education),location:text(basic.location),
      experienceYears:typeof basic.experienceYears === 'number' ? basic.experienceYears : null},
  };
}

export type MailAnalysisVersion = ReturnType<typeof mailAnalysisReport> & {
  id: string; jobTitle: string; generatedAt: string; model: string; version: number;
};
