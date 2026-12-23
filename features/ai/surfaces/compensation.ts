import { validateOfferExplanation, type OfferAnchorResult } from "../../../lib/compensation/offerPricing";
import { isRecord, type AiProviderOutputKind } from "./shared";

export type CompensationProviderMetadata = Readonly<{
  analysisType: "offer_pricing" | "payroll_audit";
  allowedEvidenceCodes: readonly string[];
  anchors?: Pick<OfferAnchorResult, "offerHighCents" | "offerLowCents" | "offerMidCents">;
  archiveId: string;
  contract: "compensation-ai-metadata/v1";
}>;

export type CompensationAiAction = Readonly<{
  action: string;
  evidenceCodes: readonly string[];
  ownerRole: "compensation_performance" | "finance" | "hrvp";
  priority: "high" | "low" | "medium";
}>;

export type CompensationPayrollExplanation = Readonly<{
  actions: readonly CompensationAiAction[];
  limitations: readonly string[];
  schemaVersion: "compensation-ai/v1";
  summary: string;
}>;

export type CompensationOfferExplanation = CompensationPayrollExplanation & Readonly<{
  anchors: Pick<OfferAnchorResult, "offerHighCents" | "offerLowCents" | "offerMidCents">;
  explanation: string;
  modelNumbersIgnored: boolean;
  negotiationPoints: readonly string[];
  questionsToConfirm: readonly string[];
}>;

function invalidCompensationOutput(issue: string): never {
  throw Object.assign(new Error("AI_PROVIDER_RESPONSE_INVALID"), {
    issues: [issue],
    name: "AiProviderOutputValidationError",
  });
}

function boundedCompensationText(value: unknown, maximum: number, issue: string) {
  if (typeof value !== "string") return invalidCompensationOutput(issue);
  const normalized = value.trim().normalize("NFKC");
  if (!normalized || normalized.length > maximum) return invalidCompensationOutput(issue);
  return normalized
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[已隐去邮箱]")
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/gu, "[已隐去手机号]")
    .replace(/(?<!\d)\d{17}[\dXx](?!\d)/gu, "[已隐去证件号]")
    .replace(/(?<!\d)\d{16,19}(?!\d)/gu, "[已隐去账号]");
}

function optionalCompensationTexts(value: unknown, maximumItems: number, maximumLength: number, issue: string) {
  if (!Array.isArray(value) || value.length > maximumItems) return invalidCompensationOutput(issue);
  return value.map((item) => boundedCompensationText(item, maximumLength, issue));
}

const OFFER_MONETARY_CLAIM = /(?:[¥￥$€£]\s*[\d,.]+|(?<![-\d])\d{4,}(?![-/\d]|年)|[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟]+\s*(?:元|块|人民币|美元|万)|(?:\d+|[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟]+)\s*倍|(?:[a-z]+[\s-]+){1,5}(?:cny|rmb|usd)|\d[\d,.]*\s*(?:元|万元|人民币|cny|rmb|usd|美元|月薪|年薪|薪酬|工资|金额|分))/iu;

function safeOfferNarrative(value: string) {
  return OFFER_MONETARY_CLAIM.test(value)
    ? "金额表述已移除;请以系统锁定的确定性锚点为准。"
    : value;
}

function compensationMetadata(value: unknown, kind: AiProviderOutputKind): CompensationProviderMetadata {
  if (!isRecord(value)
    || value.contract !== "compensation-ai-metadata/v1"
    || typeof value.archiveId !== "string"
    || !value.archiveId.trim()
    || !Array.isArray(value.allowedEvidenceCodes)
    || value.allowedEvidenceCodes.length < 1
    || value.allowedEvidenceCodes.length > 80
    || value.allowedEvidenceCodes.some((code) => typeof code !== "string" || !/^[A-Z][A-Z0-9._:-]{0,39}$/u.test(code))) {
    return invalidCompensationOutput("metadata:contract");
  }
  const expectedType = kind === "compensation-offer-explanation" ? "offer_pricing" : "payroll_audit";
  if (value.analysisType !== expectedType) return invalidCompensationOutput("metadata:analysisType");
  if (expectedType === "offer_pricing") {
    const anchors = isRecord(value.anchors) ? value.anchors : null;
    if (!anchors
      || !Number.isSafeInteger(anchors.offerLowCents)
      || !Number.isSafeInteger(anchors.offerMidCents)
      || !Number.isSafeInteger(anchors.offerHighCents)
      || Number(anchors.offerLowCents) <= 0
      || Number(anchors.offerLowCents) > Number(anchors.offerMidCents)
      || Number(anchors.offerMidCents) > Number(anchors.offerHighCents)) {
      return invalidCompensationOutput("metadata:anchors");
    }
  }
  return value as unknown as CompensationProviderMetadata;
}

