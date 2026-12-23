import type { QualificationAssessmentStatus, Requirement } from "./types";

export type QualificationCriterionKind =
  | "key-difference"
  | "key-capability"
  | "case-contribution"
  | "organization-feedback";

export type QualificationScoreRecommendation = "pending" | "pass" | "conditional" | "not_pass";

export type QualificationReviewScoringItem = {
  requirementId: string;
  score?: number | null;
  rating?: QualificationAssessmentStatus | "unrated";
};

export type QualificationReviewScoreSummary = {
  capabilityAverage: number | null;
  contributionAverage: number | null;
  organizationBonus: number;
  coreScore: number | null;
  uncappedTotal: number | null;
  totalScore: number | null;
  recommendation: QualificationScoreRecommendation;
  exceedsCurrentLevel: boolean;
  complete: boolean;
  missingRequirementIds: string[];
  invalidRequirementIds: string[];
};

export const QUALIFICATION_SCORE_OPTIONS = {
  "key-capability": [0, 1, 2, 3],
  "case-contribution": [0, 1, 2],
  "organization-feedback": [0, 0.5],
} as const;

function normalized(value: unknown) {
  return String(value ?? "").trim();
}

export function qualificationCriterionKind(requirement: Pick<Requirement, "category" | "groupCode" | "dimension" | "description"> & Partial<Pick<Requirement, "id" | "code">>): QualificationCriterionKind {
  const groupCode = normalized(requirement.groupCode).toUpperCase();
  const words = `${normalized(requirement.dimension)} ${normalized(requirement.description)}`;
  if (requirement.category === "key-difference" || groupCode === "KD" || /差异|定位|职责边界/u.test(words)) {
    return "key-difference";
  }
  if (requirement.category === "key-capability") return "key-capability";
  if (groupCode === "KC-ORG" || /组织回馈|行业标准|专利|授课|导师|评委|知识回馈/u.test(words)) {
    return "organization-feedback";
  }
  if (requirement.category === "key-contribution" || groupCode === "KC-CASE" || /案例|经验|有效贡献|基础贡献/u.test(words)) {
    return "case-contribution";
  }
  return "key-capability";
}

export function qualificationScoreFromLegacyRating(kind: QualificationCriterionKind, rating: QualificationAssessmentStatus | "unrated" | undefined) {
  if (!rating || rating === "unrated" || kind === "key-difference") return null;
  if (kind === "key-capability") {
    return { met: 3, partial: 2, gap: 1, insufficient: 0 }[rating];
  }
  if (kind === "case-contribution") {
    return { met: 2, partial: 1, gap: 0, insufficient: 0 }[rating];
  }
  return rating === "met" ? 0.5 : 0;
}

export function qualificationRatingFromScore(
  kind: QualificationCriterionKind,
  score: number | null | undefined,
): QualificationAssessmentStatus {
  if (kind === "key-difference") return "partial";
  if (kind === "key-capability") {
    if (score === 3) return "met";
    if (score === 2) return "partial";
    return "gap";
  }
  if (kind === "case-contribution") {
    if (score === 2) return "met";
    if (score === 1) return "partial";
    return "gap";
  }
  return score === 0.5 ? "met" : "gap";
}

function permittedScore(kind: Exclude<QualificationCriterionKind, "key-difference">, value: number) {
  return (QUALIFICATION_SCORE_OPTIONS[kind] as readonly number[]).includes(value);
}

function rounded(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function average(values: number[]) {
  return values.length ? rounded(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

export function scoreQualificationReview(
  items: QualificationReviewScoringItem[],
  requirements: Requirement[],
): QualificationReviewScoreSummary {
  const incoming = new Map(items.map((item) => [item.requirementId, item]));
  const capabilityScores: number[] = [];
  const contributionScores: number[] = [];
  const organizationScores: number[] = [];
  const missingRequirementIds: string[] = [];
  const invalidRequirementIds: string[] = [];

  for (const requirement of requirements) {
    const kind = qualificationCriterionKind(requirement);
    if (kind === "key-difference") continue;
    const item = incoming.get(requirement.id);
    const submittedScore = item?.score;
    const value = submittedScore === null || submittedScore === undefined
      ? qualificationScoreFromLegacyRating(kind, item?.rating)
      : submittedScore;
    if (value === null || value === undefined || !Number.isFinite(value)) {
      missingRequirementIds.push(requirement.id);
      continue;
    }
    if (!permittedScore(kind, value)) {
      invalidRequirementIds.push(requirement.id);
      continue;
    }
    if (kind === "key-capability") capabilityScores.push(value);
    else if (kind === "case-contribution") contributionScores.push(value);
    else organizationScores.push(value);
  }

  const hasRequiredGroups = requirements.some((item) => qualificationCriterionKind(item) === "key-capability")
    && requirements.some((item) => qualificationCriterionKind(item) === "case-contribution");
  const complete = hasRequiredGroups && missingRequirementIds.length === 0 && invalidRequirementIds.length === 0;
  const capabilityAverage = average(capabilityScores);
  const contributionAverage = average(contributionScores);
  const organizationBonus = rounded(Math.min(0.5, organizationScores.reduce((sum, value) => sum + value, 0)));
  const coreScore = complete && capabilityAverage !== null && contributionAverage !== null
    ? rounded(capabilityAverage + contributionAverage)
    : null;
  const uncappedTotal = coreScore === null ? null : rounded(coreScore + organizationBonus);
  const totalScore = uncappedTotal === null ? null : Math.min(5, uncappedTotal);
  const recommendation: QualificationScoreRecommendation = totalScore === null
    ? "pending"
    : totalScore < 2.5
      ? "not_pass"
      : totalScore <= 3
        ? "conditional"
        : "pass";

  return {
    capabilityAverage,
    contributionAverage,
    organizationBonus,
    coreScore,
    uncappedTotal,
    totalScore,
    recommendation,
    exceedsCurrentLevel: totalScore !== null && totalScore >= 4,
    complete,
    missingRequirementIds,
    invalidRequirementIds,
  };
}
