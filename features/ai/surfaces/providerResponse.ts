import { isRecord, providerResponseInvalid, type AiProviderInput } from "./shared";

export type ProviderCompletion = Readonly<{
  content: string;
  finishReason: string;
}>;

export function canonicalizeProviderContent(content: string) {
  return content
    .trim()
    .replace(/^(?:<think>[\s\S]*?<\/think>\s*)+/iu, "")
    .trim()
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "")
    .trim();
}

async function responseFingerprint(content: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `sha256:${hex}`;
}

export async function validationDiagnostics(
  input: AiProviderInput,
  completion: ProviderCompletion,
  parserStage: "validating-provider-output" | "validating-repaired-output",
  parseAttempts: number,
  validationIssues?: string,
  parserErrorName?: string,
) {
  return {
    finishReason: completion.finishReason.slice(0, 40),
    outputKind: input.outputKind,
    parseAttempts,
    parserStage,
    responseCharacters: completion.content.length,
    responseFingerprint: await responseFingerprint(completion.content),
    ...(parserErrorName ? { parserErrorName } : {}),
    ...(validationIssues ? { validationIssues } : {}),
  } as const;
}

export function safeValidationIssues(error: unknown) {
  if (!isRecord(error)
    || error.name !== "AiProviderOutputValidationError"
    || !Array.isArray(error.issues)) return undefined;
  const issues = error.issues
    .filter((issue): issue is string => typeof issue === "string" && /^[A-Za-z$][A-Za-z0-9$._:-]{0,79}$/u.test(issue))
    .slice(0, 12);
  return issues.length ? issues.join("|").slice(0, 200) : undefined;
}

export function safeParserErrorName(error: unknown) {
  if (!isRecord(error)
    || typeof error.name !== "string"
    || !/^[A-Za-z][A-Za-z0-9]{0,79}$/u.test(error.name)) return undefined;
  return error.name;
}

function completionFromBody(responseBody: unknown): ProviderCompletion {
  const choices = isRecord(responseBody) && Array.isArray(responseBody.choices) ? responseBody.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : null;
  const message = first && isRecord(first.message) ? first.message : null;
  return {
    content: message && typeof message.content === "string" ? message.content : "",
    finishReason: first && typeof first.finish_reason === "string" ? first.finish_reason : "",
  };
}

function completionFromStreamChunk(value: unknown) {
  const choices = isRecord(value) && Array.isArray(value.choices) ? value.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : null;
  const delta = first && isRecord(first.delta) ? first.delta : null;
  return {
    content: delta && typeof delta.content === "string" ? delta.content : "",
    finishReason: first && typeof first.finish_reason === "string" ? first.finish_reason : "",
    reasoning: delta && typeof delta.reasoning_content === "string" ? delta.reasoning_content : "",
  };
}

async function readProviderStream(
  response: Response,
  progress: (phase: string, percent: number) => Promise<void>,
): Promise<ProviderCompletion> {
  if (!response.body) throw providerResponseInvalid("AI 服务响应流无法读取；原始输入与证据已保留。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason = "";
  let receivedCharacters = 0;
  let reportedPercent = 36;
  let streamDone = false;

  const consumeLine = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(":")) return;
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (data === "[DONE]") {
      streamDone = true;
      return;
    }
    let chunk: unknown;
    try { chunk = JSON.parse(data) as unknown; }
    catch { throw providerResponseInvalid("AI 服务响应流包含无法读取的数据；原始输入与证据已保留。"); }
    const delta = completionFromStreamChunk(chunk);
    content += delta.content;
    finishReason = delta.finishReason || finishReason;
    receivedCharacters += delta.content.length + delta.reasoning.length;
    if (content.length > 1_500_000) {
      throw providerResponseInvalid("AI 服务响应超过安全读取上限；原始输入与证据已保留。");
    }
    const nextPercent = Math.min(82, 40 + Math.floor(receivedCharacters / 1_000) * 4);
    if (nextPercent >= reportedPercent + 4) {
      reportedPercent = nextPercent;
      await progress("receiving-provider-output", reportedPercent);
    }
  };

  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/u);
    buffer = lines.pop() ?? "";
    for (const line of lines) await consumeLine(line);
  }
  buffer += decoder.decode();
  if (buffer.trim()) await consumeLine(buffer);
  return { content, finishReason };
}

export async function readProviderCompletion(
  response: Response,
  progress: (phase: string, percent: number) => Promise<void>,
): Promise<ProviderCompletion> {
  if (response.headers.get("content-type")?.toLowerCase().includes("text/event-stream")) {
    return readProviderStream(response, progress);
  }
  const responseText = await response.text();
  if (responseText.length > 1_500_000) {
    throw providerResponseInvalid("AI 服务响应超过安全读取上限；原始输入与证据已保留。");
  }
  try { return completionFromBody(JSON.parse(responseText) as unknown); }
  catch { throw providerResponseInvalid("AI 服务返回了无法读取的响应；原始输入与证据已保留。"); }
}
