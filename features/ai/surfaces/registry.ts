import { env } from "cloudflare:workers";
import { createMeetingActionSurface, parseMeetingActionProviderOutput } from "../meetingActionSurface";
import { parseAssistantAnswer } from "../../../lib/feishu/assistantAnswer";
import type { AssistantSourceRef } from "../../../lib/feishu/assistantContracts";
import { parseWorkbenchProviderOutput } from "../../../app/api/forge-ai/route";
import { parseRookieProviderOutput } from "../../../app/api/forge-rookie/route";
import { parseQuickstartProviderOutput } from "../../../app/api/forge-thinker/route";
import { parseProjectPartnerProviderOutput } from "../../../app/api/project-hubs/forge/route";
import { parseQualificationProviderOutput } from "../../../app/api/qualification/generate/route";
import { parseRecruitmentProviderOutput } from "../../../app/api/recruitment-os/route";
import { completeComparisonRun, terminateComparisonRun } from "../../../db/projectDeliverableComparisons";
import { completeStakeholderStrategyRun, terminateStakeholderStrategyRun } from "../../../db/projectStakeholderStrategyExecution";
import { validateComparisonInput, validateComparisonResults } from "../../../lib/projects/diff/comparison-ai";
import { parseStakeholderStrategyResult } from "../../../lib/projects/stakeholders/strategy";
import type { AiRunView } from "../runTypes";
import { parseCompensationProviderOutput } from "./compensation";
import { parsePerformanceProviderOutput } from "./performance";
import { createProviderExecutor } from "./providerExecution";
import { qualificationProviderHandler } from "./qualification";
import { recruitmentMailProviderHandler, recruitmentProviderHandler } from "./recruitment";
import {
  AI_EXECUTABLE_SURFACES,
  AiProviderExecutionError,
  isRecord,
  providerResponseInvalid,
  type AiExecutableSurface,
  type AiProviderInput,
  type AiSurfaceHandlerRegistry,
} from "./shared";
import { genericProviderHandler } from "./workspace";

export const AI_PROVIDER_OUTPUT_PARSERS = Object.freeze({
  compensation: parseCompensationProviderOutput,
  projectPartner: parseProjectPartnerProviderOutput,
  qualification: parseQualificationProviderOutput,
  quickstart: parseQuickstartProviderOutput,
  recruitment: parseRecruitmentProviderOutput,
  rookie: parseRookieProviderOutput,
  workbench: parseWorkbenchProviderOutput,
});

function parseJson(content: string) {
  try {
    return JSON.parse(content.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "")) as unknown;
  } catch {
    throw new AiProviderExecutionError("AI_PROVIDER_RESPONSE_INVALID", "AI 服务返回了无法验证的结构；原始输入与证据已保留。");
  }
}

