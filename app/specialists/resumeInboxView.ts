import type { ChoiceOption } from "../components/ui/ChoiceSelect";
import type { RecruitmentLibraryRecord } from "./specialistTypes";
import type { MailAnalysisVersion } from '../../lib/recruitment/mailAnalysisReport';

export type MailInboxItem = {
  id: string;
  detailDeferred?: boolean;
  analysisHistory?: MailAnalysisVersion[];
  mailboxOwnerUsername?: string;
  canManage?: boolean;
  canRemoveOriginal?: boolean;
  senderName: string;
  senderEmail: string;
  subject: string;
  receivedAt: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  status: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  resumeExcerpt: string;
  linkedJobIds: string[];
  suggestedJobIds: string[];
  duplicateTalentIds: string[];
  duplicateMatches?: Array<{ id: string; name: string; reasons: string[]; candidateId?: string }>;
  jobDecision?: "auto" | "manual" | "reserve" | "pending";
  jobReason?: string;
  automaticPositionAvailable?: boolean;
  candidateId?: string;
  applicationId?: string;
  talentRecordId: string;
  reviewNote: string;
  errorMessage: string;
  attemptCount: number;
  reviewedBy: string;
  reviewedAt: string;
  downloadHref: string;
  createdAt: string;
  updatedAt: string;
};

export function isScreeningPosition(job: RecruitmentLibraryRecord) {
  return job.status === "active" && (!job.payload?.positionStatus || job.payload.positionStatus === "active");
}

export function historicalPositionStatus(job: RecruitmentLibraryRecord) {
  if (job.status === "archived" || job.payload?.positionStatus === "archived") return "已归档";
  return job.payload?.positionStatus === "paused" ? "已暂停" : "";
}

export function jobOption(job: RecruitmentLibraryRecord): ChoiceOption {
  const organization = [job.payload?.businessUnit, job.payload?.department].filter(Boolean).join(" / ");
  return { value: job.id, label: job.title, detail: [organization, historicalPositionStatus(job)].filter(Boolean).join(" · ") };
}

export function jobLabel(job: RecruitmentLibraryRecord) {
  return [job.title, jobOption(job).detail].filter(Boolean).join(" · ");
}

export function duplicateIds(item: MailInboxItem) {
  return [...new Set([...(item.duplicateTalentIds || []), ...(item.duplicateMatches || []).map(match => match.id)])];
}

export function inboxStatusTone(status: string): "neutral" | "draft" | "success" | "warning" {
  if (["connected", "approved", "merged", "succeeded"].includes(status)) return "success";
  if (["duplicate", "blocked", "error", "rejected", "failed", "partial"].includes(status)) return "warning";
  if (["configured", "needs_review", "running"].includes(status)) return "draft";
  return "neutral";
}

export function statusCopy(status: string) {
  return ({
    needs_review: "待人工确认",
    duplicate: "疑似重复",
    blocked: "风险拦截",
    error: "处理失败",
    approved: "已入人才库",
    merged: "已合并",
    ignored: "已忽略",
    rejected: "已淘汰",
  } as Record<string, string>)[status] || status;
}

export type InboxQueue = "open" | "processed" | "unlinked" | "duplicate" | "all";
export type InboxFilters = { query: string; position: string; source: string };
export const EMPTY_INBOX_FILTERS: InboxFilters = { query: "", position: "", source: "" };
export const INBOX_PAGE_SIZE = 6;

export function matchesQueue(item: MailInboxItem, queue: InboxQueue): boolean {
  switch (queue) {
    case "open": return ["needs_review", "duplicate", "blocked", "error"].includes(item.status);
    case "processed": return ["approved", "merged", "ignored", "rejected"].includes(item.status);
    case "duplicate": return item.status === "duplicate" || (matchesQueue(item, "open") && duplicateIds(item).length > 0);
    default: return true;
  }
}

export function resumeName(item: MailInboxItem) {
  return item.candidateName || item.fileName || "姓名待核对";
}

export function sourceKey(item: MailInboxItem) {
  return item.senderEmail || item.senderName;
}

export function positionSummary(item: MailInboxItem, jobs: Map<string, RecruitmentLibraryRecord>, format: "compact" | "full" = "compact") {
  const related = (ids: string[]) => ids.map(id => jobs.get(id)).filter(job => job !== undefined);
  const labels = (positions: RecruitmentLibraryRecord[]) => {
    if (format === "full") return positions.map(jobLabel).join("、");
    const preferred = positions.find(isScreeningPosition) ?? positions[0];
    const label = [preferred.title, historicalPositionStatus(preferred)].filter(Boolean).join(" · ");
    return positions.length > 1 ? `${label} 等 ${positions.length} 个岗位` : label;
  };
  const linked = related(item.linkedJobIds);
  if (linked.length) return labels(linked);
  if (item.jobDecision === "reserve") return "人才储备";
  if (item.linkedJobIds.length) return "原关联岗位待核对";
  const suggested = related(item.suggestedJobIds);
  if (item.automaticPositionAvailable && suggested.length) {
    const automatic = format === "compact" ? suggested.find(isScreeningPosition) ?? suggested[0] : suggested[0];
    return `待自动关联 · ${labels([automatic])}`;
  }
  return suggested.length ? `待核对 · ${labels(suggested)}` : "岗位待确认";
}

export function filterInboxRows(rows: MailInboxItem[], filters: InboxFilters, jobs: Map<string, RecruitmentLibraryRecord>) {
  const keyword = filters.query.trim().toLocaleLowerCase();
  return rows.filter(item => {
    const positionIds = [...item.linkedJobIds, ...item.suggestedJobIds];
    if (filters.position && !positionIds.includes(filters.position)) return false;
    if (filters.source && sourceKey(item) !== filters.source) return false;
    if (!keyword) return true;
    const relatedJobs = positionIds.map(id => jobs.get(id)).filter(job => job !== undefined);
    return [item.candidateName, item.fileName, item.subject, item.senderName, item.senderEmail,
      item.mailboxOwnerUsername, ...relatedJobs.map(jobLabel)].some(value => value?.toLocaleLowerCase().includes(keyword));
  }).sort((left, right) => (Date.parse(right.receivedAt) || 0) - (Date.parse(left.receivedAt) || 0));
}

export function receivedLabel(value: string, compact = false) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { year: compact ? undefined : "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false });
}

export function selectedResumeCsv(items: MailInboxItem[], jobs: Map<string, RecruitmentLibraryRecord>) {
  const rows = [["候选人", "岗位与投递线索", "收件时间", "处理状态"], ...items.map(item => [
    item.candidateName, positionSummary(item, jobs, "full"), receivedLabel(item.receivedAt), statusCopy(item.status),
  ])];
  const quote = (text: string) => {
    const literal = /^[\s\uFEFF]*[=+@-]/u.test(text) ? "'" + text : text;
    return '"' + literal.replaceAll('"', '""') + '"';
  };
  return rows.map(row => row.map(quote).join(",")).join("\r\n");
}
