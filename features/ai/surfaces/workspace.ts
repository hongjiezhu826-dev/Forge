import { env } from "cloudflare:workers";
import { AiApplyVersionConflictError } from "../errors";
import { getAiApplyReceiptContext } from "../runRepository";
import type { AiApplyReceipt, AiRunView } from "../runTypes";
import { AiSurfaceHandlerUnavailableError, isRecord, type AiApplyInspection, type AiApplyResult, type AiExecutor, type AiSurfaceHandler } from "./shared";

const APPLY_TARGET_TYPES = {
  quickstart: "quickstart-starter-artifact",
  rookie: "rookie-project-material",
  workbench: "workbench-judgment-graph",
  "project-partner": "project-partner-draft",
} as const;

export function deriveGenericAiApplySnapshot(run: AiRunView) {
  const output = isRecord(run.outputSnapshot) ? run.outputSnapshot : null;
  if (!output) throw new AiApplyVersionConflictError("AI output is not available for apply");
  if (run.surface === "quickstart") {
    const artifact = output.tool ?? output.thinking;
    if (!artifact) throw new AiApplyVersionConflictError("Quickstart output is incomplete");
    return { artifact, source: "quickstart" as const };
  }
  if (run.surface === "rookie") {
    if (!output.result) throw new AiApplyVersionConflictError("Rookie output is incomplete");
    return { projectMaterial: output.result, source: "rookie" as const };
  }
  if (run.surface === "workbench") {
    if (!output.analysis) throw new AiApplyVersionConflictError("Workbench output is incomplete");
    return { judgmentGraph: output.analysis, source: "workbench" as const };
  }
  if (run.surface === "project-partner") {
    const draft = output.result ?? output.deliveryPlan ?? output.onboardingResult;
    if (!draft) throw new AiApplyVersionConflictError("Project Partner output is incomplete");
    return { draft, source: "project-partner" as const };
  }
  throw new AiSurfaceHandlerUnavailableError(run.surface);
}

async function receiptRun(receipt: AiApplyReceipt) {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) throw new Error("AI_APPLY_DATABASE_UNAVAILABLE");
  const context = await getAiApplyReceiptContext(database, receipt);
  receipt = context.receipt;
  const run = context.run;
  if (!run || run.runKey !== receipt.runKey || run.surface !== receipt.surface) {
    throw new AiApplyVersionConflictError("AI apply run changed");
  }
  const expectedTarget = APPLY_TARGET_TYPES[run.surface as keyof typeof APPLY_TARGET_TYPES];
  if (!expectedTarget || receipt.targetType !== expectedTarget) {
    throw new AiApplyVersionConflictError("AI apply target type changed");
  }
  return run;
}

async function applyGenericSurface(receipt: AiApplyReceipt): Promise<AiApplyResult> {
  const run = await receiptRun(receipt);
  return {
    afterSnapshot: deriveGenericAiApplySnapshot(run),
    auditId: `ai-apply:${receipt.id}`,
    targetVersionAfter: receipt.targetVersionBefore + 1,
  };
}

async function correctGenericSurface(receipt: AiApplyReceipt, correction: unknown): Promise<AiApplyResult> {
  await receiptRun(receipt);
  if (!isRecord(correction)) throw new AiApplyVersionConflictError("AI correction is invalid");
  return {
    afterSnapshot: correction,
    auditId: `ai-correction:${receipt.id}`,
    targetVersionAfter: receipt.targetVersionBefore + 1,
  };
}

async function inspectClientFinalizedApply(): Promise<AiApplyInspection> {
  return { state: "before" };
}

export function genericProviderHandler(executeProvider: AiExecutor): AiSurfaceHandler {
  return {
    apply: applyGenericSurface,
    correct: correctGenericSurface,
    execute: executeProvider,
    inspectApply: inspectClientFinalizedApply,
  };
}
