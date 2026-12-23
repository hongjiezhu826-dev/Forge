import { getRuntimeEnv } from '../../app/runtimeEnv';
import {
  assessCeilingTier,
  CEILING_ASSESSMENT_MODEL,
  validateBlindDirectionsOutput,
  validateCeilingAuditOutput,
  validateCeilingNarrative,
  validateCeilingProfileCore,
  type CeilingAnswers,
  type CeilingAuditResult,
  type CeilingDimensionScore,
  type CeilingProfile,
  type CeilingReport,
} from '../assessment/ceiling/contracts';
import type { CeilingOpenQuestionSpec } from '../assessment/ceiling/openQuestions';
import type { CeilingScenarioSpec } from '../assessment/ceiling/scenarios';
import {
  buildBlindDirectionsInput,
  buildCeilingAuditInput,
  buildCeilingNarrativePrompt,
  buildCeilingProfileWriterInput,
  buildOpenFollowUpPrompt,
  buildShockGenerationPrompt,
  CEILING_AUDIT_SYSTEM_PROMPT,
  CEILING_BLIND_DIRECTIONS_SYSTEM_PROMPT,
  CEILING_PROFILE_WRITER_SYSTEM_PROMPT,
} from './ceilingPrompts';
import { DomainError } from './httpErrors';

export function requireCeilingModel(): string {
  const key = getRuntimeEnv('DEEPSEEK_API_KEY')?.trim();
  if (!key) {
    throw new DomainError({
      code: 'ASSESSMENT_AI_UNAVAILABLE',
      status: 503,
      reasonCode: 'ceiling_ai_unavailable',
      publicMessage: '测评分析服务尚未配置。作答可以先保存，请联系管理员。',
    });
  }
  return key;
}

type Message = { role: 'system' | 'user' | 'assistant'; content: string };
type ReasoningEffort = 'high' | 'medium' | 'low';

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
        model: CEILING_ASSESSMENT_MODEL,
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
      reasonCode: signal.aborted ? 'ceiling_ai_timeout' : 'ceiling_ai_network',
      publicMessage: signal.aborted
        ? 'AI 响应超时，已保存的作答仍在，请重试本次操作。'
        : '暂时未能连接 AI 服务，已保存的作答仍在，请重试本次操作。',
    });
  }

  if (!response.ok) {
    throw new DomainError({
      code: 'ASSESSMENT_AI_PROVIDER',
      status: response.status === 429 ? 429 : 502,
      reasonCode: `ceiling_provider_${response.status}`,
      publicMessage: response.status === 429
        ? 'AI 服务当前繁忙，请稍后重试。作答已保留。'
        : 'AI 服务暂未完成请求，请重试。作答已保留。',
    });
  }

  let data: { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
  try {
    data = await response.json();
  } catch {
    throw new DomainError({
      code: 'ASSESSMENT_AI_RESPONSE',
      status: 502,
      reasonCode: 'ceiling_ai_response_format',
      publicMessage: 'AI 返回内容暂时无法读取，请重试。作答已保留。',
    });
  }

  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const thinkingExhausted = choice?.finish_reason === 'length';
    const error = new DomainError({
      code: 'ASSESSMENT_AI_EMPTY',
      status: 502,
      reasonCode: 'ceiling_ai_empty',
      publicMessage: 'AI 暂未返回正文，作答已保留，请重试。',
    });
    throw Object.assign(error, { thinkingExhausted });
  }
  return { content: content.trim(), complete: choice?.finish_reason === 'stop' };
}

/** 复用 r88 自适应思考预算恢复机制：高思考耗尽自动降档并扩预算 */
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
      const retryable = error instanceof DomainError &&
        /^(ceiling_ai_empty|ceiling_ai_network|ceiling_ai_response_format|ceiling_provider_(429|500|502|503|504))$/.test(error.reasonCode);
      if (attempt >= 2 || signal.aborted || !retryable) throw error;
      if ((error as { thinkingExhausted?: boolean }).thinkingExhausted) {
        effort = effort === 'high' ? 'medium' : 'low';
        budget = Math.min(65536, Math.max(budget + 16384, effort === 'medium' ? 49152 : 65536));
      }
    }
  }
}

export type CeilingShockGenerator = (
  spec: CeilingScenarioSpec,
  step1Answer: string,
  signal: AbortSignal,
) => Promise<{ prompt: string; source: 'ai' | 'fallback' }>;

export type CeilingOpenFollowUpGenerator = (
  spec: CeilingOpenQuestionSpec,
  answer: string,
  signal: AbortSignal,
  missingHints?: readonly string[],
) => Promise<string>;