function compensationActions(value: unknown, allowedEvidenceCodes: readonly string[]) {
  if (!Array.isArray(value) || value.length < 3 || value.length > 6) {
    return invalidCompensationOutput("actions:3-6");
  }
  const allowed = new Set(allowedEvidenceCodes);
  return value.map((item) => {
    if (!isRecord(item)
      || !["high", "medium", "low"].includes(String(item.priority))
      || !["compensation_performance", "finance", "hrvp"].includes(String(item.ownerRole))
      || !Array.isArray(item.evidenceCodes)
      || item.evidenceCodes.length < 1
      || item.evidenceCodes.length > 8
      || item.evidenceCodes.some((code) => typeof code !== "string" || !allowed.has(code))
      || new Set(item.evidenceCodes).size !== item.evidenceCodes.length) {
      return invalidCompensationOutput("actions:evidence");
    }
    return {
      action: boundedCompensationText(item.action, 400, "actions:action"),
      evidenceCodes: item.evidenceCodes as string[],
      ownerRole: item.ownerRole as CompensationAiAction["ownerRole"],
      priority: item.priority as CompensationAiAction["priority"],
    } satisfies CompensationAiAction;
  });
}

export function parseCompensationProviderOutput(
  kind: "compensation-offer-explanation" | "compensation-payroll-explanation",
  content: string,
  metadataValue: unknown,
): CompensationOfferExplanation | CompensationPayrollExplanation {
  const metadata = compensationMetadata(metadataValue, kind);
  let value: unknown;
  try {
    value = JSON.parse(content.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, ""));
  } catch {
    return invalidCompensationOutput("response:json");
  }
  if (!isRecord(value) || value.schemaVersion !== "compensation-ai/v1") {
    return invalidCompensationOutput("schemaVersion:compensation-ai-v1");
  }
  const common = {
    actions: compensationActions(value.actions, metadata.allowedEvidenceCodes),
    limitations: optionalCompensationTexts(value.limitations, 8, 400, "limitations:bounded"),
    schemaVersion: "compensation-ai/v1" as const,
    summary: boundedCompensationText(value.summary, 4_000, "summary:bounded"),
  };
  if (kind === "compensation-payroll-explanation") return common;

  const summary = safeOfferNarrative(common.summary);
  const actions = common.actions.map((item) => ({
    ...item,
    action: safeOfferNarrative(item.action),
  }));
  const limitations = common.limitations.map((item) => safeOfferNarrative(item));
  const explanation = safeOfferNarrative(
    boundedCompensationText(value.explanation, 4_000, "explanation:bounded"),
  );
  const negotiationPoints = optionalCompensationTexts(value.negotiationPoints, 6, 400, "negotiationPoints:bounded")
    .map((item) => safeOfferNarrative(item));
  const questionsToConfirm = optionalCompensationTexts(value.questionsToConfirm, 6, 400, "questionsToConfirm:bounded")
    .map((item) => safeOfferNarrative(item));
  const validated = validateOfferExplanation(metadata.anchors!, {
    explanation,
    negotiationPoints,
    offerHighCents: value.offerHighCents,
    offerLowCents: value.offerLowCents,
    offerMidCents: value.offerMidCents,
    questionsToConfirm,
  });
  return {
    ...common,
    actions,
    limitations,
    summary,
    ...validated,
  };
}
