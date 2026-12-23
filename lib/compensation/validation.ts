import { DomainError } from "../server/httpErrors";
import { compensationMessage } from "./feedback";

import type {
  CompensationAnalysisType,
  CompensationFileKind,
  MoneyContext,
} from "./types";

const ANALYSIS_TYPES = new Set<CompensationAnalysisType>([
  "payroll_audit",
  "compa_ratio",
  "market_fit",
  "merit_matrix",
  "offer_pricing",
]);

const FILE_KINDS = new Set<CompensationFileKind>([
  "payroll",
  "correction",
  "history",
  "framework",
  "evidence",
  "market",
  "snapshot",
  "result",
]);

export function compensationDomainError(
  code: `COMPENSATION_${string}`,
  options: { status?: number; publicMessage?: string } = {},
) {
  const error = new DomainError({
    code,
    status: options.status ?? 400,
    publicMessage: options.publicMessage ?? compensationMessage(code) ?? "薪酬参数无效，请检查后重试。",
    reasonCode: code.toLocaleLowerCase("en-US"),
  });
  error.message = code;
  return error;
}

export type CompensationMoneyUnit = "yuan" | "cents";

type SafeCentsOptions = Readonly<{
  allowNegative?: boolean;
  allowZero?: boolean;
}>;

export function assertSafeCents(
  value: number,
  code: `COMPENSATION_${string}`,
  options: SafeCentsOptions = {},
) {
  if (
    !Number.isSafeInteger(value)
    || (options.allowNegative !== true && value < 0)
    || (options.allowZero === false && value === 0)
  ) {
    throw compensationDomainError(code);
  }
  return value;
}

export function moneyAmountToCents(
  value: number,
  unit: CompensationMoneyUnit,
  code: `COMPENSATION_${string}` = "COMPENSATION_MONEY_AMOUNT_INVALID",
) {
  if (!Number.isFinite(value)) throw compensationDomainError(code);
  if (unit === "cents") return assertSafeCents(value, code, { allowNegative: true });
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-7 || !Number.isSafeInteger(rounded)) {
    throw compensationDomainError(code);
  }
  return rounded;
}

export function sumSafeCents(
  values: readonly number[],
  code: `COMPENSATION_${string}`,
  options: SafeCentsOptions = { allowNegative: true },
) {
  let total = 0;
  for (const value of values) {
    assertSafeCents(value, code, options);
    total += value;
    assertSafeCents(total, code, options);
  }
  return total;
}

export function parseNewAnalysisType(value: unknown): CompensationAnalysisType {
  if (typeof value === "string" && ANALYSIS_TYPES.has(value as CompensationAnalysisType)) {
    return value as CompensationAnalysisType;
  }
  throw compensationDomainError("COMPENSATION_ANALYSIS_TYPE_INVALID");
}

export function parseCompensationFileKind(value: unknown): CompensationFileKind {
  if (typeof value === "string" && FILE_KINDS.has(value as CompensationFileKind)) {
    return value as CompensationFileKind;
  }
  throw compensationDomainError("COMPENSATION_FILE_KIND_INVALID");
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function assertMoneyContext(value: unknown): MoneyContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw compensationDomainError("COMPENSATION_MONEY_CONTEXT_INVALID");
  }
  const input = value as Record<string, unknown>;
  const currency = typeof input.currency === "string"
    ? input.currency.trim().toLocaleUpperCase("en-US")
    : "";
  const payPeriod = input.payPeriod;
  const sourceUnit = input.sourceUnit;
  const asOfDate = typeof input.asOfDate === "string" ? input.asOfDate.trim() : "";

  if (
    !/^[A-Z]{3}$/u.test(currency)
    || (payPeriod !== "monthly" && payPeriod !== "annual")
    || (sourceUnit !== "yuan" && sourceUnit !== "cents")
    || !isIsoDate(asOfDate)
  ) {
    throw compensationDomainError("COMPENSATION_MONEY_CONTEXT_INVALID");
  }

  return { currency, payPeriod, sourceUnit, asOfDate };
}
