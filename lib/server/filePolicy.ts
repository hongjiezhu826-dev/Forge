import { DomainError } from "./httpErrors";

export type FilePolicyProfile =
  | "operations"
  | "recruitment"
  | "qualification"
  | "compensation"
  | "message"
  | "deliverable"
  | "knowledge"
  | "resume"
  | "avatar"
  | "generated-export";

export type FileInspection = {
  extension: string;
  contentType: string;
  disposition: "inline" | "attachment";
  inlineEligible: boolean;
  reason: "safe-image" | "pdf" | "plain-text" | "forced-attachment";
};

const INLINE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "pdf", "txt", "md", "csv", "log"]);
const HTML_EXTENSIONS = new Set(["html", "htm"]);
const STRUCTURED_ATTACHMENT_EXTENSIONS = new Set(["json", "xml", "rtf", "eml", ...HTML_EXTENSIONS]);
const ARCHIVE_ATTACHMENT_EXTENSIONS = new Set(["zip", "doc", "docx", "xls", "xlsx", "ppt", "pptx"]);
const TEXT_EXTENSIONS = new Set(["txt", "md", "csv", "log", ...STRUCTURED_ATTACHMENT_EXTENSIONS]);
const SANDBOX_CSP = "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'";
const PROFILE_EXTENSIONS: Record<FilePolicyProfile, ReadonlySet<string>> = {
  operations: new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "json", "txt", "md", "ppt", "pptx", "png", "jpg", "jpeg", "webp", "zip", ...HTML_EXTENSIONS]),
  recruitment: new Set(["pdf", "doc", "docx", "xlsx", "pptx", "txt", "md", "csv"]),
  qualification: new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "json", "rtf", "png", "jpg", "jpeg", ...HTML_EXTENSIONS]),
  compensation: new Set(["pdf", "docx", "xlsx", "pptx", "txt", "md", "csv", "json", "xml", "rtf", "log", "eml", ...HTML_EXTENSIONS]),
  message: new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt", "md", "png", "jpg", "jpeg", "webp", "zip"]),
  deliverable: new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt", "md", "json", "xml", "rtf", "log", "eml", "html", "htm", "png", "jpg", "jpeg", "webp", "zip"]),
  knowledge: new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt", "md", "json", "xml", "rtf", "log", "eml", "png", "jpg", "jpeg", "webp", ...HTML_EXTENSIONS]),
  resume: new Set(["pdf", "doc", "docx", "rtf", "txt"]),
  avatar: new Set(["png", "jpg", "jpeg", "webp"]),
  "generated-export": new Set(["csv"]),
};

const CANONICAL_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  log: "text/plain; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  rtf: "application/rtf",
  eml: "message/rfc822",
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d];
const ZIP_SIGNATURE = [0x50, 0x4b];
const LEGACY_OFFICE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function fileTypeNotAllowed(): never {
  throw new DomainError({
    code: "FILE_TYPE_NOT_ALLOWED",
    status: 400,
    publicMessage: "不支持此文件类型。",
    reasonCode: "file_type_not_allowed",
  });
}

function fileSignatureMismatch(): never {
  throw new DomainError({
    code: "FILE_SIGNATURE_MISMATCH",
    status: 400,
    publicMessage: "文件内容与扩展名不匹配。",
    reasonCode: "file_signature_mismatch",
  });
}

function startsWithBytes(value: Uint8Array, signature: readonly number[]): boolean {
  return value.byteLength >= signature.length && signature.every((byte, index) => value[index] === byte);
}

function hasWebpSignature(value: Uint8Array): boolean {
  return value.byteLength >= 12
    && startsWithBytes(value, [0x52, 0x49, 0x46, 0x46])
    && value[8] === 0x57
    && value[9] === 0x45
    && value[10] === 0x42
    && value[11] === 0x50;
}

function hasTrustedSignature(extension: string, value: Uint8Array, size: number): boolean {
  if (extension === "png") return startsWithBytes(value, PNG_SIGNATURE);
  if (extension === "jpg" || extension === "jpeg") return startsWithBytes(value, JPEG_SIGNATURE);
  if (extension === "webp") return hasWebpSignature(value);
  if (extension === "pdf") return startsWithBytes(value, PDF_SIGNATURE);
  if (["zip", "docx", "xlsx", "pptx"].includes(extension)) return startsWithBytes(value, ZIP_SIGNATURE);
  if (["doc", "xls", "ppt"].includes(extension)) return startsWithBytes(value, LEGACY_OFFICE_SIGNATURE);
  if (HTML_EXTENSIONS.has(extension)) {
    if (value.some((byte) => byte < 32 && ![9, 10, 12, 13].includes(byte))) return false;
    // The inspected prefix may end partway through a UTF-8 character.
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(value, { stream: value.length < size });
    } catch {
      return false;
    }
    return true;
  }
  if (TEXT_EXTENSIONS.has(extension)) return !value.includes(0);
  return true;
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/gu, (character) =>
    `%${character.codePointAt(0)?.toString(16).toUpperCase() ?? ""}`,
  );
}

