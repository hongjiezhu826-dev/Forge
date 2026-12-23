import { mailHtmlText, mailApplicationFields } from "../../../lib/recruitment/mailBodyText";
import { withEnterpriseFileIo } from "../../accountGroupDeletion/fileIo";
import type { TenantScope } from "../../accountGroupTypes";
import { tenantObjectKey } from "../../tenantScope";
import { mailAccess, mailConnectionCheck, commitMailChange } from "../mailTenancy";
import { isRecruitmentPlatformEmail } from "../mailFilter";
import { evaluateIncomingPosition, mailCatalogCheck, type CatalogPosition } from "../mailPositionCatalog";
import { recruitmentPlatformApplicationSubject } from "../mailPositionIntent";
import { env } from "cloudflare:workers";
import { inspectFile, normalizeFilename } from "../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../lib/server/fileStorage";
import { enqueueTenantFileCompensation, tenantObjectKeyReferenceCheck } from "../../fileCompensations";
import type { FeishuImapAttachment, FeishuImapMessage } from "../../feishuImap";
import { findDuplicateTalents } from "./duplicates";
import { findSuggestedJobs } from "./positions";
import { clip, fromBase64Url, feishuJson, record, list } from "./shared";
import type { ConnectionRow, FeishuAttachment } from "./types";

export function decodeMailBody(value: unknown, maxLength = 24_000) {
  const raw = clip(value, Number.MAX_SAFE_INTEGER);
  if (!raw) return "";
  try {
    const decoded = new TextDecoder().decode(fromBase64Url(raw)).replace(/\u0000/g, "").trim();
    return decoded && /[\p{L}\p{N}]/u.test(decoded) ? decoded.slice(0, maxLength) : raw.slice(0, maxLength);
  } catch {
    return raw.slice(0, maxLength);
  }
}

export function resumeAttachment(value: unknown): FeishuAttachment | null {
  const item = record(value);
  const id = clip(item.id, 500) || clip(item.attachment_id, 500);
  const filename = clip(item.filename, 500) || clip(item.name, 500);
  const extension = filename.toLowerCase().split(".").pop() || "";
  const isInline = item.is_inline === true;
  if (!id || !filename || isInline || !["pdf", "doc", "docx", "rtf", "txt"].includes(extension)) return null;
  return { id, filename, contentType: clip(item.content_type, 200) || "application/octet-stream", isInline };
}

function isRecruitmentPlatformSender(senderName: string, senderEmail: string) {
  return isRecruitmentPlatformEmail(senderEmail)
    || /boss\s*直聘|bosszhipin|智联招聘|智联求职者|zhaopin|猎聘|liepin|前程无忧|51job|拉勾|lagou|招聘平台|人才平台/i.test(`${senderName} ${senderEmail}`);
}

function isPlatformEmail(value: string) {
  return isRecruitmentPlatformEmail(value)
    || /@(?:[a-z0-9-]+\.)*(?:bosszhipin|zhaopin|liepin|51job|lagou)\.cn$/i.test(value)
    || /^(?:no-?reply|noreply|service|notification|mailer)@/i.test(value);
}

function emailFromText(value: string) {
  const matches = value.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi) || [];
  return matches.map((item) => item.replace(/[.,;:，；：。]+$/, "")).find((item) => !isPlatformEmail(item))?.slice(0, 320) || "";
}

