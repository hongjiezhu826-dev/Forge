export const INTERVIEW_EVALUATION_DIMENSIONS = [
  { key: 'professional_ability', label: '专业能力' },
  { key: 'experience_outcomes', label: '过往经验与成果' },
  { key: 'communication_collaboration', label: '沟通与协作' },
  { key: 'stability_motivation', label: '稳定性与求职动机' },
  { key: 'culture_fit', label: '岗位与文化契合度' },
] as const;

export const INTERVIEW_SCORE_SCALE = {
  5: { label: '强烈推荐', recommendation: 'strong_yes' },
  4: { label: '推荐', recommendation: 'yes' },
  3: { label: '合格', recommendation: 'qualified' },
  2: { label: '不合适', recommendation: 'no' },
  1: { label: '非常不合适', recommendation: 'strong_no' },
} as const;

export const INTERVIEW_REASON_MAX_LENGTH = 2000;

export type InterviewScoreValue = 1 | 2 | 3 | 4 | 5;
export type InterviewDimensionKey = typeof INTERVIEW_EVALUATION_DIMENSIONS[number]['key'];
export type InterviewDimensionScore = { score: InterviewScoreValue; reason: string };
export type InterviewRecommendation = typeof INTERVIEW_SCORE_SCALE[InterviewScoreValue]['recommendation'];
export type InterviewEvaluation = {
  dimensions: Record<InterviewDimensionKey, InterviewDimensionScore>;
  averageScore: number;
  overallScore: InterviewScoreValue;
  overallLabel: typeof INTERVIEW_SCORE_SCALE[InterviewScoreValue]['label'];
  summary?: string;
};
export type InterviewFeedbackMode = 'hr' | 'interviewer' | 'decision';
// Five-dimension feedback is retained only for reading previously submitted evaluations.
type StoredFeedbackMode = InterviewFeedbackMode | 'combined';
export const INTERVIEW_DECISION_LABELS = { pass: '通过', hold: '待定', reject: '不通过' } as const;
export type InterviewDecision = keyof typeof INTERVIEW_DECISION_LABELS;
type ScoredEvaluation = Omit<InterviewEvaluation, 'dimensions'> & {
  dimensions: Partial<Record<InterviewDimensionKey, InterviewDimensionScore>>;
};
export type InterviewFeedback =
  | (ScoredEvaluation & { version: 2; mode: Exclude<StoredFeedbackMode, 'decision'> })
  | { version: 2; mode: 'decision'; decision: InterviewDecision; reason: string };
export type InterviewFeedbackEvaluation = InterviewFeedback | (InterviewEvaluation & { version: 1; mode: 'legacy' });

/** Call only after matching the selected interviewer. Directory-only invitees have no FORGE account role. */
export function interviewFeedbackMode(roundNumber: number, accountRole: string | null): InterviewFeedbackMode | null {
  if (accountRole === 'visitor') return null;
  if (roundNumber > 1) return 'decision';
  if (roundNumber !== 1) return null;
  return accountRole === 'hr_specialist' || accountRole === 'recruitment_specialist' ? 'hr' : 'interviewer';
}

const firstRoundDimensions = INTERVIEW_EVALUATION_DIMENSIONS.map(dimension =>
  dimension.key === 'communication_collaboration' ? { ...dimension, label: '沟通与协作能力' } : dimension);
export function interviewEvaluationDimensions(mode: StoredFeedbackMode | 'legacy') {
  if (mode === 'legacy') return INTERVIEW_EVALUATION_DIMENSIONS;
  if (mode === 'decision') return [];
  if (mode === 'combined') return firstRoundDimensions;
  return firstRoundDimensions.filter(({key}) => (key === 'stability_motivation' || key === 'culture_fit') === (mode === 'hr'));
}

export function scoreToRecommendation(score: InterviewScoreValue): InterviewRecommendation {
  return INTERVIEW_SCORE_SCALE[score].recommendation;
}