export type CeilingReportModel = (
  answers: CeilingAnswers,
  signal: AbortSignal,
) => Promise<CeilingReport>;

/** 生成针对 Step 1 假设的动态前提反转追问；超时或异常时平滑降级为预设硬核反转题，绝不卡住受测者 */
export const generateScenarioShock: CeilingShockGenerator = async (spec, step1Answer, signal) => {
  const key = getRuntimeEnv('DEEPSEEK_API_KEY')?.trim();
  if (!key) return { prompt: spec.fallbackStep2Prompt, source: 'fallback' };
  const timeout = AbortSignal.timeout(22_000);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    const { system, user } = buildShockGenerationPrompt(spec, step1Answer);
    const result = await adaptiveCompletion(
      key,
      [{ role: 'system', content: system }, { role: 'user', content: user }],
      combined,
      4096,
      false,
      'low',
    );
    const cleaned = result.content.replace(/^```[\s\S]*?\n|```$/g, '').trim();
    if (cleaned.length >= 60 && cleaned.length <= 1200) {
      return { prompt: cleaned, source: 'ai' };
    }
  } catch {
    // 静默降级为该微场景的标准硬核预设反转题
  }
  return { prompt: spec.fallbackStep2Prompt, source: 'fallback' };
};

/** 针对开放题生成最多 1 轮温和精准追问 */
export const generateCeilingOpenFollowUp: CeilingOpenFollowUpGenerator = async (
  spec,
  answer,
  signal,
  missingHints = [],
) => {
  const key = requireCeilingModel();
  const { system, user } = buildOpenFollowUpPrompt(spec, answer, missingHints);
  const result = await adaptiveCompletion(
    key,
    [{ role: 'system', content: system }, { role: 'user', content: user }],
    signal,
    2048,
    false,
    'low',
  );
  const cleaned = result.content.replace(/^```[\s\S]*?\n|```$/g, '').trim();
  if (!cleaned || cleaned.length > 600) {
    throw new DomainError({
      code: 'ASSESSMENT_FOLLOWUP_INVALID',
      status: 502,
      reasonCode: 'ceiling_followup_invalid',
      publicMessage: '追问暂未成功生成，请重试或直接继续填写。',
    });
  }
  return cleaned;
};

/** Stage 1A-1 独立入口：冷面审卷官逐题核验硬约束、算术与利益方向，输出锁定四维分数（供生产报告与标杆回归脚本共用） */
export async function runCeilingAuditStage(
  answers: CeilingAnswers,
  signal: AbortSignal,
): Promise<CeilingAuditResult> {
  const key = requireCeilingModel();
  const auditInput = buildCeilingAuditInput(answers);
  const auditMessages: Message[] = [
    { role: 'system', content: CEILING_AUDIT_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(auditInput) },
  ];
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await adaptiveCompletion(key, auditMessages, signal, 24576, true, 'high');
    try {
      if (!res.complete) throw new Error('审卷定分输出尚未完整结束。');
      const raw = JSON.parse(res.content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      return validateCeilingAuditOutput(raw, answers);
    } catch (error) {
      const hint = error instanceof SyntaxError
        ? '请输出合法完整的 JSON 对象。'
        : error instanceof Error ? error.message : '审卷字段或封顶规则不符合约定。';
      auditMessages.push(
        { role: 'assistant', content: res.content },
        { role: 'user', content: `审卷校验未通过：${hint} 请修正以上字段和对应分数，其余有效分析保持原样，重新输出完整 JSON。` },
      );
    }
  }
  throw new DomainError({
    code: 'ASSESSMENT_PROFILE_INVALID',
    status: 502,
    reasonCode: 'ceiling_audit_invalid',
    publicMessage: '本次潜能上限审卷定分未能通过校验，作答已完整保留，请重新生成。',
  });
}

/** 完整四段解耦评分与报告引擎：
 *  Stage 1A-1 冷面审卷官独立核验与定分（零温暖人设、零偏好题输入）
 *  → 并行执行 Stage 1A-2（温暖顾问基于锁定分数转写画像）& Stage 1B（物理脱敏盲推方向）
 *  → Stage 2 中文深度报告 */