export function inferCandidateName(filename: string, senderName: string, senderEmail: string, subject: string, attachmentText = "") {
  const labelled = attachmentText.match(/(?:姓名|姓\s*名|name)\s*[:：]\s*([\p{L}·•]{2,24})/iu)?.[1];
  if (labelled) return labelled.slice(0, 80);
  const platformName = recruitmentPlatformApplicationSubject(subject)?.name;
  if (platformName) return platformName;

  const subjectPrefix = subject.split(/[|｜丨]/, 1)[0]
    .replace(/^\s*(?:收到简历|候选人|简历)\s*[:：-]?\s*/i, "")
    .trim();
  const honorificName = subjectPrefix.match(/([\u4e00-\u9fff·]{1,8}(?:先生|女士))\s*$/)?.[1];
  if (honorificName) return honorificName.slice(0, 80);
  if (/^[\u4e00-\u9fff·]{2,8}$/.test(subjectPrefix)) return subjectPrefix.slice(0, 80);

  const fileBase = filename.replace(/\.(pdf|docx?|rtf|txt)$/i, "").trim();
  const fileName = fileBase.match(/^(?:简历[-_ ]*)?([\u4e00-\u9fff·]{2,8}(?:先生|女士)?)(?:[-_ ]*(?:简历|resume|cv))?$/i)?.[1];
  if (fileName) return fileName.slice(0, 80);

  const sender = senderName.replace(/\s+/g, " ").trim();
  if (sender && !isRecruitmentPlatformSender(sender, senderEmail) && !/^(hr|招聘|猎头|recruit|talent|unknown)/i.test(sender)) {
    return sender.slice(0, 80);
  }
  return "待确认候选人";
}

function phoneFromText(value: string) {
  return value.match(/(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/)?.[0]?.replace(/[\s-]/g, "").slice(-11) || "";
}

export function candidateDetails(input: {
  filename: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  attachmentText: string;
  mailBody?: string;
}) {
  const platformSender = isRecruitmentPlatformSender(input.senderName, input.senderEmail) || isPlatformEmail(input.senderEmail);
  return {
    name: inferCandidateName(input.filename, input.senderName, input.senderEmail, input.subject, input.attachmentText),
    email: emailFromText(input.attachmentText) || (!platformSender ? input.senderEmail : ""),
    phone: phoneFromText(input.attachmentText) || phoneFromText(input.mailBody || ""),
  };
}

function receivedAt(message: Record<string, unknown>) {
  const raw = clip(message.internal_date, 80) || clip(message.date, 80);
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 1_000_000_000) return new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric).toISOString();
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

class RecruitmentMailAlreadyImported extends Error {}
type MailAttachment = FeishuAttachment | FeishuImapAttachment;

function readResumeAttachmentText(id: string, extension: string, bytes: ArrayBuffer) {
  // 同步时直接读取正文简历和小型文本。其他原件仍在审核时提取正文。
  return id.endsWith(":body") || (extension === "txt" && bytes.byteLength <= 128 * 1024)
    ? new TextDecoder().decode(bytes)
    : "";
}

async function insertInboxObjectReference(db: D1Database, scope: TenantScope, row: ConnectionRow, objectKey: string, statement: D1PreparedStatement, catalog?: CatalogPosition[]) {
  const result = await commitMailChange(db, scope, "mail_import_attachment", row.id, [statement],
    [mailConnectionCheck(db, scope, row), tenantObjectKeyReferenceCheck(db, scope, objectKey), ...(catalog ? [mailCatalogCheck(db, scope, catalog)] : [])]);
  return result[0];
}

async function insertBlockedAttachment(db: D1Database, row: ConnectionRow, messageId: string, message: Record<string, unknown>, attachment: MailAttachment, reason: string, scope: TenantScope) {
  await mailAccess(db, scope.actorUsername, scope);
  const group = scope.accountGroupId;
  const now = new Date().toISOString();
  const from = record(message.head_from);
  const details = candidateDetails({
    filename: attachment.filename,
    senderName: clip(from.name, 240),
    senderEmail: clip(from.mail_address, 320),
    subject: clip(message.subject, 600),
    attachmentText: "",
  });
  await (await commitMailChange(db, scope, "insertBlockedAttachment", row.id, [db.prepare(`INSERT OR IGNORE INTO recruitment_mail_inbox (account_group_id,
    id, connection_id, provider_message_id, attachment_id, smtp_message_id, thread_id, sender_name, sender_email, subject,
    received_at, file_name, content_type, status, candidate_name, candidate_email, error_message, attempt_count,
    last_attempt_at, created_at, updated_at
  ) VALUES (?1,?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'blocked', ?14, ?15, ?16, 1, ?17, ?18, ?19)`).bind(group,`RMI-${crypto.randomUUID()}`, row.id, messageId, attachment.id, clip(message.smtp_message_id, 500), clip(message.thread_id, 500),
      clip(from.name, 240), clip(from.mail_address, 320), clip(message.subject, 600), receivedAt(message), attachment.filename,
      attachment.contentType, details.name, details.email, reason, now, now, now)], [mailConnectionCheck(db, scope, row)]))[0];
}

