import { compensationDomainError } from "./validation";

function finiteValues(values: readonly number[]) {
  return values.filter(Number.isFinite);
}

export function percentile(values: readonly number[], p: number) {
  if (!Number.isFinite(p) || p < 0 || p > 1) {
    throw compensationDomainError("COMPENSATION_PERCENTILE_INVALID");
  }
  const sorted = finiteValues(values).slice().sort((left, right) => left - right);
  if (!sorted.length) throw compensationDomainError("COMPENSATION_SAMPLE_EMPTY");
  if (sorted.length === 1) return sorted[0];
  const h = (sorted.length - 1) * p;
  const lower = Math.floor(h);
  const upper = Math.ceil(h);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (h - lower);
}

export type DistributionSummary = {
  excludedCount: number;
  includedCount: number;
  maximum: number;
  mean: number;
  minimum: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  standardDeviation: number;
  sum: number;
};

export function summarizeDistribution(values: readonly number[]): DistributionSummary {
  const included = finiteValues(values);
  if (!included.length) throw compensationDomainError("COMPENSATION_SAMPLE_EMPTY");
  const sum = included.reduce((total, value) => total + value, 0);
  if (!Number.isFinite(sum)) throw compensationDomainError("COMPENSATION_SAMPLE_INVALID");
  const mean = sum / included.length;
  const variance = included.reduce((total, value) => (
    total + (value - mean) ** 2
  ), 0) / included.length;
  return {
    includedCount: included.length,
    excludedCount: values.length - included.length,
    sum,
    minimum: Math.min(...included),
    maximum: Math.max(...included),
    mean,
    standardDeviation: Math.sqrt(variance),
    p10: percentile(included, 0.1),
    p25: percentile(included, 0.25),
    p50: percentile(included, 0.5),
    p75: percentile(included, 0.75),
    p90: percentile(included, 0.9),
  };
}
