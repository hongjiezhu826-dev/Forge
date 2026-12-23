import type { MoneyContext } from "./types";
import { percentile } from "./descriptive";
import {
  encodeCategorical,
  olsRegression,
  type OlsResult,
} from "./regression";
import { assertSafeCents, compensationDomainError } from "./validation";

export type CompensationBand = {
  maximumCents: number;
  midpointCents: number;
  minimumCents: number;
};

export type CompaRatioThresholds = {
  high: number;
  low: number;
};

export type SalaryBandAssessment = {
  penetration: number;
  ratio: number;
  state: "below" | "within" | "above";
};

export function compaRatio(salaryCents: number, midpointCents: number) {
  assertSafeCents(salaryCents, "COMPENSATION_SALARY_INVALID");
  assertSafeCents(midpointCents, "COMPENSATION_MIDPOINT_INVALID", { allowZero: false });
  return salaryCents / midpointCents;
}

export type CompaBandIndex = 0 | 1 | 2;

export function compaBandIndex(
  salaryCents: number,
  midpointCents: number,
): CompaBandIndex {
  const ratio = compaRatio(salaryCents, midpointCents);
  return ratio < 0.8 ? 0 : ratio < 1 ? 1 : 2;
}

export function rangePenetration(
  salaryCents: number,
  minimumCents: number,
  maximumCents: number,
) {
  assertSafeCents(salaryCents, "COMPENSATION_SALARY_INVALID");
  if (
    !Number.isSafeInteger(minimumCents)
    || !Number.isSafeInteger(maximumCents)
    || minimumCents < 0
    || maximumCents <= minimumCents
  ) {
    throw compensationDomainError("COMPENSATION_BAND_WIDTH_INVALID");
  }
  return (salaryCents - minimumCents) / (maximumCents - minimumCents);
}

function assertBand(band: CompensationBand) {
  if (
    !Number.isSafeInteger(band.minimumCents)
    || !Number.isSafeInteger(band.midpointCents)
    || !Number.isSafeInteger(band.maximumCents)
    || band.minimumCents < 0
    || band.midpointCents <= 0
    || band.minimumCents > band.midpointCents
    || band.midpointCents > band.maximumCents
    || band.maximumCents <= band.minimumCents
  ) {
    throw compensationDomainError("COMPENSATION_BAND_INVALID");
  }
}

function assertThresholds(thresholds: CompaRatioThresholds) {
  if (
    !Number.isFinite(thresholds.low)
    || !Number.isFinite(thresholds.high)
    || thresholds.low < 0
    || thresholds.high <= thresholds.low
  ) {
    throw compensationDomainError("COMPENSATION_CR_THRESHOLDS_INVALID");
  }
}

export function assessSalaryAgainstBand(
  salaryCents: number,
  band: CompensationBand,
  thresholds: CompaRatioThresholds,
): SalaryBandAssessment {
  assertBand(band);
  assertThresholds(thresholds);
  const ratio = compaRatio(salaryCents, band.midpointCents);
  return {
    ratio,
    penetration: rangePenetration(
      salaryCents,
      band.minimumCents,
      band.maximumCents,
    ),
    state: ratio < thresholds.low
      ? "below"
      : ratio > thresholds.high
        ? "above"
        : "within",
  };
}

export type SampleCompensationBand = CompensationBand & {
  excludedCount: number;
  includedCount: number;
  source: "sample";
};

export function bandFromData(salaryCents: readonly number[]): SampleCompensationBand {
  if (!salaryCents.length) throw compensationDomainError("COMPENSATION_SAMPLE_EMPTY");
  for (const value of salaryCents) assertSafeCents(value, "COMPENSATION_SALARY_INVALID");
  const valid = [...salaryCents];
  return {
    minimumCents: Math.round(percentile(valid, 0.1)),
    midpointCents: Math.round(percentile(valid, 0.5)),
    maximumCents: Math.round(percentile(valid, 0.9)),
    source: "sample",
    includedCount: valid.length,
    excludedCount: 0,
  };
}

export type CanonicalCompensationRow = {
  cashCents: number;
  currency: string;
  departmentId: string;
  employeeId: string;
  employeeVersion: number;
  gender?: string;
  gradeRowId: string;
  levelCode: string;
  tenureYears: number;
};

export type SalaryBandProjection = CompensationBand & {
  currency: string;
  frameworkId?: string;
  frameworkVersion?: number;
  gradeRowId: string;
  id: string;
  jobFamily?: string;
  levelCode: string;
  payPeriod: MoneyContext["payPeriod"];
  source: "published" | "confirmed-file" | "sample";
};