async function downloadAttachment(row: ConnectionRow, accessToken: string, messageId: string, attachment: FeishuAttachment) {
  const url = new URL(`https://open.feishu.cn/open-apis/mail/v1/user_mailboxes/${encodeURIComponent(row.mailbox_id)}/messages/${encodeURIComponent(messageId)}/attachments/download_url`);
  url.searchParams.append("attachment_ids", attachment.id);
  const urlData = await feishuJson(url.toString(), accessToken);
  const downloadItem = list(urlData.download_urls).map(record).find((item) => clip(item.attachment_id) === attachment.id) || record(list(urlData.download_urls)[0]);
  const downloadUrl = clip(downloadItem.download_url, 8_000);
  if (!downloadUrl) throw new Error(`${attachment.filename} 没有取得可用的下载地址。`);
  const response = await fetch(downloadUrl);
  if (!response.ok) throw new Error(`${attachment.filename} 下载失败（${response.status}）。`);
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 15 * 1024 * 1024) throw new Error(`${attachment.filename} 超过 15MB，已跳过自动入库。`);
  return response.arrayBuffer();
}

export async function importAttachment(db: D1Database, row: ConnectionRow, accessToken: string, messageId: string, message: Record<string, unknown>, attachment: MailAttachment, scope: TenantScope) {
  await mailAccess(db, scope.actorUsername, scope);
  const group = scope.accountGroupId;
  const existing = await db.prepare("SELECT id FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( connection_id=?2 AND provider_message_id=?3 AND attachment_id=?4) ").bind(group,row.id, messageId, attachment.id).first<{ id: string }>();
  if (existing) return "skipped" as const;
  const security = record(message.security_level);
  if (security.is_risk === true || /MALICIOUS|PHISHING|DANGER/i.test(`${security.risk_banner_level || ""} ${security.risk_banner_reason || ""}`)) {
    await insertBlockedAttachment(db, row, messageId, message, attachment, `飞书将该邮件标记为风险邮件：${clip(security.risk_banner_reason, 240) || "需管理员核验"}`, scope);
    return "blocked" as const;
  }
  const bytes = "bytes" in attachment ? attachment.bytes : await downloadAttachment(row, accessToken, messageId, attachment);
  if (bytes.byteLength > 15 * 1024 * 1024) throw new Error(`${attachment.filename} 超过 15MB，已跳过自动入库。`);
  const filename = normalizeFilename(attachment.filename);
  const inspection = inspectFile({
    filename,
    bytes: new Uint8Array(bytes.slice(0, 4096)),
    profile: "resume",
    size: bytes.byteLength,
  });
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const from = record(message.head_from);
  const senderEmail = clip(from.mail_address, 320);
  const senderName = clip(from.name, 240);
  const plainBody = decodeMailBody(message.body_plain_text, Infinity);
  const htmlBody = mailHtmlText(decodeMailBody(message.body_html, Infinity));
  const body = (plainBody || htmlBody).slice(0, 24_000);
  const applicationFields = mailApplicationFields(plainBody, htmlBody);
  const attachmentText = readResumeAttachmentText(attachment.id, inspection.extension, bytes);
  const details = candidateDetails({ filename, senderName, senderEmail, subject: clip(message.subject, 600), attachmentText, mailBody: body });
  const duplicateTalentIds = await findDuplicateTalents(db, row.owner_username, row.id, details.email, details.phone, sha256, scope);
  const prior = await db.prepare("SELECT object_key FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( connection_id=?2 AND sha256=?3 AND object_key <> '' ) LIMIT 1").bind(group,row.id, sha256).first<{ object_key: string }>();
  const objectKey = prior?.object_key || tenantObjectKey(scope, `recruitment-mail/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`);
  const suggestedJobIds = await findSuggestedJobs(db, `${message.subject || ""} ${filename} ${attachmentText.slice(0, 6_000)} ${body.slice(0, 2_000)}`, scope);
  const applicationBody = [applicationFields, plainBody.slice(0, 24_000), htmlBody.slice(0, 24_000)].join("\n");
  const match = await evaluateIncomingPosition(db, scope, String(message.subject || ""), applicationBody, filename);
  const autoJob = match.position;
  const now = new Date().toISOString();
  const status = duplicateTalentIds.length || prior ? "duplicate" : "needs_review";
  const persistInbox = async () => {
    const result = await insertInboxObjectReference(db, scope, row, objectKey, db.prepare(`INSERT OR IGNORE INTO recruitment_mail_inbox (account_group_id,
      id, connection_id, provider_message_id, attachment_id, smtp_message_id, thread_id, sender_name, sender_email, subject,
      received_at, file_name, content_type, file_size, object_key, sha256, status, candidate_name, candidate_email, candidate_phone,
      resume_excerpt, linked_job_ids, suggested_job_ids, duplicate_talent_ids, attempt_count, last_attempt_at, created_at, updated_at, job_decision, job_reason
    ) VALUES (?1,?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?27, ?22, ?23, 1, ?24, ?25, ?26, ?28, ?29) RETURNING id`).bind(group,`RMI-${crypto.randomUUID()}`, row.id, messageId, attachment.id, clip(message.smtp_message_id, 500), clip(message.thread_id, 500),
        senderName, senderEmail, clip(message.subject, 600), receivedAt(message), filename, inspection.contentType,
        bytes.byteLength, objectKey, sha256, status, details.name, details.email, details.phone, attachmentText.slice(0, 20_000),
        JSON.stringify(suggestedJobIds), JSON.stringify(duplicateTalentIds), now, now, now, JSON.stringify(autoJob ? [autoJob.id] : []), autoJob ? "auto" : "pending", match.reason), autoJob ? match.catalog : undefined);
    if (result.results.length !== 1) throw new RecruitmentMailAlreadyImported();
    return status;
  };
  try {
    if (prior?.object_key) {
      await persistInbox();
    } else {
      const bucket = (env as { FILES?: R2Bucket }).FILES;
      if (!bucket) throw new Error("简历原件存储尚未配置。");
      await withEnterpriseFileIo(db, scope, objectKey, () => bucket.put(objectKey, bytes, { httpMetadata: { contentType: inspection.contentType }, customMetadata: { originalName: filename, source: "feishu-mail", accountGroupId: group } }));
      await persistStoredFile({
        bucket,
        objectKey,
        domain: "recruitment-mail",
        persist: persistInbox,
        enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input, db),
      });
    }
  } catch (error) {
    if (error instanceof RecruitmentMailAlreadyImported) return "skipped" as const;
    throw error;
  }
  return status === "duplicate" ? "duplicate" as const : "imported" as const;
}

