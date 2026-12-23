import { env } from "cloudflare:workers";
import type { AuthenticatedUser } from "../../../app/auth/singleUserAuth";
import { DEEPSEEK_MODEL } from "../../ai/longContext.mjs";
import { finishAiRun, startAiRun } from "../../../db/forgeOperations";
import { loadQualificationIdpSource } from "../../../db/qualificationIdp";
import { getUnifiedRun } from "../../../features/ai/runRepository";
import { createAiProviderInput } from "../../../features/ai/surfaceHandlers";
import { fallbackIdp } from "./idp";
import { fallbackProfile } from "./profile";
import { buildQualificationProviderBody } from "./prompts";
import { fallbackReview } from "./review";
import { record, text } from "./shared";
import { fallbackStandard } from "./standards";
import { isGenerateAction, OUTPUT_KIND_BY_ACTION, type GenerateAction, type GeneratedResult, type QualificationGenerationSource } from "./types";

function fallbackFor(action: GenerateAction, input: Record<string, unknown>): GeneratedResult {
  if (action === "standard") return fallbackStandard(input);
  if (action === "profile") return fallbackProfile(input);
  if (action === "review") return fallbackReview(input);
  return fallbackIdp(input);
}

export function generateQualificationRulesFallback(action: GenerateAction, input: unknown) {
  if (!isGenerateAction(action)) throw new Error("任职资格生成类型无效。");
  return fallbackFor(action, record(input));
}

export async function registerQualificationGeneration(session: AuthenticatedUser, request: {
  action: GenerateAction;
  input: Record<string, unknown>;
  source: QualificationGenerationSource;
  workspaceVersion: number;
}) {
  const { action, source, workspaceVersion } = request;
  const database = env.DB;
  if ((action === "idp" || source === "rules-fallback") && !database) throw new Error("任职资格运行数据库不可用。");
  const input: Record<string, unknown> = action === "idp"
    ? (await loadQualificationIdpSource(database, session, request.input)).canonicalInput
    : request.input;

  if (source === "rules-fallback") {
    const result = fallbackFor(action, input);
    const started = await startAiRun({ accountGroup: session.accountGroup,
      actorId: session.userId,
      actorRole: session.role,
      inputSnapshot: { contract: "qualification-rules/v1", payload: { action, input, source, workspaceVersion } },
      model: "qualification-rules-v1",
      promptVersion: `qualification-${action}-rules-v1`,
      schemaVersion: "qualification-v1",
      sourceId: `${action}:${text(action === "review" ? input.caseId ?? input.id : result.id, session.username, 120)}`,
      sourcePath: "/qualification",
      surface: "qualification",
      username: session.username,
    });
    if (!started) throw new Error("任职资格规则运行登记失败。");
    await finishAiRun(started.id, "succeeded", { action, needsConfirmation: true, result, source }, "", "",
      { accountGroup: session.accountGroup, actorId: session.userId, actorName: session.username, actorRole: session.role });
    const run = await getUnifiedRun(database, { accountGroup: session.accountGroup, role: session.role, userId: session.userId, username: session.username }, started.ref);
    if (!run) throw new Error("未找到已登记的任职资格规则运行。");
    return { run, source, notice: "规则生成 · 非 AI。候选结果仍需人工审核和应用。" };
  }

  const model = DEEPSEEK_MODEL;
  const aiRun = await startAiRun({ accountGroup: session.accountGroup,
    actorId: session.userId,
    actorRole: session.role,
    deferExecution: true,
    inputSnapshot: createAiProviderInput({
      metadata: { action, source },
      outputKind: OUTPUT_KIND_BY_ACTION[action],
      payload: { action, input, source, workspaceVersion },
      providerBody: buildQualificationProviderBody(action, input, model),
      timeoutMs: 100_000,
    }),
    model,
    promptVersion: `qualification-${action}-provider-v1`,
    schemaVersion: "qualification-v1",
    sourceId: `${action}:${text(action === "review" ? input.caseId ?? input.id : input.id ?? input.employeeId ?? input.standardId ?? input.reviewId, session.username, 120)}`,
    sourcePath: "/qualification",
    surface: "qualification",
    username: session.username,
  });
  if (!aiRun?.run) throw new Error("任职资格 AI 运行登记失败。");
  return { run: aiRun.run, source };
}
