import { connect } from "cloudflare:sockets";
import { containsResumeKeyword } from "./recruitment/mailFilter";

const IMAP_HOST = "imap.feishu.cn";
const IMAP_PORT = 993;
const MAX_RESPONSE_BYTES = 24 * 1024 * 1024;
const MAX_MESSAGE_BYTES = 20 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 25_000;

export type FeishuImapAttachment = {
  id: string;
  filename: string;
  contentType: string;
  bytes: ArrayBuffer;
};

import { mailHtmlText, mailApplicationFields } from "../lib/recruitment/mailBodyText";

export type FeishuImapMessage = {
  uid: string;
  messageId: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  receivedAt: string;
  bodyText: string;
  applicationFields?: string;
  hasResumeKeyword?: boolean;
  attachments: FeishuImapAttachment[];
};

type MailboxInput = {
  email: string;
  appPassword: string;
  folder?: string;
};

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, from = 0) {
  outer: for (let index = from; index <= haystack.length - needle.length; index += 1) {
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) continue outer;
    }
    return index;
  }
  return -1;
}

function quoteImap(value: string) {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, "")}"`;
}

function readableError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  if (/authentication|login failed|invalid credential|AUTHENTICATIONFAILED/i.test(message)) {
    return "邮箱地址或飞书专用密码不正确，请重新生成专用密码后再试。";
  }
  if (/timeout|timed out/i.test(message)) return "连接飞书邮箱超时，请稍后再试。";
  return message || "无法连接飞书邮箱。";
}

class ImapSession {
  private socket = connect(
    { hostname: IMAP_HOST, port: IMAP_PORT },
    { secureTransport: "on", allowHalfOpen: false },
  );
  private reader = this.socket.readable.getReader();
  private writer = this.socket.writable.getWriter();
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array();
  private storage: Uint8Array<ArrayBufferLike> = new Uint8Array();
  private sequence = 0;
  private closed = false;
  private deadline = Date.now() + 120_000;
  uidValidity = "";

  async open(input: MailboxInput) {
    await this.withTimeout(this.socket.opened, "连接飞书邮箱超时。请检查网络后重试。");
    const greeting = await this.readLine();
    if (!/^\* (OK|PREAUTH)\b/i.test(greeting)) throw new Error("飞书邮箱没有接受连接，请稍后再试。");
    if (!/^\* PREAUTH\b/i.test(greeting)) {
      await this.command(`LOGIN ${quoteImap(input.email)} ${quoteImap(input.appPassword)}`, 256 * 1024);
    }
    const selected=await this.command(`SELECT ${quoteImap(input.folder || "INBOX")}`, 512 * 1024);
    this.uidValidity=/\[UIDVALIDITY (\d+)\]/i.exec(new TextDecoder().decode(selected))?.[1]??"";
  }

  async listRecentUids(limit = 10, after = "") {
    const response = await this.command("UID SEARCH ALL", 2 * 1024 * 1024);
    const text = new TextDecoder().decode(response);
    const uids: string[] = [];
    for (const match of text.matchAll(/^\* SEARCH(?:\s+([\d\s]+))?\r?$/gim)) {
      for (const value of (match[1] || "").trim().split(/\s+/)) {
        if (/^\d+$/.test(value)) uids.push(value);
      }
    }
    const ordered=[...new Set(uids)].sort((a,b)=>Number(a)-Number(b));
    const count=Math.max(1,Math.min(limit,80));
    return after ? ordered.filter(uid=>Number(uid)>Number(after)).slice(0,count) : ordered.slice(-count);
  }

