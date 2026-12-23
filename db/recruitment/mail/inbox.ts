import type { TenantScope } from "../../accountGroupTypes";
import { mailAccess, reviewableInboxRow, mailInboxCheck, mailJobCheck, commitMailChange } from "../mailTenancy";
import { readInboxTalent, prepareRecruitmentInboxProjection } from "../repository/inbox";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { prepareTenantFileCompensationUpsert } from "../../fileCompensations";
import { candidateDetails } from "./parser";
import { publicInboxWithDuplicates } from "./duplicates";
import { getD1, initialize, clip, jsonArray, publicInbox } from "./shared";
import type { InboxRow } from "./types";

export async function updateRecruitmentMailInbox(id: string, value: Record<string, unknown>, username: string, _canManageAll = false, context?: TenantScope | null) {
  void _canManageAll; // 写入以调用方当前的租户授权为准。
  const db = getD1();
  if (!db) return null;

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current = await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!current) return null;
  const ownerConnection=current.connection_id;
  if (typeof value.expectedUpdatedAt === "string" && value.expectedUpdatedAt && value.expectedUpdatedAt !== current.updated_at) throw expectedHttpError("state_conflict");
  const linkedJobIds = Array.isArray(value.linkedJobIds) ? value.linkedJobIds.filter((item): item is string => typeof item === "string").slice(0, 40) : jsonArray(current.linked_job_ids);
  const now = new Date().toISOString();
  if (current.status === "deleted") return null;
  const updated = { ...current, candidate_name: clip(value.candidateName, 160) || current.candidate_name,
    candidate_email: typeof value.candidateEmail === "string" ? clip(value.candidateEmail, 320) : current.candidate_email, candidate_phone: typeof value.candidatePhone === "string" ? clip(value.candidatePhone, 80) : current.candidate_phone,
    job_decision: Array.isArray(value.linkedJobIds) ? (linkedJobIds.length ? "manual" : "reserve") : current.job_decision, job_reason: Array.isArray(value.linkedJobIds) ? "人工选择岗位" : current.job_reason,
    linked_job_ids: JSON.stringify(linkedJobIds), review_note: typeof value.reviewNote === "string" ? clip(value.reviewNote, 2_000) : current.review_note, updated_at: now };
  const approved = ["approved","merged"].includes(current.status) && current.talent_record_id;
  const target = approved ? await readInboxTalent(db,group,current.talent_record_id,current) : null;
  if (approved && !target) throw expectedHttpError("state_conflict");
  const talent=target ? {...target,title:updated.candidate_name,linkedJobIds:[...new Set([...target.linkedJobIds,...linkedJobIds])]} : null;
  if (talent && linkedJobIds.length > 1) throw expectedHttpError("invalid_request");
  const projection = talent ? await prepareRecruitmentInboxProjection(db, { username, role: scope.effectiveRole, accountGroup: scope }, {
    sourceInboxId: id, talent, jobId: Array.isArray(value.linkedJobIds) ? linkedJobIds[0] || "" : "", mode: "update",
    candidate: { name: updated.candidate_name, email: updated.candidate_email, phone: updated.candidate_phone },
  }) : null;

  await commitMailChange(db, scope, "updateRecruitmentMailInbox", id, [db.prepare(`UPDATE recruitment_mail_inbox SET candidate_name=?,candidate_email=?,candidate_phone=?,linked_job_ids=?,review_note=?,updated_at=?,job_decision=?,job_reason=? WHERE account_group_id=? AND id=? AND connection_id=?`)
    .bind(updated.candidate_name, updated.candidate_email, updated.candidate_phone, updated.linked_job_ids, updated.review_note, now, updated.job_decision, updated.job_reason, group, id, ownerConnection), ...(projection?.statements || [])],
    [mailInboxCheck(db, scope, current), mailJobCheck(db, scope, linkedJobIds), ...(projection?.checks || [])],
    [0, ...(projection?.requiredChanges || []).map(index => 1 + index)]);
  return { item: await publicInboxWithDuplicates(db, scope, updated), talent, operatingSystem: projection?.result || null };
}