export async function importImapAttachment(db: D1Database, row: ConnectionRow, message: FeishuImapMessage, attachment: FeishuImapAttachment, scope: TenantScope) {
  await mailAccess(db, scope.actorUsername, scope);
  const group = scope.accountGroupId;
  const messageKey = `imap:${message.uid}`;
  const existing = await db.prepare("SELECT id FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( connection_id=?2 AND (provider_message_id=?3 OR (smtp_message_id=?5 AND ?5<>'')) AND attachment_id=?4) ").bind(group,row.id, messageKey, attachment.id,message.messageId).first<{ id: string }>();
  if (existing) return "skipped" as const;
  if (attachment.bytes.byteLength > 15 * 1024 * 1024) throw new Error(`${attachment.filename} 超过 15MB，已跳过自动入库。`);
  const filename = normalizeFilename(attachment.filename);
  const inspection = inspectFile({
    filename,
    bytes: new Uint8Array(attachment.bytes.slice(0, 4096)),
    profile: "resume",
    size: attachment.bytes.byteLength,
  });
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", attachment.bytes))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const attachmentText = readResumeAttachmentText(attachment.id, inspection.extension, attachment.bytes);
  const details = candidateDetails({
    filename,
    senderName: message.senderName,
    senderEmail: message.senderEmail,
    subject: message.subject,
    attachmentText,
    mailBody: message.bodyText,
  });
  const duplicateTalentIds = await findDuplicateTalents(db, row.owner_username, row.id, details.email, details.phone, sha256, scope);
  const prior = await db.prepare("SELECT object_key FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( connection_id=?2 AND sha256=?3 AND object_key <> '' ) LIMIT 1").bind(group,row.id, sha256).first<{ object_key: string }>();
  const objectKey = prior?.object_key || tenantObjectKey(scope, `recruitment-mail/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`);
  const suggestedJobIds = await findSuggestedJobs(db, `${message.subject} ${filename} ${attachmentText.slice(0, 6_000)} ${message.bodyText.slice(0, 2_000)}`, scope);
  const applicationBody = message.applicationFields ? `${message.applicationFields}\n${message.bodyText}` : message.bodyText;
  const match = await evaluateIncomingPosition(db, scope, message.subject, applicationBody, filename);
  const autoJob = match.position;
  const now = new Date().toISOString();
  const status = duplicateTalentIds.length || prior ? "duplicate" : "needs_review";
  const persistInbox = async () => {
    const result = await insertInboxObjectReference(db, scope, row, objectKey, db.prepare(`INSERT OR IGNORE INTO recruitment_mail_inbox (account_group_id,
      id, connection_id, provider_message_id, attachment_id, smtp_message_id, thread_id, sender_name, sender_email, subject,
      received_at, file_name, content_type, file_size, object_key, sha256, status, candidate_name, candidate_email, candidate_phone,
      resume_excerpt, linked_job_ids, suggested_job_ids, duplicate_talent_ids, attempt_count, last_attempt_at, created_at, updated_at, job_decision, job_reason
    ) VALUES (?1,?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?27, ?22, ?23, 1, ?24, ?25, ?26, ?28, ?29) RETURNING id`).bind(group,`RMI-${crypto.randomUUID()}`, row.id, messageKey, attachment.id, message.messageId, message.messageId,
        message.senderName, message.senderEmail, message.subject, message.receivedAt, filename, inspection.contentType,
        attachment.bytes.byteLength, objectKey, sha256, status, details.name, details.email, details.phone, attachmentText.slice(0, 20_000),
        JSON.stringify(suggestedJobIds), JSON.stringify(duplicateTalentIds), now, now, now, JSON.stringify(autoJob ? [autoJob.id] : []), autoJob ? "auto" : "pending", match.reason), autoJob ? match.catalog : undefined);
    if (result.results.length !== 1) throw new RecruitmentMailAlreadyImported();
    return status;
  };
  try {
    if (prior?.object_key) {
      await persistInbox();
    } else {
      const bucket = (env as { FILES?: R2Bucket }).FILES;
      if (!bucket) throw new Error("简历原件存储尚未配置。");
      await withEnterpriseFileIo(db, scope, objectKey, () => bucket.put(objectKey, attachment.bytes, {
        httpMetadata: { contentType: inspection.contentType },
        customMetadata: { originalName: filename, source: "feishu-imap", accountGroupId: group },
      }));
      await persistStoredFile({
        bucket,
        objectKey,
        domain: "recruitment-mail",
        persist: persistInbox,
        enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input, db),
      });
    }
  } catch (error) {
    if (error instanceof RecruitmentMailAlreadyImported) return "skipped" as const;
    throw error;
  }
  return status === "duplicate" ? "duplicate" as const : "imported" as const;
}