  async fetchMessage(uid: string) {
    if (!/^\d+$/.test(uid)) throw new Error("邮件编号无效。");
    const metadata = await this.command(`UID FETCH ${uid} (UID RFC822.SIZE)`, 256 * 1024);
    const declaredSize = Number(/\bRFC822\.SIZE\s+(\d+)/i.exec(new TextDecoder().decode(metadata))?.[1]);
    if (!Number.isFinite(declaredSize) || declaredSize <= 0) throw new Error(`邮件 ${uid} 没有返回有效大小。`);
    if (declaredSize > MAX_MESSAGE_BYTES) {
      throw Object.assign(new Error(`邮件 ${uid} 超过 20MB，已跳过自动读取。`), { code: "IMAP_MESSAGE_TOO_LARGE" });
    }
    const response = await this.command(`UID FETCH ${uid} (UID RFC822.SIZE BODY.PEEK[])`, MAX_RESPONSE_BYTES);
    const head = new TextDecoder().decode(response.subarray(0, Math.min(response.byteLength, 16_384)));
    const literal = /\{(\d+)\}\r\n/.exec(head);
    if (!literal || literal.index === undefined) throw new Error(`邮件 ${uid} 没有返回完整内容。`);
    const byteLength = Number(literal[1]);
    if (!Number.isFinite(byteLength) || byteLength <= 0 || byteLength > MAX_MESSAGE_BYTES) {
      throw new Error(`邮件 ${uid} 超过 20MB，已跳过自动读取。`);
    }
    const start = new TextEncoder().encode(head.slice(0, literal.index + literal[0].length)).byteLength;
    if (start + byteLength > response.byteLength) throw new Error(`邮件 ${uid} 内容不完整，请重试。`);
    return parseRawMessage(uid, response.slice(start, start + byteLength));
  }

  async close(graceful = true) {
    if (this.closed) return;
    if (graceful) {
      try { await this.command("LOGOUT", 128 * 1024); } catch { /* connection may already be closed */ }
    }
    this.closed = true;
    try { this.reader.releaseLock(); } catch { /* no-op */ }
    try { this.writer.releaseLock(); } catch { /* no-op */ }
    try { await this.socket.close(); } catch { /* no-op */ }
  }

  private async command(command: string, maxBytes: number) {
    const tag = `F${String(++this.sequence).padStart(4, "0")}`;
    await this.withTimeout(this.writer.write(new TextEncoder().encode(`${tag} ${command}\r\n`)), "向飞书邮箱发送请求超时。");
    const response = await this.readTagged(tag, maxBytes);
    const tail = new TextDecoder().decode(response.subarray(Math.max(0, response.byteLength - 2_048)));
    const result = new RegExp(`(?:^|\\r?\\n)${tag}\\s+(OK|NO|BAD)\\b([^\\r\\n]*)\\r?\\n$`, "i").exec(tail);
    if (!result) throw new Error("飞书邮箱返回了无法识别的结果。");
    if (result[1].toUpperCase() !== "OK") throw new Error(result[2]?.trim() || "飞书邮箱拒绝了本次操作。");
    return response;
  }

  private async readLine() {
    const newline = new Uint8Array([13, 10]);
    while (true) {
      const index = indexOfBytes(this.buffer, newline);
      if (index >= 0) {
        const line = new TextDecoder().decode(this.buffer.slice(0, index));
        this.buffer = this.buffer.slice(index + 2);
        return line;
      }
      await this.readMore(256 * 1024);
    }
  }

  private async readTagged(tag: string, maxBytes: number) {
    const newline = new Uint8Array([13, 10]);
    let lineStart = 0;
    let scanFrom = 0;
    let literalBytes = 0;
    while (true) {
      if (literalBytes) {
        if (this.buffer.length < lineStart + literalBytes) { await this.readMore(maxBytes); continue; }
        lineStart += literalBytes;
        scanFrom = lineStart;
        literalBytes = 0;
      }
      const lineEnd = indexOfBytes(this.buffer, newline, scanFrom);
      if (lineEnd >= 0) {
        const line = new TextDecoder().decode(this.buffer.subarray(lineStart, lineEnd));
        if (line.startsWith(`${tag} `)) {
          const consumed = lineEnd + 2;
          const response = this.buffer.slice(0, consumed);
          this.buffer = this.buffer.slice(consumed);
          return response;
        }
        literalBytes = Number(/\{(\d+)\+?\}$/.exec(line)?.[1] ?? 0);
        lineStart = lineEnd + 2;
        scanFrom = lineStart;
        if (lineStart + literalBytes > maxBytes) throw new Error("邮件内容过大，已停止读取以保护站点运行。");
        continue;
      }
      scanFrom = Math.max(lineStart, this.buffer.length - 1);
      await this.readMore(maxBytes);
    }
  }

