import {
  rangePenetration,
  type SalaryBandProjection,
} from "./compaRatio";
import { percentile } from "./descriptive";
import { compensationDomainError } from "./validation";
import { resolveCompensationSalary, type CompensationSalaryFields, type CompensationSalarySource } from './salaryBasis';

export const OFFER_PRICING_ALGORITHM_VERSION = "offer-pricing/v1";

export type OfferCandidateInput = {
  experienceYears: number;
  interviewLevel: string;
  jobFamily: string;
  standardLevel: string;
  departmentId: string;
  city: string;
  expectedMonthlyCents: number;
  currentMonthlyCents?: number;
};

export type OfferPricingInput = {
  candidate: OfferCandidateInput;
  band: SalaryBandProjection;
  market: {
    p25Cents: number;
    p50Cents: number;
    p75Cents: number;
    currency: string;
    asOfDate: string;
    source?: string;
    license?: string;
    matchMode?: string;
  };
  internal: {
    p50Cents: number | null;
    count: number;
    currency: string;
    asOfDate: string;
  };
  inversionThreshold: number;
};

export type OfferMarketEvidence = OfferPricingInput["market"] & {
  key: string;
  license: string;
  matchMode: "exact" | "fallback-without-city" | "fallback-without-job-family";
  payPeriod: "monthly";
  source: string;
};

export type OfferInternalEmployee = CompensationSalaryFields & {
  currentJobGrade: string;
  departmentId: string;
  employmentStatus: string;
  id: string;
  jobLevel: string;
  salaryCurrency: string;
  version: number;
};

export type OfferInternalEvidence = {
  aggregate: OfferPricingInput["internal"];
  members: Array<{
    employeeId: string;
    employeeVersion: number;
    salaryCents: number;
    salarySource: CompensationSalarySource;
  }>;
};

export type OfferAnchorResult = {
  offerLowCents: number;
  offerMidCents: number;
  offerHighCents: number;
  hardMinimumCents: number;
  hardMaximumCents: number;
  expectedBandPosition: number;
  expectedMarketRatio: number;
  currentBandPosition: number | null;
  inversionReview: boolean;
  limitations: string[];
  questionsToConfirm: string[];
  evidence: {
    bandFrameworkId: string;
    bandFrameworkVersion: number;
    marketAsOfDate: string;
    internalAsOfDate: string;
    internalCount: number;
  };
  meta: {
    algorithmVersion: typeof OFFER_PRICING_ALGORITHM_VERSION;
    includedCount: number;
    excludedCount: number;
    exclusionReasons: Record<string, number>;
  };
};

export type OfferExplanationInput = {
  offerLowCents?: unknown;
  offerMidCents?: unknown;
  offerHighCents?: unknown;
  explanation?: unknown;
  negotiationPoints?: unknown;
  questionsToConfirm?: unknown;
};

type PublishedOfferBand = SalaryBandProjection & {
  frameworkId: string;
  frameworkVersion: number;
};

export type ValidatedOfferExplanation = {
  anchors: Pick<OfferAnchorResult, "offerLowCents" | "offerMidCents" | "offerHighCents">;
  explanation: string;
  negotiationPoints: string[];
  questionsToConfirm: string[];
  modelNumbersIgnored: boolean;
};

