import { contextTimeoutMs, longContextBody } from "../../../lib/ai/longContext.mjs";
import type { AiApplyReceipt, AiRunView } from "../runTypes";

export const AI_EXECUTABLE_SURFACES = [
  'feishu-meeting-actions',
  "feishu-assistant",
  "project-deliverable-lens",
  "project-stakeholder-strategy",
  "quickstart",
  "rookie",
  "workbench",
  "project-partner",
  "recruitment",
  "recruitment-mail",
  "qualification",
] as const;

export type AiExecutableSurface = typeof AI_EXECUTABLE_SURFACES[number];

export type AiApplyResult = Readonly<{
  afterSnapshot: unknown;
  auditId: string;
  targetVersionAfter: number;
}>;

export type AiApplyInspection =
  | Readonly<{ state: "before" | "diverged" }>
  | (AiApplyResult & Readonly<{ state: "applied" }>);

export type AiExecutor = (
  run: AiRunView,
  signal: AbortSignal,
  progress: (phase: string, percent: number) => Promise<void>,
) => Promise<unknown>;

export type AiDeliveryHandler = (run: AiRunView) => Promise<void>;
export type AiCompletionHandler = (run: AiRunView, leaseToken: string, completedAt: string) => Promise<void>;
export type AiTerminalHandler = (
  run: AiRunView,
  status: "canceled" | "failed",
  leaseToken: string,
  completedAt: string,
  error: AiRunView["error"],
) => Promise<"canceled" | "failed">;

export type AiApplyHandler = (receipt: AiApplyReceipt) => Promise<AiApplyResult>;
export type AiApplyInspector = (receipt: AiApplyReceipt) => Promise<AiApplyInspection>;
export type AiCorrectionHandler = (receipt: AiApplyReceipt, correction: unknown) => Promise<AiApplyResult>;

export type AiSurfaceHandler = Readonly<{
  apply?: AiApplyHandler;
  complete?: AiCompletionHandler;
  correct?: AiCorrectionHandler;
  deliver?: AiDeliveryHandler;
  execute: AiExecutor;
  inspectApply?: AiApplyInspector;
  terminate?: AiTerminalHandler;
}>;

export type AiSurfaceHandlerRegistry = Readonly<Record<AiExecutableSurface, AiSurfaceHandler>>;

export class AiSurfaceHandlerUnavailableError extends Error {
  constructor(readonly surface: string) {
    super(`AI surface handler is not registered: ${surface}`);
    this.name = "AiSurfaceHandlerUnavailableError";
  }
}

export const AI_PROVIDER_OUTPUT_KINDS = [
  "feishu-assistant-answer",
  'feishu-meeting-actions-draft',
  "deliverable-comment-checks",
  "stakeholder-strategy",
  "project-partner-delivery-plan",
  "project-partner-onboarding",
  "project-partner-suggestion",
  "quickstart-compile",
  "quickstart-think",
  "qualification-standard",
  "qualification-profile",
  "qualification-review",
  "qualification-idp",
  "recruitment-mail-resume-match",
  "recruitment-job-extraction",
  "recruitment-candidate-profile",
  "recruitment-application-match",
  "recruitment-interview-transcript",
  "compensation-payroll-explanation",
  "compensation-offer-explanation",
  "rookie-coach",
  "workbench-analysis",
  "performance-candidate",
] as const;

export type AiProviderOutputKind = typeof AI_PROVIDER_OUTPUT_KINDS[number];

export type AiProviderInput = Readonly<{
  contract: "forge-ai-provider/v1";
  metadata: unknown;
  outputKind: AiProviderOutputKind;
  payload: unknown;
  providerBody: Record<string, unknown>;
  timeoutMs: number;
}>;

export class AiProviderExecutionError extends Error {
  constructor(
    readonly code: "AI_PROVIDER_ACCESS_REVOKED" | "AI_PROVIDER_INVALID_INPUT" | "AI_PROVIDER_NOT_CONFIGURED" | "AI_PROVIDER_RESPONSE_INVALID" | "AI_PROVIDER_UNAVAILABLE",
    readonly safeReason: string,
    readonly diagnostics?: Readonly<Record<string, boolean | number | string>>,
  ) {
    super(safeReason);
    this.name = "AiProviderExecutionError";
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createAiProviderInput(input: Omit<AiProviderInput, "contract">): AiProviderInput {
  if (!AI_PROVIDER_OUTPUT_KINDS.includes(input.outputKind)
    || !isRecord(input.providerBody)
    || !Array.isArray(input.providerBody.messages)
    || typeof input.providerBody.model !== "string"
    || !Number.isFinite(input.timeoutMs)) {
    throw new AiProviderExecutionError("AI_PROVIDER_INVALID_INPUT", "AI 执行请求缺少必要的服务端配置。");
  }
  return {
    contract: "forge-ai-provider/v1",
    metadata: input.metadata,
    outputKind: input.outputKind,
    payload: input.payload,
    providerBody: longContextBody(input.providerBody),
    timeoutMs: contextTimeoutMs(input.providerBody,Math.max(30_000, Math.min(180_000, Math.trunc(input.timeoutMs)))),
  };
}

export function providerInput(value: unknown): AiProviderInput {
  const candidate = isRecord(value) && isRecord(value.data) ? value.data : value;
  if (!isRecord(candidate)
    || candidate.contract !== "forge-ai-provider/v1"
    || !AI_PROVIDER_OUTPUT_KINDS.includes(candidate.outputKind as AiProviderOutputKind)
    || !isRecord(candidate.providerBody)
    || !Array.isArray(candidate.providerBody.messages)
    || typeof candidate.providerBody.model !== "string"
    || typeof candidate.timeoutMs !== "number") {
    throw new AiProviderExecutionError("AI_PROVIDER_INVALID_INPUT", "AI 运行输入已保留，但服务端执行契约无法读取。");
  }
  return candidate as unknown as AiProviderInput;
}

export function providerResponseInvalid(
  reason = "AI 服务没有返回可复核的完整结果；原始输入与证据已保留。",
  diagnostics?: Readonly<Record<string, boolean | number | string>>,
) {
  return new AiProviderExecutionError("AI_PROVIDER_RESPONSE_INVALID", reason, diagnostics);
}

export function json(value: unknown) {
  return JSON.stringify(value ?? {});
}