async function parseSurfaceOutput(input: AiProviderInput, content: string, run: AiRunView) {
  if (input.outputKind === 'feishu-meeting-actions-draft') {
    if (run.surface !== 'feishu-meeting-actions' || !isRecord(input.metadata) || input.metadata.extractionId !== run.sourceId) throw providerResponseInvalid();
    return parseMeetingActionProviderOutput(parseJson(content), input.metadata);
  }
  if (input.outputKind === 'feishu-assistant-answer') {
    const metadata = isRecord(input.metadata) ? input.metadata : {};
    if (run.surface !== 'feishu-assistant' || !Array.isArray(metadata.sources)) throw new AiProviderExecutionError('AI_PROVIDER_INVALID_INPUT', '问答来源不可用。');
    return parseAssistantAnswer(parseJson(content), metadata.sources as AssistantSourceRef[]);
  }
  if(input.outputKind==='stakeholder-strategy'){
    if(run.surface!=='project-stakeholder-strategy'||!isRecord(input.metadata)||input.metadata.runId!==run.sourceId||!Number.isSafeInteger(input.metadata.attempt))throw providerResponseInvalid();
    return parseStakeholderStrategyResult(parseJson(content));
  }
  if(input.outputKind==='deliverable-comment-checks'){
    if(run.surface!=='project-deliverable-lens'||!isRecord(input.metadata)||input.metadata.comparisonId!==run.sourceId||!Number.isInteger(input.metadata.attempt))throw providerResponseInvalid();
    validateComparisonInput(input.payload);
    let parsed:unknown;try{parsed=JSON.parse(content);}catch{parsed=null;}
    const values=validateComparisonResults(isRecord(parsed)?parsed.items:[],input.payload);
    return values.map(v=>({commentId:v.commentId,verdict:v.verdict,evidence:v.evidence,reason:v.reason}));
  }
  if (input.outputKind === "compensation-payroll-explanation"
    || input.outputKind === "compensation-offer-explanation") {
    return AI_PROVIDER_OUTPUT_PARSERS.compensation(input.outputKind, content, input.metadata);
  }
  if (input.outputKind === "quickstart-think" || input.outputKind === "quickstart-compile") {
    return AI_PROVIDER_OUTPUT_PARSERS.quickstart(input.outputKind, content, input.metadata);
  }
  if (input.outputKind === "rookie-coach") {
    return AI_PROVIDER_OUTPUT_PARSERS.rookie(content, input.metadata);
  }
  if (input.outputKind === "workbench-analysis") {
    return AI_PROVIDER_OUTPUT_PARSERS.workbench(content, input.metadata);
  }
  if (input.outputKind === "performance-candidate") {
    return parsePerformanceProviderOutput(input.outputKind, content, input.metadata);
  }
  if (input.outputKind.startsWith("qualification-")) {
    return AI_PROVIDER_OUTPUT_PARSERS.qualification(input.outputKind, content, input.payload);
  }
  if (input.outputKind.startsWith("recruitment-")) {
    const payload = isRecord(input.payload) ? input.payload : {};
    const metadata = isRecord(input.metadata) ? input.metadata : {};
    return AI_PROVIDER_OUTPUT_PARSERS.recruitment(input.outputKind, content, {
      context: payload.context,
      queuedAt: run.progress.queuedAt,
      ...(metadata.reportRevision ? { reportRevision: metadata.reportRevision } : {}),
    });
  }
  if (input.outputKind !== "project-partner-delivery-plan"
    && input.outputKind !== "project-partner-onboarding"
    && input.outputKind !== "project-partner-suggestion") {
    throw new AiProviderExecutionError("AI_PROVIDER_INVALID_INPUT", "AI 运行输出类型无法路由到已登记的解析器。");
  }
  return AI_PROVIDER_OUTPUT_PARSERS.projectPartner(input.outputKind, parseJson(content), input.metadata);
}

const executeProvider = createProviderExecutor(parseSurfaceOutput);

/** 固定的生产注册表。任务 5–7 将各占位项替换为相应的服务端执行器和应用策略。 */
export const AI_SURFACE_HANDLERS: AiSurfaceHandlerRegistry = {
  'feishu-meeting-actions': createMeetingActionSurface(executeProvider),
  'feishu-assistant': { execute: executeProvider },
  "project-stakeholder-strategy": {
    execute: executeProvider,
    complete: async (run, lease, now) => {
      const db = (env as { DB?: D1Database }).DB;
      if (!db) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
      await completeStakeholderStrategyRun(db, run, lease, now);
    },
    terminate: async (run, status, lease, now) => {
      const db = (env as { DB?: D1Database }).DB;
      if (!db) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
      return terminateStakeholderStrategyRun(db, run, status, lease, now);
    },
  },
  "project-deliverable-lens": {
    execute: executeProvider,
    complete: async (run, lease, now) => {
      const db = (env as { DB?: D1Database }).DB;
      if (!db) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
      await completeComparisonRun(db, run, lease, now);
    },
    terminate: async (run, status, lease, now) => {
      const db = (env as { DB?: D1Database }).DB;
      if (!db) throw new Error("AI_DELIVERY_DATABASE_UNAVAILABLE");
      return terminateComparisonRun(db, run, status, lease, now);
    },
  },
  qualification: qualificationProviderHandler(executeProvider),
  quickstart: genericProviderHandler(executeProvider),
  recruitment: recruitmentProviderHandler(executeProvider),
  "recruitment-mail": recruitmentMailProviderHandler(executeProvider),
  rookie: genericProviderHandler(executeProvider),
  "project-partner": genericProviderHandler(executeProvider),
  workbench: genericProviderHandler(executeProvider),
};

export function isExecutableAiSurface(surface: string): surface is AiExecutableSurface {
  return AI_EXECUTABLE_SURFACES.includes(surface as AiExecutableSurface);
}