export type CompaRatioInput = {
  asOfDate: string;
  bands: SalaryBandProjection[];
  money: MoneyContext;
  optionalDimensions: string[];
  rows: CanonicalCompensationRow[];
  sampleBand?: boolean;
  thresholds: CompaRatioThresholds;
};

export type CompaRatioResultRow = {
  band: CompensationBand;
  bandSource: SalaryBandProjection["source"];
  compaRatio: number;
  departmentId: string;
  employeeId: string;
  gradeRowId: string;
  levelCode: string;
  rangePenetration: number;
  salaryCents: number;
  state: SalaryBandAssessment["state"];
};

export type CompaRatioResult = {
  regression: OlsResult | null;
  regressionLimitations: string[];
  rows: CompaRatioResultRow[];
  summary: {
    aboveCount: number;
    belowCount: number;
    medianCompaRatio: number;
    medianRangePenetration: number;
    withinCount: number;
  };
};

export type CompensationResultEnvelope<Result extends object> = Result & {
  meta: {
    algorithmVersion: "compa-ratio/v1";
    asOfDate: string;
    excludedCount: number;
    exclusionReasons: Record<string, number>;
    includedCount: number;
    money: MoneyContext;
  };
};

function incrementReason(reasons: Record<string, number>, reason: string) {
  reasons[reason] = (reasons[reason] ?? 0) + 1;
}

function rowBandKey(row: CanonicalCompensationRow) {
  return row.gradeRowId.trim() || row.levelCode.trim();
}

function sampleBandsForRows(
  rows: readonly CanonicalCompensationRow[],
  money: MoneyContext,
): SalaryBandProjection[] {
  const groups = new Map<string, CanonicalCompensationRow[]>();
  for (const row of rows) {
    const key = rowBandKey(row);
    if (!key || !Number.isFinite(row.cashCents) || row.cashCents < 0) continue;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const band = bandFromData(group.map((row) => row.cashCents));
    return {
      id: `sample:${key}`,
      gradeRowId: group[0].gradeRowId || key,
      levelCode: group[0].levelCode || key,
      minimumCents: band.minimumCents,
      midpointCents: band.midpointCents,
      maximumCents: band.maximumCents,
      currency: money.currency,
      payPeriod: money.payPeriod,
      source: "sample" as const,
    };
  });
}

function chooseBand(
  row: CanonicalCompensationRow,
  bands: readonly SalaryBandProjection[],
) {
  const byGradeRow = row.gradeRowId
    ? bands.filter((band) => band.gradeRowId === row.gradeRowId || band.id === row.gradeRowId)
    : [];
  const candidates = byGradeRow.length
    ? byGradeRow
    : bands.filter((band) => band.levelCode === row.levelCode);
  if (candidates.length > 1) {
    throw compensationDomainError("COMPENSATION_BAND_AMBIGUOUS");
  }
  return candidates[0];
}

function mostFrequent(values: readonly string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "zh-CN"))[0]?.[0] ?? "";
}

function buildRegression(
  rows: readonly CompaRatioResultRow[],
  sourceRows: ReadonlyMap<string, CanonicalCompensationRow>,
  money: MoneyContext,
) {
  const eligible = rows.flatMap((row) => {
    const source = sourceRows.get(row.employeeId);
    if (!source || !Number.isFinite(source.tenureYears) || source.tenureYears < 0 || row.salaryCents <= 0) return [];
    const annualCashCents = money.payPeriod === "monthly"
      ? row.salaryCents * 12
      : row.salaryCents;
    assertSafeCents(annualCashCents, "COMPENSATION_SALARY_INVALID", { allowZero: false });
    return [{ row, source, annualCashCents }];
  });
  if (eligible.length < 3) {
    return { regression: null, limitations: ["可回归样本不足，未生成 OLS 结果。"] };
  }
  const levels = eligible.map(({ row }) => row.levelCode || row.gradeRowId);
  const departments = eligible.map(({ row }) => row.departmentId);
  const levelEncoding = encodeCategorical(levels, "level", mostFrequent(levels));
  const departmentEncoding = encodeCategorical(
    departments,
    "department",
    mostFrequent(departments),
  );
  const matrix = eligible.map(({ source }, index) => [
    1,
    source.tenureYears,
    source.tenureYears ** 2,
    ...levelEncoding.matrix[index],
    ...departmentEncoding.matrix[index],
  ]);
  const columnNames = [
    "intercept",
    "tenure",
    "tenureSquared",
    ...levelEncoding.columnNames,
    ...departmentEncoding.columnNames,
  ];
  if (eligible.length <= columnNames.length) {
    return { regression: null, limitations: ["可回归样本不足，未生成 OLS 结果。"] };
  }
  try {
    const regression = olsRegression(
      eligible.map(({ annualCashCents }) => Math.log(annualCashCents / 100)),
      matrix,
      columnNames,
      {
        categoryGroupCounts: {
          ...Object.fromEntries(Object.entries(levelEncoding.groupCounts).map(([key, count]) => [`level:${key}`, count])),
          ...Object.fromEntries(Object.entries(departmentEncoding.groupCounts).map(([key, count]) => [`department:${key}`, count])),
        },
      },
    );
    return { regression, limitations: regression.limitations };
  } catch {
    return { regression: null, limitations: ["设计矩阵无法稳定求解，未生成 OLS 结果。"] };
  }
}