  private async readMore(maxBytes: number) {
    const result = await this.withTimeout(this.reader.read(), "读取飞书邮箱超时，请稍后重试。");
    if (result.done || !result.value) throw new Error("飞书邮箱提前断开了连接。");
    const length = this.buffer.byteLength + result.value.byteLength;
    if (length > maxBytes) throw new Error("邮件内容过大，已停止读取以保护站点运行。 ");
    if (this.storage.length < length) {
      const storage = new Uint8Array(Math.min(maxBytes, Math.max(length, this.storage.length * 2, 4096)));
      storage.set(this.buffer);
      this.storage = storage;
    } else if (this.buffer.buffer !== this.storage.buffer) {
      this.storage.set(this.buffer);
    }
    this.storage.set(result.value, this.buffer.byteLength);
    this.buffer = this.storage.subarray(0, length);
  }

  private async withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), Math.max(1,Math.min(COMMAND_TIMEOUT_MS,this.deadline-Date.now()))); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

function bytesFromBinaryString(value: string) {
  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) bytes[index] = value.charCodeAt(index) & 0xff;
  return bytes;
}

function decodeBase64(value: string) {
  const clean = value.replace(/\s+/g, "");
  const binary = atob(clean);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeQuotedPrintable(value: string, headerMode = false) {
  const normalized = value.replace(/=\r?\n/g, "");
  const output: number[] = [];
  for (let index = 0; index < normalized.length; index += 1) {
    if (headerMode && normalized[index] === "_") { output.push(32); continue; }
    const hex = normalized.slice(index + 1, index + 3);
    if (normalized[index] === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      output.push(Number.parseInt(hex, 16));
      index += 2;
    } else {
      output.push(normalized.charCodeAt(index) & 0xff);
    }
  }
  return new Uint8Array(output);
}

function decodeText(bytes: Uint8Array, charset = "utf-8") {
  const normalized = charset.trim().replace(/^['"]|['"]$/g, "").toLowerCase() || "utf-8";
  try { return new TextDecoder(normalized).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

function decodeHeaderWords(value: string) {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_whole, charset: string, mode: string, payload: string) => {
    try {
      return decodeText(mode.toLowerCase() === "b" ? decodeBase64(payload) : decodeQuotedPrintable(payload, true), charset);
    } catch { return payload; }
  }).replace(/\?=\s+=\?/g, "?==?");
}

function splitHeaderBody(value: string) {
  const match = /\r?\n\r?\n/.exec(value);
  if (!match || match.index === undefined) return { header: value, body: "" };
  return { header: value.slice(0, match.index), body: value.slice(match.index + match[0].length) };
}

function headersFrom(value: string) {
  const output = new Map<string, string>();
  const unfolded = value.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const next = line.slice(separator + 1).trim();
    output.set(key, output.has(key) ? `${output.get(key)}, ${next}` : next);
  }
  return output;
}

function parameter(value: string, name: string) {
  const extended = new RegExp(`(?:^|;)\\s*${name}\\*=([^;]+)`, "i").exec(value)?.[1]?.trim();
  if (extended) {
    const raw = extended.replace(/^['"]|['"]$/g, "");
    const match = /^([^']*)'[^']*'(.*)$/.exec(raw);
    try { return decodeURIComponent(match?.[2] || raw); } catch { return match?.[2] || raw; }
  }
  const regular = new RegExp(`(?:^|;)\\s*${name}=(?:"([^"]*)"|([^;]+))`, "i").exec(value);
  return decodeHeaderWords((regular?.[1] || regular?.[2] || "").trim());
}

function transferBytes(body: string, encoding: string) {
  if (/base64/i.test(encoding)) return decodeBase64(body);
  if (/quoted-printable/i.test(encoding)) return decodeQuotedPrintable(body);
  return bytesFromBinaryString(body.replace(/\r?\n$/, ""));
}

function parseAddress(value: string) {
  const decoded = decodeHeaderWords(value || "");
  const angle = /^(.*?)<([^>]+)>/.exec(decoded);
  const email = (angle?.[2] || decoded.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || "").trim();
  const name = (angle?.[1] || "").replace(/^['"]|['"]$/g, "").trim();
  return { name, email };
}

function parseMimePart(raw: string, uid: string, attachments: FeishuImapAttachment[], textParts: string[], htmlParts: string[]) {
  const { header, body } = splitHeaderBody(raw);
  const headers = headersFrom(header);
  const contentType = headers.get("content-type") || "text/plain; charset=utf-8";
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  const disposition = headers.get("content-disposition") || "";
  const boundary = parameter(contentType, "boundary");
  if (mediaType.startsWith("multipart/") && boundary) {
    const delimiter = `--${boundary}`;
    for (const segment of body.split(delimiter).slice(1)) {
      if (segment.startsWith("--")) break;
      parseMimePart(segment.replace(/^\r?\n/, "").replace(/\r?\n$/, ""), uid, attachments, textParts, htmlParts);
    }
    return;
  }
  const filename = parameter(disposition, "filename") || parameter(contentType, "name");
  const encoding = headers.get("content-transfer-encoding") || "";
  let bytes: Uint8Array;
  try { bytes = transferBytes(body, encoding); } catch { return; }
  const extension = filename.toLowerCase().split(".").pop() || "";
  const isInline = /\binline\b/i.test(disposition);
  if (filename && !isInline && ["pdf", "doc", "docx", "rtf", "txt"].includes(extension)) {
    const copy = bytes.slice();
    attachments.push({
      id: `${uid}:${attachments.length + 1}`,
      filename: filename.slice(0, 500),
      contentType: mediaType || "application/octet-stream",
      bytes: copy.buffer,
    });
    return;
  }
  const charset = parameter(contentType, "charset") || "utf-8";
  if (mediaType === "text/plain" && !filename) textParts.push(decodeText(bytes, charset));
  if (mediaType === "text/html" && !filename) htmlParts.push(mailHtmlText(decodeText(bytes, charset)));
}

function parseRawMessage(uid: string, bytes: Uint8Array): FeishuImapMessage {
  const raw = new TextDecoder("windows-1252").decode(bytes);
  const { header } = splitHeaderBody(raw);
  const headers = headersFrom(header);
  const attachments: FeishuImapAttachment[] = [];
  const textParts: string[] = [];
  const htmlParts: string[] = [];
  parseMimePart(raw, uid, attachments, textParts, htmlParts);
  const sender = parseAddress(headers.get("from") || "");
  const date = Date.parse(headers.get("date") || "");
  const subject = decodeHeaderWords(headers.get("subject") || "无主题邮件");
  return {
    uid,
    messageId: (headers.get("message-id") || `imap:${uid}`).replace(/[<>]/g, "").slice(0, 500),
    senderName: sender.name.slice(0, 240),
    senderEmail: sender.email.slice(0, 320),
    subject: subject.slice(0, 600),
    receivedAt: Number.isFinite(date) ? new Date(date).toISOString() : new Date().toISOString(),
    bodyText: (textParts.join("\n") || htmlParts.join("\n")).replace(/\u0000/g, "").trim().slice(0, 24_000),
    applicationFields: mailApplicationFields(...textParts, ...htmlParts),
    hasResumeKeyword: containsResumeKeyword(subject, ...textParts, ...htmlParts, ...attachments.map(attachment => attachment.filename)),
    attachments,
  };
}

export async function testFeishuImapConnection(input: MailboxInput) {
  const session = new ImapSession();
  let opened = false;
  try {
    await session.open(input);
    opened = true;
  } catch (error) {
    throw new Error(readableError(error));
  } finally {
    await session.close(opened);
  }
}

export async function openFeishuImapMailbox(input: MailboxInput) {
  const session = new ImapSession();
  try {
    await session.open(input);
  } catch (error) {
    await session.close(false);
    throw new Error(readableError(error));
  }
  return {
    uidValidity: session.uidValidity,
    listRecentUids: (limit?: number, after?:string) => session.listRecentUids(limit,after),
    fetchMessage: (uid: string) => session.fetchMessage(uid),
    close: () => session.close(),
  };
}
