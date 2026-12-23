import { connect } from "cloudflare:sockets";

export type SmtpSocket = {
  opened: Promise<unknown>;
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close: () => Promise<unknown>;
};
export type FeishuSmtpAttachment = {
  filename: string;
  bytes: Uint8Array;
  contentType?: string;
};
export type FeishuSmtpInput = {
  credentials: { email: string; appPassword: string };
  to: string;
  subject: string;
  text: string;
  html: string;
  attachment?: { filename: string; bytes: Uint8Array };
  attachments?: readonly FeishuSmtpAttachment[];
};
export type FeishuSmtpResult =
  | { status: "sent"; messageId: string; smtpCode: 250 }
  | { status: "failed" | "uncertain"; reason: "invalid_input" | "rejected" | "transport"; messageId?: string; smtpCode?: number };
type Connector = (address: { hostname: string; port: number }, options: { secureTransport: "on"; allowHalfOpen: false }) => SmtpSocket;
const encoder = new TextEncoder();
const MAX_REPLY_BYTES = 64 * 1024;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_ATTACHMENT_COUNT = 5;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ALLOWED_ATTACHMENT_MIMES: Record<string, string> = {
  docx: DOCX_MIME,
  doc: "application/msword",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain; charset=UTF-8",
  csv: "text/csv; charset=UTF-8",
};

function attachmentExtension(filename: string): string | null {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(filename);
  return match ? match[1].toLowerCase() : null;
}

function resolveAttachmentList(input: FeishuSmtpInput): Array<{ filename: string; bytes: Uint8Array; contentType: string; fallbackName: string }> | null {
  const list: Array<{ filename: string; bytes: Uint8Array; contentType: string; fallbackName: string }> = [];
  if (input.attachment !== undefined) {
    if (
      !validHeader(input.attachment?.filename, 120) ||
      !/\.docx$/i.test(input.attachment.filename) ||
      /[\\/"]/.test(input.attachment.filename) ||
      !(input.attachment.bytes instanceof Uint8Array) ||
      input.attachment.bytes.length === 0 ||
      input.attachment.bytes.length > MAX_ATTACHMENT_BYTES
    ) {
      return null;
    }
    list.push({
      filename: input.attachment.filename,
      bytes: input.attachment.bytes,
      contentType: DOCX_MIME,
      fallbackName: "offer.docx",
    });
  }
  if (input.attachments !== undefined) {
    if (!Array.isArray(input.attachments)) return null;
    for (let i = 0; i < input.attachments.length; i += 1) {
      const item = input.attachments[i];
      if (
        !item ||
        !validHeader(item.filename, 120) ||
        /[\\/"]/.test(item.filename) ||
        !(item.bytes instanceof Uint8Array) ||
        item.bytes.length === 0 ||
        item.bytes.length > MAX_ATTACHMENT_BYTES
      ) {
        return null;
      }
      const ext = attachmentExtension(item.filename);
      if (!ext || !(ext in ALLOWED_ATTACHMENT_MIMES)) return null;
      list.push({
        filename: item.filename,
        bytes: item.bytes,
        contentType: ALLOWED_ATTACHMENT_MIMES[ext],
        fallbackName: `attachment-${list.length + 1}.${ext}`,
      });
    }
  }
  if (list.length > MAX_ATTACHMENT_COUNT) return null;
  const totalBytes = list.reduce((sum, item) => sum + item.bytes.length, 0);
  if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) return null;
  return list;
}

function validAddress(value: string) {
  if (typeof value !== "string" || value.length > 254) return false;
  const parts = value.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length > 0 && local.length <= 64 && /^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+$/.test(local)
    && !local.startsWith(".") && !local.endsWith(".") && !local.includes("..")
    && domain.includes(".") && domain.split(".").every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}

function validHeader(value: string, maxBytes: number) {
  return typeof value === "string" && value.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(value) && encoder.encode(value).length <= maxBytes;
}

function validate(input: FeishuSmtpInput) {
  return input && validAddress(input.credentials?.email) && validAddress(input.to)
    && validHeader(input.credentials.appPassword, 500) && validHeader(input.subject, 1000)
    && typeof input.text === "string" && typeof input.html === "string"
    && encoder.encode(input.text).length <= 1024 * 1024 && encoder.encode(input.html).length <= 1024 * 1024
    && resolveAttachmentList(input) !== null;
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function encodedSubject(value: string) {
  const words: string[] = [];
  let chunk = "";
  for (const char of value) {
    if (encoder.encode(chunk + char).length > 45) { words.push(`=?UTF-8?B?${base64(encoder.encode(chunk))}?=`); chunk = ""; }
    chunk += char;
  }
  if (chunk) words.push(`=?UTF-8?B?${base64(encoder.encode(chunk))}?=`);
  return words.join("\r\n ");
}

function wrappedBase64(bytes: Uint8Array) {
  return base64(bytes).match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function mimeMessage(input: FeishuSmtpInput, messageId: string) {
  const mixed = `forge-mixed-${crypto.randomUUID()}`, alternative = `forge-alt-${crypto.randomUUID()}`;
  const attachments = resolveAttachmentList(input) ?? [];
  if (attachments.length === 0) return [
    `From: <${input.credentials.email}>`, `To: <${input.to}>`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${messageId}>`, `Subject: ${encodedSubject(input.subject)}`, "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${alternative}"`, "",
    `--${alternative}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrappedBase64(encoder.encode(input.text)),
    `--${alternative}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrappedBase64(encoder.encode(input.html)),
    `--${alternative}--`, "",
  ].join("\r\n");
  const lines = [
    `From: <${input.credentials.email}>`, `To: <${input.to}>`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${messageId}>`, `Subject: ${encodedSubject(input.subject)}`, "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`, "", `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alternative}"`, "",
    `--${alternative}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrappedBase64(encoder.encode(input.text)),
    `--${alternative}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrappedBase64(encoder.encode(input.html)),
    `--${alternative}--`, "",
  ];
  for (const item of attachments) {
    const filename = encodeURIComponent(item.filename).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    lines.push(
      `--${mixed}`,
      `Content-Type: ${item.contentType}`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${item.fallbackName}";`,
      ` filename*=UTF-8''${filename}`,
      "",
      wrappedBase64(item.bytes),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

export function encodeSmtpData(value: string) {
  const normalized = value.replace(/\r\n|\r|\n/g, "\r\n").replace(/^\./gm, "..");
  return `${normalized}${normalized.endsWith("\r\n") ? "" : "\r\n"}.\r\n`;
}

class SmtpRejected extends Error {
  constructor(readonly code: number) { super("SMTP rejected the request"); }
}

class SmtpSession {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buffer = "";
  private received = 0;
  private deadline = Date.now() + 120_000;

  constructor(private socket: SmtpSocket, private timeoutMs: number) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  private async bounded<T>(promise: Promise<T>, cap = this.timeoutMs): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([promise, new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("SMTP timeout")), Math.max(1, Math.min(cap, this.deadline - Date.now())));
      })]);
    } finally { if (timer) clearTimeout(timer); }
  }

  async open() { await this.bounded(this.socket.opened); await this.expect(220); }
  async write(value: string) { await this.bounded(this.writer.write(encoder.encode(value))); }
  async command(value: string, code: number) { await this.write(`${value}\r\n`); return this.expect(code); }

  private async line() {
    while (!this.buffer.includes("\r\n")) {
      if (this.buffer.length > 4096) throw new Error("SMTP line limit");
      const part = await this.bounded(this.reader.read());
      if (part.done || !part.value) throw new Error("SMTP disconnected");
      this.received += part.value.byteLength;
      if (this.received > MAX_REPLY_BYTES) throw new Error("SMTP response limit");
      this.buffer += new TextDecoder().decode(part.value);
    }
    const index = this.buffer.indexOf("\r\n");
    if (index > 4096) throw new Error("SMTP line limit");
    const line = this.buffer.slice(0, index);
    this.buffer = this.buffer.slice(index + 2);
    return line;
  }

  async expect(expected: number) {
    const lines: string[] = [];
    let code: number | undefined;
    for (let i = 0; i < 100; i++) {
      const line = await this.line(), match = /^(\d{3})([ -])(.*)$/.exec(line);
      if (!match || (code !== undefined && code !== Number(match[1]))) throw new Error("SMTP malformed response");
      code = Number(match[1]); lines.push(match[3]);
      if (match[2] === " ") {
        if (code >= 400 && code <= 599) throw new SmtpRejected(code);
        if (code !== expected) throw new Error("SMTP unexpected response");
        return lines;
      }
    }
    throw new Error("SMTP multiline limit");
  }

  async close() {
    const pending = [Promise.resolve().then(() => this.socket.close()), this.reader.cancel().catch(() => undefined), this.writer.abort().catch(() => undefined)];
    try { await this.bounded(Promise.allSettled(pending), 1000); } catch { /* Cleanup must also be bounded. */ }
    try { this.reader.releaseLock(); } catch { /* Closed transport. */ }
    try { this.writer.releaseLock(); } catch { /* Closed transport. */ }
  }
}