export function runCompaRatio(
  input: CompaRatioInput,
): CompensationResultEnvelope<CompaRatioResult> {
  if (input.asOfDate !== input.money.asOfDate) {
    throw compensationDomainError("COMPENSATION_AS_OF_DATE_CONFLICT");
  }
  if (!input.rows.length) throw compensationDomainError("COMPENSATION_EMPLOYEE_SELECTION_INVALID");
  const ids = input.rows.map((row) => row.employeeId);
  if (ids.some((id) => !id.trim()) || new Set(ids).size !== ids.length) {
    throw compensationDomainError("COMPENSATION_EMPLOYEE_SELECTION_INVALID");
  }
  if (input.rows.some((row) => row.currency.trim().toLocaleUpperCase("en-US") !== input.money.currency)) {
    throw compensationDomainError("COMPENSATION_CURRENCY_CONFLICT");
  }
  for (const row of input.rows) assertSafeCents(row.cashCents, "COMPENSATION_SALARY_INVALID");
  for (const band of input.bands) assertBand(band);
  assertThresholds(input.thresholds);
  const effectiveBands = input.bands.length
    ? input.bands
    : input.sampleBand
      ? sampleBandsForRows(input.rows, input.money)
      : [];
  if (!effectiveBands.length) throw compensationDomainError("COMPENSATION_BAND_REQUIRED");

  const resultRows: CompaRatioResultRow[] = [];
  const exclusionReasons: Record<string, number> = {};
  for (const row of input.rows) {
    const band = chooseBand(row, effectiveBands);
    if (!band) {
      incrementReason(exclusionReasons, "band_unavailable");
      continue;
    }
    if (band.currency !== input.money.currency || band.payPeriod !== input.money.payPeriod) {
      throw compensationDomainError("COMPENSATION_BAND_MONEY_CONTEXT_CONFLICT");
    }
    const assessment = assessSalaryAgainstBand(row.cashCents, band, input.thresholds);
    resultRows.push({
      employeeId: row.employeeId,
      departmentId: row.departmentId,
      levelCode: row.levelCode,
      gradeRowId: row.gradeRowId,
      salaryCents: row.cashCents,
      band: {
        minimumCents: band.minimumCents,
        midpointCents: band.midpointCents,
        maximumCents: band.maximumCents,
      },
      bandSource: band.source,
      compaRatio: assessment.ratio,
      rangePenetration: assessment.penetration,
      state: assessment.state,
    });
  }
  if (!resultRows.length) throw compensationDomainError("COMPENSATION_SAMPLE_EMPTY");

  const regression = buildRegression(
    resultRows,
    new Map(input.rows.map((row) => [row.employeeId, row])),
    input.money,
  );
  return {
    meta: {
      algorithmVersion: "compa-ratio/v1",
      asOfDate: input.asOfDate,
      money: input.money,
      includedCount: resultRows.length,
      excludedCount: input.rows.length - resultRows.length,
      exclusionReasons,
    },
    summary: {
      medianCompaRatio: percentile(resultRows.map((row) => row.compaRatio), 0.5),
      medianRangePenetration: percentile(resultRows.map((row) => row.rangePenetration), 0.5),
      belowCount: resultRows.filter((row) => row.state === "below").length,
      withinCount: resultRows.filter((row) => row.state === "within").length,
      aboveCount: resultRows.filter((row) => row.state === "above").length,
    },
    rows: resultRows,
    regression: regression.regression,
    regressionLimitations: regression.limitations,
  };
}
