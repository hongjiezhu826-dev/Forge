import {
  COMBINED_ASSESSMENT_MODEL,
  COMBINED_ASSESSMENT_VERSION,
  validateCombinedBlindDirections,
  validateCombinedNarrative,
  validateCombinedProfileCore,
  type CombinedAssessmentReport,
  type CombinedBlindDirectionsOutput,
  type CombinedProfile,
  type CombinedProfileCore,
} from '../assessment/combined/contracts';
import {
  buildCombinedBlindDirectionsInput,
  buildCombinedCoreInput,
  buildCombinedNarrativePrompt,
  COMBINED_BLIND_DIRECTIONS_SYSTEM_PROMPT,
  COMBINED_PROFILE_CORE_SYSTEM_PROMPT,
  type CombinedScoringPayload,
} from './combinedPrompts';
import { requireCeilingModel } from './ceilingModel';
import { DomainError } from './httpErrors';

type Message = { role: 'system' | 'user' | 'assistant'; content: string };
type ReasoningEffort = 'high' | 'medium' | 'low';

export const requireCombinedModel = requireCeilingModel;

async function deepSeekCall(
  key: string,
  messages: Message[],
  signal: AbortSignal,
  maxTokens: number,
  json = false,
  reasoningEffort: ReasoningEffort = 'high',
): Promise<{ content: string; complete: boolean }> {
  let response: Response;
  try {
    response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: COMBINED_ASSESSMENT_MODEL,
        messages,
        thinking: { type: 'enabled' },
        reasoning_effort: reasoningEffort,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        max_tokens: maxTokens,
        stream: false,
      }),
    });
  } catch {
    throw new DomainError({
      code: signal.aborted ? 'ASSESSMENT_AI_TIMEOUT' : 'ASSESSMENT_AI_NETWORK',
      status: signal.aborted ? 504 : 502,
      reasonCode: signal.aborted ? 'combined_ai_timeout' : 'combined_ai_network',
      publicMessage: signal.aborted
        ? '综合报告生成超时，两份独立报告不受影响，请稍后重试。'
        : '暂时未能连接 AI 服务，两份独立报告不受影响，请稍后重试。',
    });
  }

  if (!response.ok) {
    throw new DomainError({
      code: 'ASSESSMENT_AI_PROVIDER',
      status: response.status === 429 ? 429 : 502,
      reasonCode: `combined_provider_${response.status}`,
      publicMessage:
        response.status === 429
          ? 'AI 服务当前繁忙，请稍后重试生成综合报告。'
          : 'AI 服务暂未完成综合报告生成，请稍后重试。',
    });
  }

  let data: { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
  try {
    data = await response.json();
  } catch {
    throw new DomainError({
      code: 'ASSESSMENT_AI_RESPONSE',
      status: 502,
      reasonCode: 'combined_ai_response_format',
      publicMessage: 'AI 返回内容暂时无法解析，请重试。',
    });
  }

  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const thinkingExhausted = choice?.finish_reason === 'length';
    const error = new DomainError({
      code: 'ASSESSMENT_AI_EMPTY',
      status: 502,
      reasonCode: 'combined_ai_empty',
      publicMessage: 'AI 暂未返回综合报告正文，请重试。',
    });
    throw Object.assign(error, { thinkingExhausted });
  }
  return { content: content.trim(), complete: choice?.finish_reason === 'stop' };
}