/** One attempt only. An uncertain result must be reconciled before a caller considers another send. */
export async function sendFeishuSmtpMail(input: FeishuSmtpInput, options: { connect?: Connector; timeoutMs?: number } = {}): Promise<FeishuSmtpResult> {
  if (!validate(input)) return { status: "failed", reason: "invalid_input" };
  const { email, appPassword } = input.credentials;
  const to = input.to;
  const messageId = `${crypto.randomUUID()}@forge.invalid`;
  const data = encodeSmtpData(mimeMessage(input, messageId));
  let session: SmtpSession | undefined;
  let dataStarted = false;
  try {
    const socket = (options.connect ?? connect)({ hostname: "smtp.feishu.cn", port: 465 }, { secureTransport: "on", allowHalfOpen: false });
    const timeout = Number.isFinite(options.timeoutMs) ? Math.max(1, Math.min(options.timeoutMs!, 25_000)) : 25_000;
    session = new SmtpSession(socket, timeout);
    await session.open();
    const capabilities = await session.command("EHLO forge.local", 250);
    if (!capabilities.some(line => /^AUTH(?:=|\s).*\bLOGIN\b/i.test(line))) throw new Error("SMTP AUTH LOGIN unavailable");
    await session.command("AUTH LOGIN", 334);
    await session.command(base64(encoder.encode(email)), 334);
    await session.command(base64(encoder.encode(appPassword)), 235);
    await session.command(`MAIL FROM:<${email}>`, 250);
    await session.command(`RCPT TO:<${to}>`, 250);
    // Conservatively retain ambiguity once DATA is attempted, even if its reply is lost.
    dataStarted = true;
    await session.command("DATA", 354);
    await session.write(data);
    await session.expect(250);
    try { await session.command("QUIT", 221); } catch { /* Final 250 already confirms acceptance. */ }
    return { status: "sent", messageId, smtpCode: 250 };
  } catch (error) {
    if (error instanceof SmtpRejected) return { status: "failed", reason: "rejected", messageId, smtpCode: error.code };
    return { status: dataStarted ? "uncertain" : "failed", reason: "transport", messageId };
  } finally { await session?.close(); }
}
