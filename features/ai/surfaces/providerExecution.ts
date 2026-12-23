import { env } from "cloudflare:workers";
import { recordComparisonProviderInvocation } from "../../../db/projectDeliverableComparisons";
import { recordStakeholderStrategyInvocation } from "../../../db/projectStakeholderStrategyExecution";
import { RECRUITMENT_COMPANY_CONTEXT_POLICY, type SelectedKnowledge } from "../../../db/knowledgeLibrary";
import { AI_CONTEXT_TOKENS, AI_REQUEST_BYTES, contextTimeoutMs, longContextBody } from "../../../lib/ai/longContext.mjs";
import { prepareAiKnowledgeContext } from "../../../lib/server/aiKnowledgeContext";
import type { ForgeRouteCode, ForgeSkillSurface } from "../../../app/ai/forgeSkillTypes";
import { recordAssistantKnowledge } from "../feishuAssistantRunAccess";
import { recordMeetingActionKnowledge } from "../meetingActionRunAccess";
import { getAiRunExecutionScope } from "../runRepository";
import type { AiRunView } from "../runTypes";
import { AiProviderExecutionError, isRecord, providerInput, providerResponseInvalid, type AiExecutor, type AiProviderInput } from "./shared";
import {
  canonicalizeProviderContent,
  readProviderCompletion,
  safeParserErrorName,
  safeValidationIssues,
  validationDiagnostics,
  type ProviderCompletion,
} from "./providerResponse";

function providerUnavailable(reason = "AI 服务连接暂时中断；原始输入与证据已保留，可安全重试。") {
  return new AiProviderExecutionError("AI_PROVIDER_UNAVAILABLE", reason);
}

function refreshDomainKnowledge(
  input: AiProviderInput,
  body: Record<string, unknown> & { messages: unknown[] },
  knowledge: SelectedKnowledge,
) {
  const recruitment = input.outputKind === "recruitment-application-match";
  const stakeholder = input.outputKind === "stakeholder-strategy";
  if (!recruitment && !stakeholder) return { input, body };
  const payload = isRecord(input.payload) ? input.payload : {};
  const today = new Date().toISOString().slice(0, 10);
  const currentShared = (items: SelectedKnowledge["background"]) => items.filter((item) =>
    item.visibility !== "personal" && (!item.reviewDue || item.reviewDue >= today));
  const entries = recruitment
    ? knowledge.background.map(({ id, title, domain, summary, boundary, evidenceGrade, reviewDue, sourceRef }) =>
      ({ id, title, domain, summary, boundary, evidenceGrade, reviewDue, sourceRef }))
    : currentShared([...knowledge.background, ...knowledge.methods]).map(({ id, title, domain, summary }) =>
      ({ id, title, domain, summary }));
  const refreshContext = (context: Record<string, unknown>) => ({
    ...context,
    companyContext: {
      ...(isRecord(context.companyContext) ? context.companyContext : {}),
      scope: "enabled_accessible_background", policy: RECRUITMENT_COMPANY_CONTEXT_POLICY, items: entries,
    },
  });
  const refreshedPayload = recruitment
    ? { ...payload, context: refreshContext(isRecord(payload.context) ? payload.context : {}) }
    : { ...payload, library: entries };
  let refreshedMessage = false;
  const messages = body.messages.map((message) => {
    if (refreshedMessage || !isRecord(message) || message.role !== "user" || typeof message.content !== "string") return message;
    let captured: unknown;
    try { captured = JSON.parse(message.content); } catch { return message; }
    if (!isRecord(captured)) return message;
    if (recruitment && captured.analysisType === "application_match" && isRecord(captured.context)) {
      refreshedMessage = true;
      return { ...message, content: JSON.stringify({ ...captured, context: refreshContext(captured.context) }) };
    }
    if (stakeholder && isRecord(captured.project) && isRecord(captured.stakeholder)) {
      refreshedMessage = true;
      return { ...message, content: JSON.stringify({ ...captured, library: entries }) };
    }
    return message;
  });
  if (!refreshedMessage) throw new AiProviderExecutionError("AI_PROVIDER_INVALID_INPUT", "已保存的知识上下文无法更新，请重新发起分析。");
  // 仅更新服务端维护的知识库字段，保留已提交证据和持久化输入快照。
  return { input: { ...input, payload: refreshedPayload }, body: { ...body, messages } };
}