async function adaptiveCompletion(
  key: string,
  messages: Message[],
  signal: AbortSignal,
  maxTokens: number,
  json = false,
  initialEffort: ReasoningEffort = 'high',
): Promise<{ content: string; complete: boolean }> {
  let effort: ReasoningEffort = initialEffort;
  let budget = maxTokens;
  for (let attempt = 0; ; attempt++) {
    try {
      return await deepSeekCall(key, messages, signal, budget, json, effort);
    } catch (error) {
      const retryable =
        error instanceof DomainError &&
        /^(combined_ai_empty|combined_ai_network|combined_ai_response_format|combined_provider_(429|500|502|503|504))$/.test(
          error.reasonCode,
        );
      if (attempt >= 2 || signal.aborted || !retryable) throw error;
      if ((error as { thinkingExhausted?: boolean }).thinkingExhausted) {
        effort = effort === 'high' ? 'medium' : 'low';
        budget = Math.min(65536, effort === 'medium' ? Math.max(budget, 49152) : 65536);
      }
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}

function parseJsonObject(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型未返回有效 JSON 对象。');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

export type CombinedReportModel = (
  payload: CombinedScoringPayload,
  signal: AbortSignal,
) => Promise<CombinedAssessmentReport>;

export async function runCombinedAssessmentModel(
  payload: CombinedScoringPayload,
  signal: AbortSignal,
): Promise<CombinedAssessmentReport> {
  const key = requireCombinedModel();

  // Stage 1A: 双测核心对照诊断与环境适配（不含方向推荐，避免与现岗语境耦合）
  const coreMessages: Message[] = [
    { role: 'system', content: COMBINED_PROFILE_CORE_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(buildCombinedCoreInput(payload), null, 2) },
  ];

  let core: CombinedProfileCore | null = null;
  let lastCoreHint = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const msgs: Message[] =
      attempt === 0
        ? coreMessages
        : [
            ...coreMessages,
            {
              role: 'user',
              content: `上一次输出的 JSON 未通过字段校验：${lastCoreHint}\n请严格修复所有问题后，重新输出完整的合法 JSON 对象。`,
            },
          ];
    const { content } = await adaptiveCompletion(key, msgs, signal, 24576, true, attempt === 0 ? 'high' : 'medium');
    try {
      core = validateCombinedProfileCore(parseJsonObject(content));
      break;
    } catch (err) {
      lastCoreHint = err instanceof Error ? err.message : 'JSON 结构不符合规范';
    }
  }
  if (!core) {
    throw new DomainError({
      code: 'ASSESSMENT_PROFILE_INVALID',
      status: 502,
      reasonCode: 'combined_profile_invalid',
      publicMessage: '综合画像校验未通过，两份独立报告不受影响，请重试。',
    });
  }

  // Stage 1B: 完全物理脱敏盲推方向（仅见纯分值矩阵 + 模块 B 确定性偏好向量，物理隔离现岗与答卷文本）
  const blindMessages: Message[] = [
    { role: 'system', content: COMBINED_BLIND_DIRECTIONS_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(buildCombinedBlindDirectionsInput(payload), null, 2) },
  ];

  let blind: CombinedBlindDirectionsOutput | null = null;
  let lastBlindHint = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const msgs: Message[] =
      attempt === 0
        ? blindMessages
        : [
            ...blindMessages,
            {
              role: 'user',
              content: `上一次盲推方向 JSON 未通过校验：${lastBlindHint}\n请确保覆盖至少 2 类不同工作对象与至少 2 种策略层级，且只返回合法 JSON 对象。`,
            },
          ];
    const { content } = await adaptiveCompletion(key, msgs, signal, 24576, true, attempt === 0 ? 'medium' : 'low');
    try {
      blind = validateCombinedBlindDirections(parseJsonObject(content));
      break;
    } catch (err) {
      lastBlindHint = err instanceof Error ? err.message : '盲推方向结构不符合规范';
    }
  }
  if (!blind) {
    throw new DomainError({
      code: 'ASSESSMENT_PROFILE_INVALID',
      status: 502,
      reasonCode: 'combined_directions_invalid',
      publicMessage: '综合方向推演校验未通过，两份独立报告不受影响，请重试。',
    });
  }

  const profile: CombinedProfile = {
    ...core,
    integratedDirections: blind.integratedDirections,
    nextStep: blind.nextStep,
  };

  // Stage 2: 3 章大白话综合解读正文（精炼不复读顶部卡片）
  const narrativePrompt = buildCombinedNarrativePrompt(payload, profile);
  let narrative = '';
  let lastNarHint = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const msgs: Message[] =
      attempt === 0
        ? [{ role: 'user', content: narrativePrompt }]
        : [
            { role: 'user', content: narrativePrompt },
            {
              role: 'user',
              content: `上一版综合报告正文未通过校验：${lastNarHint}\n请严格按要求使用平实自然的简体中文重写完整 3 章内容（1300—2200 字）。`,
            },
          ];
    const { content } = await adaptiveCompletion(key, msgs, signal, 24576, false, attempt === 0 ? 'medium' : 'low');
    try {
      narrative = validateCombinedNarrative(content);
      break;
    } catch (err) {
      lastNarHint = err instanceof Error ? err.message : '报告正文不符合规范';
    }
  }
  if (!narrative) {
    throw new DomainError({
      code: 'ASSESSMENT_NARRATIVE_INVALID',
      status: 502,
      reasonCode: 'combined_narrative_invalid',
      publicMessage: '综合报告正文校验未通过，请重试。',
    });
  }

  return {
    version: COMBINED_ASSESSMENT_VERSION,
    snapshot: payload.snapshot,
    profile,
    narrative,
    generatedAt: new Date().toISOString(),
    model: COMBINED_ASSESSMENT_MODEL,
  };
}
