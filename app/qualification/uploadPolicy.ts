export const QUALIFICATION_UPLOAD_PART_BYTES = 5 * 1024 * 1024;
export const MAX_QUALIFICATION_MULTIPART_PART_BYTES = 6 * 1024 * 1024;
export const MAX_QUALIFICATION_ATTACHMENT_BYTES = 512 * 1024 * 1024;

export type QualificationUploadErrorKind =
  | "proxy_limit"
  | "application_limit"
  | "application_error"
  | "invalid_response";

export class QualificationUploadError extends Error {
  readonly kind: QualificationUploadErrorKind;
  readonly status: number;

  constructor(message: string, kind: QualificationUploadErrorKind, status: number) {
    super(message);
    this.name = "QualificationUploadError";
    this.kind = kind;
    this.status = status;
  }
}

export function qualificationPartAllowed(size: number) {
  return Number.isInteger(size)
    && size > 0
    && size <= MAX_QUALIFICATION_MULTIPART_PART_BYTES;
}

export async function readQualificationPart(body: ReadableStream<Uint8Array>, expectedSize: number) {
  if (!qualificationPartAllowed(expectedSize)) return null;
  const bytes = new Uint8Array(expectedSize);
  const reader = body.getReader();
  let received = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return received === expectedSize ? bytes.buffer : null;
      if (value.byteLength > expectedSize - received) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, received);
      received += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

function responseRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function readQualificationUploadJson(
  response: Response,
  fallbackMessage: string,
): Promise<Record<string, unknown>> {
  const raw = await response.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = responseRecord(JSON.parse(raw));
  } catch {
    body = null;
  }

  if (response.ok && body) return body;
  if (!response.ok && body) {
    const serverMessage = typeof body.error === "string" && body.error.trim()
      ? body.error.trim()
      : fallbackMessage;
    throw new QualificationUploadError(
      serverMessage,
      response.status === 413 ? "application_limit" : "application_error",
      response.status,
    );
  }
  if (response.status === 413) {
    throw new QualificationUploadError(
      "服务器上传入口限制了本次分片；文件本身并未超过任职资格附件上限，请稍后重试或联系管理员。",
      "proxy_limit",
      response.status,
    );
  }
  throw new QualificationUploadError(
    response.ok ? "任职资格上传服务返回异常，请稍后重试。" : fallbackMessage,
    "invalid_response",
    response.status,
  );
}