export function scoreLabel(score: InterviewScoreValue): InterviewEvaluation['overallLabel'] {
  return INTERVIEW_SCORE_SCALE[score].label;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isScoreValue(value: unknown): value is InterviewScoreValue {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

const invalidControlCharacter = /(?![\n\r\t])\p{Cc}/u;

function parseScores(input: Record<string,unknown>, expected: ReadonlyArray<{key: InterviewDimensionKey}>): ScoredEvaluation | null {
  const scores = record(input.dimensions);
  if (!scores) return null;

  const dimensions: ScoredEvaluation['dimensions'] = {};
  let sum = 0;
  for (const { key } of expected) {
    const dimension = record(scores[key]);
    if (!dimension) return null;
    const { score, reason } = dimension;
    if (!isScoreValue(score) || typeof reason !== 'string' || invalidControlCharacter.test(reason)) return null;
    const trimmedReason = reason.trim();
    if (!trimmedReason || trimmedReason.length > INTERVIEW_REASON_MAX_LENGTH) return null;
    dimensions[key] = { score, reason: trimmedReason };
    sum += score;
  }

  if (input.summary !== undefined && typeof input.summary !== 'string') return null;
  const summary = input.summary?.trim();
  if (summary && summary.length > INTERVIEW_REASON_MAX_LENGTH) return null;

  const averageScore = Math.round((sum / expected.length) * 10) / 10;
  const overallScore = isScoreValue(input.overallScore)
    ? input.overallScore
    : Math.min(5, Math.max(1, Math.round(averageScore))) as InterviewScoreValue;
  return { dimensions, averageScore, overallScore, overallLabel: scoreLabel(overallScore), ...(summary ? { summary } : {}) };
}

/** Unversioned rows were issued with the original five-dimension scorecard. */
export function parseInterviewEvaluation(value: unknown): InterviewEvaluation | null {
  const input = record(value);
  return input ? parseScores(input, INTERVIEW_EVALUATION_DIMENSIONS) as InterviewEvaluation | null : null;
}

export function parseInterviewFeedback(value: unknown, mode: InterviewFeedbackMode): InterviewFeedback | null {
  return parseFeedback(value, mode);
}

function parseFeedback(value: unknown, mode: StoredFeedbackMode): InterviewFeedback | null {
  const input = record(value);
  if (!input || (input.mode !== undefined && input.mode !== mode) || (input.version !== undefined && input.version !== 2)) return null;
  if (mode === 'decision') {
    if (Object.keys(input).some(key => !['decision','reason','version','mode'].includes(key))) return null;
    const { decision, reason } = input;
    if (typeof decision !== 'string' || !Object.hasOwn(INTERVIEW_DECISION_LABELS, decision) ||
        typeof reason !== 'string' || invalidControlCharacter.test(reason)) return null;
    const trimmed = reason.trim();
    return trimmed && trimmed.length <= INTERVIEW_REASON_MAX_LENGTH
      ? { version: 2, mode, decision: decision as InterviewDecision, reason: trimmed } : null;
  }
  const dimensions = record(input.dimensions), expected = interviewEvaluationDimensions(mode);
  if (!dimensions || Object.keys(dimensions).length !== expected.length || 'decision' in input || 'reason' in input) return null;
  const scores = parseScores(input, expected);
  return scores && { version: 2, mode, ...scores };
}

export function readInterviewFeedback(value: unknown): InterviewFeedbackEvaluation | null {
  const input = record(value);
  if (!input) return null;
  if (input.version === 2) {
    const { mode } = input;
    return mode === 'hr' || mode === 'interviewer' || mode === 'combined' || mode === 'decision'
      ? parseFeedback(input, mode) : null;
  }
  if (!(input.version === undefined && input.mode === undefined) && !(input.version === 1 && input.mode === 'legacy')) return null;
  const historical = parseInterviewEvaluation(input);
  return historical && { version: 1, mode: 'legacy', ...historical };
}

export function feedbackRecommendation(value: InterviewFeedbackEvaluation): InterviewRecommendation | InterviewDecision {
  return value.mode === 'decision' ? value.decision : scoreToRecommendation(value.overallScore);
}