export const runCeilingAssessmentModel: CeilingReportModel = async (answers, signal) => {
  const key = requireCeilingModel();

  // Stage 1A-1: 冷面审卷官逐题核验约束/算术/利益方向并锁定四维分数
  const lockedAudit = await runCeilingAuditStage(answers, signal);

  const lockedDimensionsForTier: CeilingDimensionScore[] = lockedAudit.dimensions.map(d => ({
    id: d.id,
    score: d.score,
    substantive: d.substantive,
    judgment: d.auditRationale,
    evidence: d.evidenceFacts.map(e => ({ sourceId: e.sourceId, observation: e.fact })),
  }));
  const tier = assessCeilingTier(lockedDimensionsForTier);

  // Stage 1A-2（温暖顾问转写核心画像，分数硬锁定）与 Stage 1B（物理脱敏盲推方向）并行执行
  const runProfileWriter = async () => {
    const writerInput = buildCeilingProfileWriterInput(lockedAudit, answers);
    const writerMessages: Message[] = [
      { role: 'system', content: CEILING_PROFILE_WRITER_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(writerInput) },
    ];
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await adaptiveCompletion(key, writerMessages, signal, 24576, true, 'medium');
      try {
        if (!res.complete) throw new Error('核心画像输出尚未完整结束。');
        const raw = JSON.parse(res.content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        return validateCeilingProfileCore(raw, answers, lockedAudit);
      } catch (error) {
        const hint = error instanceof SyntaxError
          ? '请输出合法完整的 JSON 对象。'
          : error instanceof Error ? error.message : '字段格式不符合约定。';
        writerMessages.push(
          { role: 'assistant', content: res.content },
          { role: 'user', content: `校验未通过：${hint} 请一次修正以上字段，严禁改动锁定分数，重新输出完整 JSON。` },
        );
      }
    }
    throw new DomainError({
      code: 'ASSESSMENT_PROFILE_INVALID',
      status: 502,
      reasonCode: 'ceiling_profile_invalid',
      publicMessage: '本次潜能上限画像未能通过校验，作答已完整保留，请重新生成。',
    });
  };

  const runBlindDirections = async () => {
    const blindInput = buildBlindDirectionsInput(lockedDimensionsForTier, tier, answers);
    const directionMessages: Message[] = [
      { role: 'system', content: CEILING_BLIND_DIRECTIONS_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(blindInput) },
    ];
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await adaptiveCompletion(key, directionMessages, signal, 12288, true, 'medium');
      try {
        if (!res.complete) throw new Error('职业方向盲推输出尚未完整结束。');
        const raw = JSON.parse(res.content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        return validateBlindDirectionsOutput(raw);
      } catch (error) {
        const hint = error instanceof SyntaxError
          ? '请输出合法完整的 JSON 对象。'
          : error instanceof Error ? error.message : '字段格式不符合约定。';
        directionMessages.push(
          { role: 'assistant', content: res.content },
          { role: 'user', content: `校验未通过：${hint} 请修正以上字段并重新输出完整 JSON。` },
        );
      }
    }
    throw new DomainError({
      code: 'ASSESSMENT_PROFILE_INVALID',
      status: 502,
      reasonCode: 'ceiling_directions_invalid',
      publicMessage: '本次去履历方向推演未能通过校验，作答已完整保留，请重新生成。',
    });
  };

  const [coreProfile, blindDirections] = await Promise.all([runProfileWriter(), runBlindDirections()]);

  const profile: CeilingProfile = {
    ...coreProfile,
    workDirections: blindDirections.workDirections,
    nextStep: blindDirections.nextStep,
  };

  // Stage 2: Deep Chinese Narrative Report
  const narrativePrompt = buildCeilingNarrativePrompt(profile, tier);
  const narrativeMessages: Message[] = [
    { role: 'system', content: narrativePrompt.system },
    { role: 'user', content: narrativePrompt.user },
  ];
  let narrative: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await adaptiveCompletion(key, narrativeMessages, signal, 16384, false, 'medium');
    try {
      if (!res.complete) throw new Error('深度解读正文未完整结束。');
      narrative = validateCeilingNarrative(res.content);
      break;
    } catch (error) {
      const hint = error instanceof Error ? error.message : '请使用自然中文重新输出完整四节报告。';
      narrativeMessages.push(
        { role: 'assistant', content: res.content },
        { role: 'user', content: `正文校验未通过：${hint} 请重新输出完整四节中文深度报告。` },
      );
    }
  }
  if (!narrative) {
    throw new DomainError({
      code: 'ASSESSMENT_NARRATIVE_INVALID',
      status: 502,
      reasonCode: 'ceiling_narrative_invalid',
      publicMessage: '本次报告正文生成未通过校验，作答已完整保留，请重新生成。',
    });
  }

  return {
    profile,
    tier,
    narrative,
    generatedAt: new Date().toISOString(),
    model: CEILING_ASSESSMENT_MODEL,
  };
};