function normalizedText(value: unknown, maximum = 120) {
  return typeof value === "string"
    ? value.trim().normalize("NFKC").slice(0, maximum)
    : "";
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function safePositiveCents(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function offerMarketKey(input: {
  city: string;
  currency: string;
  jobFamily: string;
  standardLevel: string;
}) {
  const currency = normalizedText(input.currency, 3).toLocaleUpperCase("en-US");
  const parts = [input.jobFamily, input.standardLevel, input.city]
    .map((value) => normalizedText(value));
  if (
    parts.some((value) => !value || value.includes("|"))
    || !/^[A-Z]{3}$/u.test(currency)
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_MARKET_KEY_INVALID");
  }
  return [...parts, currency].join("|");
}

export function resolveOfferMarketEvidence(
  groups: unknown,
  key: string,
  currencyInput: string,
): OfferMarketEvidence {
  const currency = normalizedText(currencyInput, 3).toLocaleUpperCase("en-US");
  if (!Array.isArray(groups) || !key || !key.endsWith(`|${currency}`)) {
    throw compensationDomainError("COMPENSATION_OFFER_MARKET_GROUP_INVALID");
  }
  const candidates = groups
    .map(record)
    .filter((group) => normalizedText(group.key, 500) === key);
  if (candidates.length !== 1) {
    throw compensationDomainError("COMPENSATION_OFFER_MARKET_GROUP_INVALID", {
      publicMessage: "所选市场运行没有唯一的岗位、职级、城市和币种匹配组。",
    });
  }
  const group = candidates[0];
  const matchMode = group.matchMode;
  const p25Cents = Number(group.marketP25Cents);
  const p50Cents = Number(group.marketP50Cents);
  const p75Cents = Number(group.marketP75Cents);
  const asOfDate = normalizedText(group.asOfDate, 10);
  const source = normalizedText(group.source, 400);
  const license = normalizedText(group.license, 500);
  if (
    group.payPeriod !== "monthly"
    || !safePositiveCents(p25Cents)
    || !safePositiveCents(p50Cents)
    || !safePositiveCents(p75Cents)
    || p25Cents > p50Cents
    || p50Cents > p75Cents
    || !isIsoDate(asOfDate)
    || !source
    || !license
    || (matchMode !== "exact" && matchMode !== "fallback-without-city" && matchMode !== "fallback-without-job-family")
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_MARKET_GROUP_INVALID");
  }
  return {
    key,
    p25Cents,
    p50Cents,
    p75Cents,
    currency,
    asOfDate,
    source,
    license,
    matchMode,
    payPeriod: "monthly",
  };
}

export function buildOfferInternalEvidence(input: {
  asOfDate: string;
  bandId: string;
  currency: string;
  departmentId: string;
  employees: readonly OfferInternalEmployee[];
  levelCode: string;
}): OfferInternalEvidence {
  const currency = normalizedText(input.currency, 3).toLocaleUpperCase("en-US");
  const departmentId = normalizedText(input.departmentId);
  const levelCode = normalizedText(input.levelCode);
  const bandId = normalizedText(input.bandId);
  if (
    !departmentId
    || !levelCode
    || !bandId
    || !/^[A-Z]{3}$/u.test(currency)
    || !isIsoDate(input.asOfDate)
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_INTERNAL_INVALID");
  }
  const members = input.employees.flatMap((employee) => {
    const gradeMatches = employee.currentJobGrade === levelCode
      || employee.jobLevel === levelCode
      || employee.currentJobGrade === bandId
      || employee.jobLevel === bandId;
    const resolvedSalary = resolveCompensationSalary(employee);
    const salary = resolvedSalary.amountCents;
    if (
      employee.departmentId !== departmentId
      || !gradeMatches
      || employee.employmentStatus === "leave"
      || employee.salaryCurrency.trim().toLocaleUpperCase("en-US") !== currency
      || !safePositiveCents(salary)
    ) return [];
    if (!normalizedText(employee.id) || !Number.isInteger(employee.version) || employee.version < 1) {
      throw compensationDomainError("COMPENSATION_OFFER_INTERNAL_INVALID");
    }
    return [{
      employeeId: employee.id,
      employeeVersion: employee.version,
      salaryCents: salary as number,
      salarySource: resolvedSalary.source!,
    }];
  });
  return {
    aggregate: {
      p50Cents: members.length
        ? Math.round(percentile(members.map((member) => member.salaryCents), 0.5))
        : null,
      count: members.length,
      currency,
      asOfDate: input.asOfDate,
    },
    members,
  };
}

function assertCandidate(candidate: OfferCandidateInput) {
  if (
    !Number.isFinite(candidate.experienceYears)
    || candidate.experienceYears < 0
    || candidate.experienceYears > 80
    || !normalizedText(candidate.interviewLevel)
    || !normalizedText(candidate.jobFamily)
    || !normalizedText(candidate.standardLevel)
    || !normalizedText(candidate.departmentId)
    || !normalizedText(candidate.city)
    || !safePositiveCents(candidate.expectedMonthlyCents)
    || (candidate.currentMonthlyCents !== undefined && !safePositiveCents(candidate.currentMonthlyCents))
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_CANDIDATE_INVALID");
  }
}

function assertBand(band: SalaryBandProjection): asserts band is PublishedOfferBand {
  if (
    !normalizedText(band.id)
    || !normalizedText(band.frameworkId)
    || typeof band.frameworkVersion !== "number"
    || !Number.isSafeInteger(band.frameworkVersion)
    || band.frameworkVersion < 1
    || band.payPeriod !== "monthly"
    || !safePositiveCents(band.minimumCents)
    || !safePositiveCents(band.midpointCents)
    || !safePositiveCents(band.maximumCents)
    || band.minimumCents > band.midpointCents
    || band.midpointCents > band.maximumCents
    || band.minimumCents === band.maximumCents
    || !/^[A-Z]{3}$/u.test(normalizedText(band.currency).toLocaleUpperCase("en-US"))
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_BAND_INVALID");
  }
}

function assertMarket(input: OfferPricingInput["market"]) {
  if (
    !safePositiveCents(input.p25Cents)
    || !safePositiveCents(input.p50Cents)
    || !safePositiveCents(input.p75Cents)
    || input.p25Cents > input.p50Cents
    || input.p50Cents > input.p75Cents
    || !/^[A-Z]{3}$/u.test(normalizedText(input.currency).toLocaleUpperCase("en-US"))
    || !isIsoDate(normalizedText(input.asOfDate, 10))
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_MARKET_INVALID");
  }
}

function assertInternal(input: OfferPricingInput["internal"]) {
  if (
    !Number.isSafeInteger(input.count)
    || input.count < 0
    || !/^[A-Z]{3}$/u.test(normalizedText(input.currency).toLocaleUpperCase("en-US"))
    || !isIsoDate(normalizedText(input.asOfDate, 10))
    || (input.p50Cents !== null && !safePositiveCents(input.p50Cents))
    || (input.count >= 10 && input.p50Cents === null)
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_INTERNAL_INVALID");
  }
}

function clippedMedian(values: readonly number[], low: number, high: number) {
  const middle = Math.round(percentile(values, 0.5));
  return Math.min(high, Math.max(low, middle));
}

export function buildOfferAnchors(input: OfferPricingInput): OfferAnchorResult {
  assertCandidate(input.candidate);
  assertBand(input.band);
  assertMarket(input.market);
  assertInternal(input.internal);
  if (!Number.isFinite(input.inversionThreshold) || input.inversionThreshold < 1 || input.inversionThreshold > 3) {
    throw compensationDomainError("COMPENSATION_OFFER_INVERSION_THRESHOLD_INVALID");
  }
  const currency = input.band.currency.trim().toLocaleUpperCase("en-US");
  if (
    input.market.currency.trim().toLocaleUpperCase("en-US") !== currency
    || input.internal.currency.trim().toLocaleUpperCase("en-US") !== currency
  ) {
    throw compensationDomainError("COMPENSATION_CURRENCY_CONFLICT");
  }

  if (
    input.market.p25Cents > input.band.maximumCents
    || input.market.p75Cents < input.band.minimumCents
  ) {
    throw compensationDomainError("COMPENSATION_OFFER_ANCHOR_INTERSECTION_INVALID", {
      publicMessage: "职级带宽与市场区间没有有效交集，不能生成 Offer 建议。",
    });
  }

  const reliableInternal = input.internal.count >= 10 && input.internal.p50Cents !== null;
  const conservativeEvidence = reliableInternal
    ? Math.min(input.market.p25Cents, input.internal.p50Cents!)
    : input.market.p25Cents;
  const progressiveEvidence = reliableInternal
    ? Math.max(input.market.p75Cents, input.internal.p50Cents!)
    : input.market.p75Cents;
  const offerLowCents = Math.max(input.band.minimumCents, conservativeEvidence);
  const offerHighCents = Math.min(input.band.maximumCents, progressiveEvidence);
  if (offerLowCents > offerHighCents) {
    throw compensationDomainError("COMPENSATION_OFFER_ANCHOR_INTERSECTION_INVALID", {
      publicMessage: "职级带宽与市场区间没有有效交集，不能生成 Offer 建议。",
    });
  }
  const midpointEvidence = [input.band.midpointCents, input.market.p50Cents];
  if (reliableInternal) midpointEvidence.push(input.internal.p50Cents!);
  const offerMidCents = clippedMedian(midpointEvidence, offerLowCents, offerHighCents);
  const limitations = reliableInternal ? [] : ["internal_sample_below_10"];
  const inversionReview = reliableInternal
    && offerMidCents > input.internal.p50Cents! * input.inversionThreshold;
  const questionsToConfirm: string[] = [];
  if (!reliableInternal) {
    questionsToConfirm.push("同部门同职级有效样本少于 10 人，内部 P50 仅作限制说明。");
  }
  if (inversionReview) {
    questionsToConfirm.push("标准档高于内部 P50 倒挂阈值，请复核内部一致性与例外依据。");
  }
  if (
    input.candidate.expectedMonthlyCents < offerLowCents
    || input.candidate.expectedMonthlyCents > offerHighCents
  ) {
    questionsToConfirm.push("候选人期望月薪位于建议三档区间之外，请确认薪酬构成和谈判边界。");
  }

  return {
    offerLowCents,
    offerMidCents,
    offerHighCents,
    hardMinimumCents: input.band.minimumCents,
    hardMaximumCents: input.band.maximumCents,
    expectedBandPosition: rangePenetration(
      input.candidate.expectedMonthlyCents,
      input.band.minimumCents,
      input.band.maximumCents,
    ),
    expectedMarketRatio: input.candidate.expectedMonthlyCents / input.market.p50Cents,
    currentBandPosition: input.candidate.currentMonthlyCents === undefined
      ? null
      : rangePenetration(
          input.candidate.currentMonthlyCents,
          input.band.minimumCents,
          input.band.maximumCents,
        ),
    inversionReview,
    limitations,
    questionsToConfirm,
    evidence: {
      bandFrameworkId: input.band.frameworkId,
      bandFrameworkVersion: input.band.frameworkVersion,
      marketAsOfDate: input.market.asOfDate,
      internalAsOfDate: input.internal.asOfDate,
      internalCount: input.internal.count,
    },
    meta: {
      algorithmVersion: OFFER_PRICING_ALGORITHM_VERSION,
      includedCount: reliableInternal ? 3 : 2,
      excludedCount: reliableInternal ? 0 : 1,
      exclusionReasons: reliableInternal ? {} : { internal_sample_below_10: 1 },
    },
  };
}

function boundedStrings(value: unknown, maximumItems: number, maximumLength: number) {
  return Array.isArray(value)
    ? value.slice(0, maximumItems).map((item) => normalizedText(item, maximumLength)).filter(Boolean)
    : [];
}

export function validateOfferExplanation(
  anchors: Pick<OfferAnchorResult, "offerLowCents" | "offerMidCents" | "offerHighCents">,
  model: OfferExplanationInput,
): ValidatedOfferExplanation {
  const numericKeys = ["offerLowCents", "offerMidCents", "offerHighCents"] as const;
  const modelNumbersIgnored = numericKeys.some((key) => (
    model[key] !== undefined && model[key] !== anchors[key]
  ));
  return {
    anchors: {
      offerLowCents: anchors.offerLowCents,
      offerMidCents: anchors.offerMidCents,
      offerHighCents: anchors.offerHighCents,
    },
    explanation: normalizedText(model.explanation, 4_000),
    negotiationPoints: boundedStrings(model.negotiationPoints, 6, 400),
    questionsToConfirm: boundedStrings(model.questionsToConfirm, 6, 400),
    modelNumbersIgnored,
  };
}
