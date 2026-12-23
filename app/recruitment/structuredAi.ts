import {longContextModel} from '../../lib/ai/longContext.mjs';
type StructuredJsonRequest = {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userContent: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown, max = 2_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function balancedJsonObjects(value: string) {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (start < 0) {
      if (character === "{") {
        start = index;
        depth = 1;
        inString = false;
        escaped = false;
      }
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        objects.push(value.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return objects;
}

export function parseStructuredJson(value: string) {
  const cleaned = value
    .replace(/^\uFEFF/u, "")
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/giu, "")
    .trim();
  const fenced = [...cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/giu)].map((match) => match[1]?.trim() ?? "");
  const candidates = [...new Set([
    cleaned,
    ...fenced,
    ...balancedJsonObjects(cleaned),
    ...fenced.flatMap(balancedJsonObjects),
  ].filter(Boolean))];
  let parseError: unknown;
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch (error) {
      parseError = error;
    }
  }
  if (parseError instanceof Error) throw parseError;
  throw new Error("AI 没有返回结构化对象。");
}

export async function requestStructuredJson(input: StructuredJsonRequest) {
  const runFetch = input.fetchImpl ?? fetch;
  const retryRule = "必须优先保证 JSON 完整闭合；允许未知字段使用空字符串、空数组或 null。每类数组最多 12 项，证据引文保持简短，不要为了篇幅重复同一事实。";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await runFetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${input.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: longContextModel(input.model),
        messages: [
          { role: "system", content: `${input.systemPrompt}\n${attempt ? `自动重试规则：${retryRule}` : retryRule}` },
          { role: "user", content: input.userContent },
        ],
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        max_tokens: attempt === 0 ? 16_000 : 32_000,
        stream: false,
      }),
      signal: input.signal,
    });
    const responseText = await response.text();
    if (!response.ok) {
      const message = response.status === 429 ? "AI 分析请求较多，请稍后重试。" : `AI 服务暂不可用（${response.status}）。`;
      throw new Error(message);
    }
    let envelope: Record<string, unknown> = {};
    try { envelope = record(JSON.parse(responseText) as unknown); } catch { /* retry malformed provider response */ }
    const choices = Array.isArray(envelope.choices) ? envelope.choices : [];
    const choice = record(choices[0]);
    const finishReason = text(choice.finish_reason, 40);
    const content = text(record(choice.message).content, 200_000);
    if (finishReason !== "length" && content) {
      try { return parseStructuredJson(content); } catch { /* retry incomplete JSON once */ }
    }
    if (attempt === 1) throw new Error("AI 返回内容不完整，系统自动重试后仍未完成，请重新运行。");
  }
  throw new Error("AI 没有返回可用分析。");
}
