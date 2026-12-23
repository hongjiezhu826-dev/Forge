import { env } from "cloudflare:workers";
import type { InboxRow, FitAnalysis } from "./types";

export function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

export async function initialize(db: D1Database) {
  await db.prepare("SELECT account_group_id,execution_scope FROM recruitment_mail_connections LIMIT 0").all();
}

export function clip(value: unknown, max = 6_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function jsonArray(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function fromBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(normalized.length + ((4 - normalized.length % 4) % 4), "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function feishuJson(url: string, accessToken: string) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || Number(payload.code || 0) !== 0) throw new Error(clip(payload.msg, 800) || `飞书接口请求失败（${response.status}）。`);
  return payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : {};
}

export function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function list(value: unknown) {
  return Array.isArray(value) ? value : [];
}

export function publicInbox(row: InboxRow, analysis: FitAnalysis & { jobId?: string; jobTitle?: string; model?: string; generatedAt?: string } | null = null) {
  return {
    id: row.id,
    ...(row.mailbox_owner_username && row.source_owned !== undefined ? {
      mailboxOwnerUsername:row.mailbox_owner_username,canManage:true,canRemoveOriginal:Boolean(row.source_owned),
    } : {}),
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    subject: row.subject,
    receivedAt: row.received_at,
    fileName: row.file_name,
    contentType: row.content_type,
    fileSize: Number(row.file_size) || 0,
    status: row.status,
    candidateName: row.candidate_name,
    candidateEmail: row.candidate_email,
    candidatePhone: row.candidate_phone,
    resumeExcerpt: row.resume_excerpt,
    linkedJobIds: jsonArray(row.linked_job_ids),
    suggestedJobIds: jsonArray(row.suggested_job_ids),
    jobDecision: row.job_decision || "pending",
    jobReason: row.job_reason || "",
    duplicateTalentIds: jsonArray(row.duplicate_talent_ids),
    talentRecordId: row.talent_record_id,
    reviewNote: row.review_note,
    errorMessage: row.error_message,
    attemptCount: Number(row.attempt_count) || 0,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    downloadHref: row.object_key ? `/api/recruitment-mail/file?id=${encodeURIComponent(row.id)}` : "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    analysis,
  };
}