export async function reextractRecruitmentMailInbox(id: string, username: string, extractedText = "", context?: TenantScope | null, expectedUpdatedAt?: string) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!current || current.status==="deleted") return null;
  const ownerConnection=current.connection_id;
  if (expectedUpdatedAt && expectedUpdatedAt !== current.updated_at) throw expectedHttpError("state_conflict");
  if (!current.object_key) throw new Error("这条记录没有可重新提取的简历原件。");
  const resumeExcerpt = clip(extractedText, 20_000);
  if (!resumeExcerpt) throw new Error("附件没有提取到可读文字；扫描版 PDF 请人工核对原件并补充信息。");
  const details = candidateDetails({
    filename: current.file_name,
    senderName: current.sender_name,
    senderEmail: current.sender_email,
    subject: current.subject,
    attachmentText: resumeExcerpt,
  });
  const now = new Date().toISOString();
  await (await commitMailChange(db, scope, "reextractRecruitmentMailInbox", id, [db.prepare(`UPDATE recruitment_mail_inbox SET candidate_name=?2, candidate_email=?3, candidate_phone=?4, resume_excerpt=?5,
    error_message=CASE WHEN status='error' THEN '' ELSE error_message END, updated_at=?6 WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?7 AND connection_id=?8) `).bind(group,details.name, details.email, details.phone, resumeExcerpt, now, id, ownerConnection)], [mailInboxCheck(db, scope, current)]))[0];
  const updated = await db.prepare("SELECT * FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?2 AND connection_id=?3) ").bind(group,id, ownerConnection).first<InboxRow>();
  if (!updated) return null;
  return { item: await publicInboxWithDuplicates(db, scope, {...current,...updated}), extracted: Boolean(resumeExcerpt), pendingTalentSync: updated.status === "approved" && Boolean(updated.talent_record_id) };
}

export async function deleteRecruitmentMailInbox(id: string, username: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return null;

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current=await reviewableInboxRow<InboxRow>(db,scope,id,true);
  if (!current || current.status==="deleted") return null;
  const ownerConnection=current.connection_id;

  if (current.talent_record_id || ["approved", "merged"].includes(current.status)) {
    const now = new Date().toISOString();
    await commitMailChange(db,scope,"deleteRecruitmentMailInbox",id,[
      db.prepare("UPDATE recruitment_mail_inbox SET status='deleted',updated_at=? WHERE account_group_id=? AND id=? AND connection_id=?")
        .bind(now,group,id,ownerConnection),
    ],[mailInboxCheck(db,scope,current,true)]);
    return { deleted: true, preservedTalentSource: true };
  }

  const cleanup = current.object_key ? await prepareTenantFileCompensationUpsert(db, scope, {
    kind: "delete-unregistered-object", domain: "recruitment-mail", recordId: id, objectKey: current.object_key, reasonCode: "mail_delete_cleanup",
  }) : null;
  const statements = [db.prepare("DELETE FROM recruitment_mail_analyses WHERE account_group_id=? AND inbox_id=?").bind(group, id),
    db.prepare("DELETE FROM recruitment_mail_inbox WHERE account_group_id=? AND id=? AND connection_id=?").bind(group, id, ownerConnection),
    ...(cleanup ? [cleanup.statement] : [])];
  await commitMailChange(db, scope, "deleteRecruitmentMailInbox", id, statements, [mailInboxCheck(db, scope, current,true)], cleanup ? [1, 2] : [1]);
  return { deleted: true, preservedTalentSource: false, cleanupPending: Boolean(cleanup) };
}

export async function rejectRecruitmentMailInbox(id: string, reviewer: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, reviewer, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const item=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!item || item.status==="deleted") throw expectedHttpError("resource_not_found");
  if (item.status==="rejected") return publicInbox(item);
  if (["approved","merged"].includes(item.status)) throw expectedHttpError("state_conflict");
  const ownerConnection=item.connection_id;
  const reviewedAt = new Date().toISOString();
  await (await commitMailChange(db, scope, "rejectRecruitmentMailInbox", id, [db.prepare("UPDATE recruitment_mail_inbox SET status='rejected',reviewed_by=?2,reviewed_at=?3,updated_at=?4 WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?5 AND connection_id=?6) ").bind(group,reviewer, reviewedAt, reviewedAt, id, ownerConnection)], [mailInboxCheck(db, scope, item)]))[0];
  return publicInbox({ ...item, status: "rejected", reviewed_by: reviewer, reviewed_at: reviewedAt, updated_at: reviewedAt });
}

export async function setRecruitmentMailInboxStatus(id: string, status: "ignored" | "needs_review", reviewer: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return null;

  const scope = await mailAccess(db, reviewer, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const now = new Date().toISOString();
  const current=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!current || ["approved","merged","rejected","deleted"].includes(current.status)) return null;
  if (current.status===status) return publicInbox(current);
  const ownerConnection=current.connection_id;
  await (await commitMailChange(db, scope, "setRecruitmentMailInboxStatus", id, [db.prepare("UPDATE recruitment_mail_inbox SET status=?2, error_message=CASE WHEN ?3='needs_review' THEN '' ELSE error_message END, reviewed_by=?4, reviewed_at=?5, updated_at=?6 WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?7 AND connection_id=?8) ").bind(group,status, status, reviewer, now, now, id, ownerConnection)], [mailInboxCheck(db, scope, current)]))[0];
  const updated = await db.prepare("SELECT * FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?2 AND connection_id=?3) ").bind(group,id, ownerConnection).first<InboxRow>();
  return updated ? publicInbox({...current,...updated}) : null;
}