export function createProviderExecutor(
  parseSurfaceOutput: (input: AiProviderInput, content: string, run: AiRunView) => Promise<unknown>,
): AiExecutor {
  return async function executeProvider(
    run: AiRunView,
    signal: AbortSignal,
    progress: (phase: string, percent: number) => Promise<void>,
  ) {
    let input = providerInput(run.inputSnapshot);
    const apiKey = String((env as unknown as Record<string, unknown>).DEEPSEEK_API_KEY ?? "").trim();
    if (!apiKey) {
      throw new AiProviderExecutionError("AI_PROVIDER_NOT_CONFIGURED", "FORGE 推理服务尚未完成安全配置，请联系站点管理员。");
    }
    let reportedPercent = 0;
    const report = async (phase: string, percent: number) => {
      reportedPercent = Math.max(reportedPercent, percent);
      await progress(phase, reportedPercent);
    };
    await report("preparing-provider-request", 12);
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await report("waiting-for-provider", 36);
      const requestCompletion = async (providerBody: Record<string, unknown>) => {
        if (controller.signal.aborted) throw providerUnavailable();
        const database = (env as { DB?: D1Database }).DB;
        if (!database) throw new AiProviderExecutionError("AI_PROVIDER_INVALID_INPUT", "知识库暂时不可读取，请稍后重试。");
        const scope = await getAiRunExecutionScope(database, run.ref).catch(() => {
          throw new AiProviderExecutionError("AI_PROVIDER_ACCESS_REVOKED", "本次 AI 运行的访问权限已变化，请重新发起。");
        });
        const metadata = isRecord(input.metadata) ? input.metadata : {};
        const skill = isRecord(metadata.skill) ? metadata.skill : null;
        const route = typeof skill?.routeProfile === "string" && /^[A-H]$/u.test(skill.routeProfile)
          ? skill.routeProfile as ForgeRouteCode : "F";
        const skillSurface = run.surface === "recruitment-mail" ? "recruitment" : run.surface;
        const surface: ForgeSkillSurface = ["quickstart", "rookie", "workbench", "recruitment", "compensation"].includes(skillSurface)
          ? skillSurface as ForgeSkillSurface : "workbench";
        const prepared = await prepareAiKnowledgeContext(providerBody, {
          username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope,
        }, { input: input.payload, route, surface, phase: input.outputKind, projectId: run.projectId });
        const current = refreshDomainKnowledge(input, prepared.body, prepared.selectedKnowledge);
        if (run.surface === 'feishu-assistant') {
          await recordAssistantKnowledge(database, run, [...prepared.selectedKnowledge.background, ...prepared.selectedKnowledge.methods].map(item => item.id));
          const text = JSON.stringify(current.body);
          // 按字节数估算分词开销的保守上限，将全部注入的上下文纳入计算。
          if (new TextEncoder().encode(text).length > Math.min(AI_REQUEST_BYTES, AI_CONTEXT_TOKENS - 4096)) {
            throw new AiProviderExecutionError('AI_PROVIDER_INVALID_INPUT', '本次问题与开放背景超过模型容量，请缩小问题后重新查询。');
          }
        }
        if (run.surface === 'feishu-meeting-actions') {
          await recordMeetingActionKnowledge(database, run, [...prepared.selectedKnowledge.background, ...prepared.selectedKnowledge.methods]);
          if (new TextEncoder().encode(JSON.stringify(current.body)).length > Math.min(AI_REQUEST_BYTES, AI_CONTEXT_TOKENS - 16000)) throw new AiProviderExecutionError('AI_PROVIDER_INVALID_INPUT', '纪要与开放背景超过模型容量，请拆分后重新提取。');
        }
        input = current.input;
        if (controller.signal.aborted) throw providerUnavailable();
        // 上下文预算包含当前知识库内容，重试和输出修复沿用同一截止时间。
        timeout ??= setTimeout(() => controller.abort("provider-timeout"), contextTimeoutMs(current.body, input.timeoutMs));
        if (skill) {
          const previousKnowledge = isRecord(skill.knowledge) ? skill.knowledge : {};
          const system = prepared.body.messages.filter((entry): entry is Record<string, unknown> => isRecord(entry) && entry.role === "system");
          const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(system.map((entry) => entry.content).join("\n\n")));
          const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
          input = { ...input, metadata: { ...metadata, skill: { ...skill, hash, knowledge: { ...previousKnowledge, ...prepared.knowledge } } } };
        }
        if(run.surface==='project-stakeholder-strategy'){const db=(env as {DB?:D1Database}).DB;if(!db)throw new AiProviderExecutionError('AI_PROVIDER_INVALID_INPUT','策略数据库不可用。');await recordStakeholderStrategyInvocation(db,run);}
        if(run.surface==='project-deliverable-lens'){const db=(env as {DB?:D1Database}).DB;if(!db)throw new AiProviderExecutionError('AI_PROVIDER_INVALID_INPUT','核对数据库不可用。');await recordComparisonProviderInvocation(db,run);}
        if (controller.signal.aborted) throw providerUnavailable();
        const response = await fetch("https://api.deepseek.com/chat/completions", {
          method: "POST",
          headers: {
            Accept: "text/event-stream",
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...longContextBody(current.body), stream: true }),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw providerUnavailable(
            response.status === 429
              ? "AI 服务当前调用频繁，请稍后使用原输入重试。"
              : "AI 服务暂时未能完成本次运行；原始输入与证据已保留。",
          );
        }
        return readProviderCompletion(response, report);
      };
      let completion: ProviderCompletion | null = null;
      for (let attempt = 0; attempt < 2 && !completion; attempt += 1) {
        try {
          completion = await requestCompletion(input.providerBody);
        } catch (error) {
          if (error instanceof AiProviderExecutionError || controller.signal.aborted || attempt === 1) {
            if (error instanceof AiProviderExecutionError) throw error;
            throw providerUnavailable();
          }
          await report("reconnecting-provider", 42);
        }
      }
      if (!completion?.content || completion.finishReason !== "stop") throw providerResponseInvalid();
      await report("validating-provider-output", 88);
      try {
        return await parseSurfaceOutput(input, canonicalizeProviderContent(completion.content), run);
      } catch (firstError) {
        if (firstError instanceof AiProviderExecutionError && firstError.code !== "AI_PROVIDER_RESPONSE_INVALID") {
          throw firstError;
        }
        if(run.surface==='project-stakeholder-strategy')throw providerResponseInvalid('策略输出未通过结构校验，请重试。');
        await report("repairing-provider-output", 92);
        const originalMessages = input.providerBody.messages as unknown[];
        const repairBody = {
          ...input.providerBody,
          messages: [
            ...originalMessages,
            { role: "assistant", content: completion.content.slice(0, 240_000) },
            {
              role: "user",
              content: "上一条响应未通过业务结构校验。请严格依据最初的系统规则，把它修复为完整且符合原契约的 JSON 对象；只返回 JSON，不要解释、不要代码围栏、不要新增未经输入支持的事实。",
            },
          ],
          thinking: { type: "disabled" },
        };
        let repaired: ProviderCompletion;
        try {
          repaired = await requestCompletion(repairBody);
        } catch (repairTransportError) {
          if (repairTransportError instanceof AiProviderExecutionError) throw repairTransportError;
          throw providerUnavailable();
        }
        if (!repaired.content || repaired.finishReason !== "stop") {
          throw providerResponseInvalid(
            "AI 服务未能返回完整的修复结果；原始输入与证据已保留。",
            await validationDiagnostics(input, repaired, "validating-repaired-output", 2),
          );
        }
        await report("validating-repaired-output", 96);
        try {
          return await parseSurfaceOutput(input, canonicalizeProviderContent(repaired.content), run);
        } catch (repairError) {
          if (repairError instanceof AiProviderExecutionError && repairError.code !== "AI_PROVIDER_RESPONSE_INVALID") {
            throw repairError;
          }
          throw providerResponseInvalid(
            "AI 服务返回的业务结构连续两次未通过完整性校验；原始输入与证据已保留。",
            await validationDiagnostics(
              input,
              repaired,
              "validating-repaired-output",
              2,
              safeValidationIssues(repairError),
              safeParserErrorName(repairError),
            ),
          );
        }
      }
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  };
}