export function normalizeFilename(value: string): string {
  const normalized = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, "")
    .replace(/[\ud800-\udfff]/gu, "�")
    .trim();
  const filename = normalized || "download";
  const maxLength = 240;
  if (filename.length <= maxLength) return filename;
  const leafStart = Math.max(filename.lastIndexOf("/"), filename.lastIndexOf("\\"));
  const extensionStart = filename.lastIndexOf(".");
  const suffix = extensionStart > leafStart + 1 && filename.length - extensionStart <= 32
    ? filename.slice(extensionStart)
    : "";
  let prefix = filename.slice(0, maxLength - suffix.length);
  const trailingCodeUnit = prefix.charCodeAt(prefix.length - 1);
  if (trailingCodeUnit >= 0xd800 && trailingCodeUnit <= 0xdbff) prefix = prefix.slice(0, -1);
  return `${prefix}${suffix}`;
}

export function extensionFromFilename(value: string): string {
  const filename = normalizeFilename(value);
  const leaf = filename.replace(/\\/gu, "/").split("/").at(-1) ?? filename;
  const separator = leaf.lastIndexOf(".");
  return separator > 0 && separator < leaf.length - 1 ? leaf.slice(separator + 1).toLowerCase() : "";
}

export function canonicalMimeForFilename(value: string): string {
  const extension = extensionFromFilename(value);
  if (!extension || !Object.hasOwn(CANONICAL_MIME, extension)) fileTypeNotAllowed();
  return CANONICAL_MIME[extension];
}

export function inspectFile(input: {
  filename: string;
  bytes?: Uint8Array;
  profile: FilePolicyProfile;
  size: number;
}): FileInspection {
  const extension = extensionFromFilename(input.filename);
  if (!Object.hasOwn(PROFILE_EXTENSIONS, input.profile)) fileTypeNotAllowed();
  if (!extension || !PROFILE_EXTENSIONS[input.profile].has(extension)) fileTypeNotAllowed();

  const contentType = canonicalMimeForFilename(input.filename);
  if (input.bytes !== undefined && !(input.bytes instanceof Uint8Array)) fileSignatureMismatch();
  const prefix = input.bytes?.subarray(0, 4096);
  if (prefix && !hasTrustedSignature(extension, prefix, input.size)) fileSignatureMismatch();

  const validSize = Number.isSafeInteger(input.size) && input.size >= 0;
  const trustedPrefix = validSize
    && prefix !== undefined
    && prefix.byteLength <= input.size
    && (input.size === 0 ? prefix.byteLength === 0 : prefix.byteLength > 0);
  const forcedAttachment = STRUCTURED_ATTACHMENT_EXTENSIONS.has(extension)
    || ARCHIVE_ATTACHMENT_EXTENSIONS.has(extension);
  const inlineEligible = trustedPrefix && !forcedAttachment && INLINE_EXTENSIONS.has(extension);
  if (!inlineEligible) {
    return {
      extension,
      contentType,
      disposition: "attachment",
      inlineEligible: false,
      reason: "forced-attachment",
    };
  }

  const reason: FileInspection["reason"] = extension === "pdf"
    ? "pdf"
    : ["png", "jpg", "jpeg", "webp"].includes(extension)
      ? "safe-image"
      : "plain-text";
  return { extension, contentType, disposition: "inline", inlineEligible: true, reason };
}

export function buildFileResponseHeaders(input: {
  filename: string;
  inspection: FileInspection;
  previewRequested: boolean;
  contentLength?: number;
}): Headers {
  const filename = normalizeFilename(input.filename);
  const inline = input.previewRequested && input.inspection.inlineEligible;
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeRfc5987(filename)}`,
    "Content-Type": input.inspection.contentType,
    "X-Content-Type-Options": "nosniff",
  });
  if (input.contentLength !== undefined && Number.isInteger(input.contentLength) && input.contentLength >= 0) {
    headers.set("Content-Length", String(input.contentLength));
  }
  if (inline || HTML_EXTENSIONS.has(input.inspection.extension)) headers.set("Content-Security-Policy", SANDBOX_CSP);
  return headers;
}
