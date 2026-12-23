import type { TenantScope } from "../../accountGroupTypes";
import { tenantTransactionCheck } from "../../tenantTransactions";
import {
  mailAccess,
  reviewableInboxRow,
  canReviewCompanyMail,
  mailInboxCheck,
  mailJobCheck,
  commitMailChange,
} from "../mailTenancy";
import { saveMailReport } from "../mailReportRows";
import { candidatePublic, applicationPublic, id as recruitmentId } from "../repository/core";
import {
  mailTalentReceipt,
  readInboxTalent,
  prepareRecruitmentInboxPromotion,
  prepareRecruitmentInboxProjection,
} from "../repository/inbox";
import { hasRecruitmentWorkbenchAccessWithDb } from "../policy";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import { createQueuedRun } from "../../../features/ai/runRepository";
import { DEEPSEEK_MODEL } from "../../../lib/ai/longContext.mjs";
import type { RecruitmentLibraryRecord } from "../../../app/specialists/specialistTypes";
import { inferCandidateName } from "./parser";
import { normalizeFitAnalysis, mailAnalysisInputSnapshot } from "./analysis";
import {
  normalizedMailPhone,
  legacyMailDuplicateSql,
  findDuplicateTalents,
  modernDuplicateSql,
  modernMailDuplicates,
} from "./duplicates";
import { reviewedPosition } from "./positions";
import { getD1, initialize, jsonArray, publicInbox } from "./shared";
import type { InboxRow, JobAnalysisRow } from "./types";

async function findMailAnalysisJob(db: D1Database, group: string, jobId: string): Promise<JobAnalysisRow | null> {
  let job = await db.prepare("SELECT id,title,summary,profile_payload AS payload FROM recruitment_positions WHERE account_group_id=? AND id=? AND deleted_at='' AND status IN ('active','paused')").bind(group, jobId).first<JobAnalysisRow>();
  if (!job) job = await db.prepare("SELECT id, title, summary, payload FROM recruitment_library_records WHERE recruitment_library_records.account_group_id=?1 AND ( id=?2 AND kind='job' AND status <> 'archived') ").bind(group, jobId).first<JobAnalysisRow>();
  if (!job) {
    job = await db.prepare(`SELECT o.id, o.title, r.reason AS summary, r.job_profile_payload AS payload
      FROM recruitment_openings o
      INNER JOIN recruitment_requisitions r ON r.id=o.requisition_id
      WHERE o.account_group_id=?1 AND r.account_group_id=?1 AND ( o.id=?2 AND o.status NOT IN ('archived','closed') AND r.deleted_at='') `).bind(group, jobId).first<JobAnalysisRow>();
  }
  return job ?? null;
}

// 把收件箱适配分析登记为 AI 运行中心任务（右下角 AI 后台可见、可追踪）。
export async function createRecruitmentMailAnalysisRun(id: string, reviewer: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, reviewer, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const item=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!item || item.status==="deleted") throw expectedHttpError("resource_not_found");
  if (["approved", "merged", "rejected"].includes(item.status)) throw new Error("这份简历已经处理完成。");
  if (item.status === "blocked") throw new Error("这份简历处于风险拦截状态，请先人工核验后重试。");
  const linkedJobIds = jsonArray(item.linked_job_ids);
  if (linkedJobIds.length !== 1) throw new Error("请先选择一个目标岗位，再进行适配分析。");
  try { await mailJobCheck(db, scope, linkedJobIds).first(); }
  catch { throw new Error("目标岗位不可用：岗位可能已关闭、归档或不在你的招聘范围内，请重新选择岗位后再分析。"); }
  const job = await findMailAnalysisJob(db, group, linkedJobIds[0]);
  if (!job) throw new Error("目标岗位不存在或已归档，请重新选择。");
  const model = DEEPSEEK_MODEL;
  const now = new Date().toISOString();
  const latest = await db.prepare("SELECT max(version) AS version FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( analysis_type=?2 AND subject_type=?3 AND subject_id=?4) ").bind(group, "mail_resume_match", "mail-inbox", id).first<{ version: number | null }>();
  return createQueuedRun(db, {
    accountGroup: scope,
    analysisType: "mail_resume_match",
    inputSnapshot: { capturedAt: now, data: mailAnalysisInputSnapshot(item, job, model) },
    model,
    now,
    promptVersion: "recruitment-mail-resume-match-v1",
    schemaVersion: "recruitment-mail-resume-match-v1",
    sourceId: id,
    sourcePath: "/recruitment",
    store: "recruitment",
    subjectId: id,
    subjectType: "mail-inbox",
    surface: "recruitment-mail",
    username: scope.actorUsername,
    version: Number(latest?.version ?? 0) + 1,
  });
}

// AI 运行完成后把结果写回收件箱分析记录与候选人字段，供人工确认后入库。
export async function applyRecruitmentMailAnalysisRun(scope: TenantScope, input: {
  runId: string; inboxId: string; jobId: string; jobTitle: string; model: string; output: Record<string, unknown>;
}) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");
  const group = scope.accountGroupId;
  await initialize(db);
  const item=await reviewableInboxRow<InboxRow>(db,scope,input.inboxId);
  if (!item || item.status === "blocked" || item.status === "deleted" && !item.talent_record_id) return;
  const ownerConnection=item.connection_id;
  const resultId = 'run:' + input.runId;
  const delivered = () => db.prepare(`SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=?1 AND id='mail-report:'||?2
    AND source_kind='recruitment_mail' AND subject_id=?3 AND input_snapshot->>'$.jobId'=?4
    UNION ALL SELECT 1 FROM recruitment_mail_analyses WHERE account_group_id=?1 AND id=?2 AND inbox_id=?3 AND job_id=?4`)
    .bind(group,resultId,input.inboxId,input.jobId).first();
  if (await delivered()) return;
  const analysis = normalizeFitAnalysis(input.output);
  const candidateName = analysis.basicInfo.name || item.candidate_name.trim() || inferCandidateName(item.file_name, item.sender_name, item.sender_email, item.subject);
  const candidateEmail = analysis.basicInfo.email || item.candidate_email;
  const candidatePhone = analysis.basicInfo.phone || item.candidate_phone;
  const generatedAt = new Date().toISOString();
  const fitAnalysis = { ...analysis, jobId: input.jobId, jobTitle: input.jobTitle, model: input.model, generatedAt, confirmedBy: scope.actorUsername };
  const reviewed = ['approved','merged','rejected','deleted'].includes(item.status);
  try {
    await commitMailChange(db, scope, "analyzeRecruitmentMailInboxRun", input.inboxId, [
      saveMailReport(db,group,{id:resultId,inboxId:input.inboxId,jobId:input.jobId,jobTitle:input.jobTitle,model:input.model,createdBy:scope.actorUsername,at:generatedAt,output:fitAnalysis}),
      reviewed ? db.prepare("UPDATE recruitment_mail_inbox SET updated_at=? WHERE account_group_id=? AND id=? AND connection_id=?")
        .bind(generatedAt,group,input.inboxId,ownerConnection) :
        db.prepare("UPDATE recruitment_mail_inbox SET candidate_name=?2,candidate_email=?3,candidate_phone=?4,updated_at=?5 WHERE recruitment_mail_inbox.account_group_id=?1 AND ( id=?6 AND connection_id=?7) ").bind(group, candidateName, candidateEmail, candidatePhone, generatedAt, input.inboxId, ownerConnection),
    ], [mailInboxCheck(db, scope, item)]);
  } catch (error) {
    if (!await delivered()) throw error;
  }
}

async function replayMailPromotion(db:D1Database, scope:TenantScope, item:InboxRow, jobId:string|null|undefined, target?:string) {
  const group=scope.accountGroupId;
  if (!item.talent_record_id) throw expectedHttpError("state_conflict");
  const talent=await readInboxTalent(db,group,item.talent_record_id,item);
  const candidate=await db.prepare(`SELECT * FROM recruitment_candidates c WHERE c.account_group_id=?1 AND c.deleted_at=''
    AND ('candidate:'||c.id=?2 OR c.legacy_id=?2 OR c.id IN (SELECT target_id FROM recruitment_legacy_id_map
    WHERE account_group_id=?1 AND legacy_type='talent' AND legacy_id=?2 AND target_type='candidate'))`).bind(group,item.talent_record_id).first<Record<string,unknown>>();
  if (!talent || !candidate || (target && target !== item.talent_record_id && target !== 'candidate:'+candidate.id)) throw expectedHttpError("state_conflict");
  const linked=jsonArray(item.linked_job_ids);
  if (jobId !== undefined && (jobId === null ? item.job_decision !== "reserve" : linked.length !== 1 || linked[0] !== jobId)) throw expectedHttpError("state_conflict");
  const chosen=jobId === null ? "" : jobId || (linked.length === 1 ? linked[0] : "");
  const application=chosen ? await db.prepare("SELECT a.* FROM recruitment_legacy_id_map m JOIN recruitment_applications a ON a.account_group_id=m.account_group_id AND a.id=m.target_id WHERE m.account_group_id=? AND m.legacy_type='talent_job' AND m.legacy_id=? AND m.target_type='application' AND a.deleted_at=''").bind(group,`${item.talent_record_id}:${chosen}`).first<Record<string,unknown>>() : null;
  const doc=await db.prepare("SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=? AND legacy_type='mail_resume' AND legacy_id=? AND target_type='document'").bind(group,item.id).first<{target_id:string}>();
  return {item:publicInbox(item),talent,operatingSystem:{candidate:candidatePublic(candidate),application:application ? applicationPublic(application,"",chosen) : null,documentId:doc?.target_id || ""},replayed:true as const};
}

export async function approveRecruitmentMailInbox(id: string, reviewer: string, context?: TenantScope | null, options?: { jobId?: string | null; expectedUpdatedAt?: string; confirmNew?: boolean; confirmedDuplicateIds?: string[]; modernCandidateId?: string }) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, reviewer, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const item=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!item || item.status==="deleted") throw expectedHttpError("resource_not_found");
  const ownerConnection=item.connection_id;
  if (item.status === "approved" && !options?.modernCandidateId) return replayMailPromotion(db, scope, item, options && "jobId" in options ? options.jobId : undefined);
  if (item.status === "merged" && options?.modernCandidateId) return replayMailPromotion(db, scope, item, options && "jobId" in options ? options.jobId : undefined, `candidate:${options.modernCandidateId}`);
  if (["approved", "merged", "rejected"].includes(item.status)) throw new Error("这份简历已经处理完成。");
  if(['blocked','deleted'].includes(item.status))throw new Error('这份简历已被拦截或删除，不能入库。');
  if (options?.expectedUpdatedAt && options.expectedUpdatedAt !== item.updated_at) throw expectedHttpError("state_conflict");
  const duplicates = await findDuplicateTalents(db, reviewer, ownerConnection, item.candidate_email, item.candidate_phone, item.sha256, scope);
  const modernDuplicates = await modernMailDuplicates(db, group, item);
  const allDuplicateIds = [...new Set([...duplicates, ...modernDuplicates.map(match => match.id)])];
  if (options?.modernCandidateId && !modernDuplicates.some(match => match.candidateId === options.modernCandidateId && match.id === `candidate:${options.modernCandidateId}`)) throw expectedHttpError("state_conflict");
  if (allDuplicateIds.length && !options?.modernCandidateId && (!options?.confirmNew || !options.expectedUpdatedAt || JSON.stringify([...allDuplicateIds].sort()) !== JSON.stringify([...new Set(options.confirmedDuplicateIds || [])].sort()))) throw new DomainError({code:"RECRUITMENT_DUPLICATES_CHANGED",status:409,publicMessage:"发现可能重复的人才档案，请刷新后选择合并或确认新建。",reasonCode:"duplicates_changed"});
  const candidateName=item.candidate_name.trim() || item.file_name || '待提取简历';
  const linkedJobIds: string[] = options && "jobId" in options ? (options.jobId ? [options.jobId] : []) : item.job_decision === "auto" ? jsonArray(item.linked_job_ids) : [];
  const storedLinkedJobIds = options && "jobId" in options || item.job_decision === "auto" ? linkedJobIds : jsonArray(item.linked_job_ids);
  if (linkedJobIds.length > 1) throw expectedHttpError("invalid_request");
  const {decision, reason, checks: positionChecks} = await reviewedPosition(db, scope, item, linkedJobIds, !!options && "jobId" in options);
  const now = new Date().toISOString();
  const talent = mailTalentReceipt(item,"candidate:"+(options?.modernCandidateId || recruitmentId("CAN")),candidateName,reviewer,linkedJobIds,now);
  const promotion = await prepareRecruitmentInboxPromotion(db, { username: reviewer, role: scope.effectiveRole, accountGroup: scope },
    { legacyTalentId: talent.id, sourceInboxId: id, jobId: linkedJobIds[0] || "", name: talent.title, modernCandidateId: options?.modernCandidateId }, talent);
  await commitMailChange(db, scope, "approveRecruitmentMailInbox", id, [...promotion.statements,
    db.prepare("UPDATE recruitment_mail_inbox SET status=?,talent_record_id=?,reviewed_by=?,reviewed_at=?,updated_at=?,linked_job_ids=?,job_decision=?,job_reason=? WHERE account_group_id=? AND id=? AND connection_id=?")
      .bind(options?.modernCandidateId ? "merged" : "approved", talent.id, reviewer, now, now, JSON.stringify(storedLinkedJobIds), decision, reason, group, id, ownerConnection)],
    [...promotion.checks, ...positionChecks, mailInboxCheck(db, scope, item),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 'candidate:'||id FROM (${modernDuplicateSql}) EXCEPT SELECT value FROM json_each(?5)) AND NOT EXISTS(SELECT value FROM json_each(?5) EXCEPT SELECT 'candidate:'||id FROM (${modernDuplicateSql}))`, group, item.candidate_email.trim().toLowerCase(), normalizedMailPhone(item.candidate_phone), item.sha256, JSON.stringify(modernDuplicates.map(match => `candidate:${match.candidateId}`))),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT id FROM (${legacyMailDuplicateSql}) EXCEPT SELECT value FROM json_each(?8)) AND NOT EXISTS(SELECT value FROM json_each(?8) EXCEPT SELECT id FROM (${legacyMailDuplicateSql}))`, group, reviewer, item.candidate_email.trim().toLowerCase(), normalizedMailPhone(item.candidate_phone), ownerConnection, item.sha256, Number(canReviewCompanyMail(scope)), JSON.stringify(duplicates)),
      ...(linkedJobIds.length ? [mailJobCheck(db, scope, linkedJobIds)] : [])],
    [...promotion.requiredChanges, promotion.statements.length]);
  return { item: publicInbox({ ...item, status: options?.modernCandidateId ? "merged" : "approved", job_decision: decision, job_reason: reason, linked_job_ids: JSON.stringify(storedLinkedJobIds), talent_record_id: talent.id, reviewed_by: reviewer, reviewed_at: now, updated_at: now }), talent, operatingSystem: promotion.result };
}

export async function mergeRecruitmentMailInbox(id: string, targetTalentId: string, reviewer: string, _canManageAll = false, context?: TenantScope | null, options?: {jobId?: string | null; expectedUpdatedAt?: string}) {
  void _canManageAll; // 写入以调用方当前的租户授权为准。
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, reviewer, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const item=await reviewableInboxRow<InboxRow>(db,scope,id);
  if (!item || item.status==="deleted") throw expectedHttpError("resource_not_found");
  const ownerConnection=item.connection_id;
  if (item.status === "merged") return replayMailPromotion(db, scope, item, options && "jobId" in options ? options.jobId : undefined, targetTalentId);
  if (options?.expectedUpdatedAt && options.expectedUpdatedAt !== item.updated_at) throw expectedHttpError("state_conflict");
  const selectedJobIds = options && "jobId" in options ? (options.jobId ? [options.jobId] : []) : jsonArray(item.linked_job_ids);
  if (selectedJobIds.length > 1) throw expectedHttpError("invalid_request");
  if (["approved", "merged", "rejected", "deleted", "blocked"].includes(item.status)) throw new Error("这份简历已经处理或被拦截，不能合并。");
  const target=await readInboxTalent(db,group,targetTalentId,item);
  if (!target || (target.createdBy.toLowerCase()!==reviewer.toLowerCase() && !await hasRecruitmentWorkbenchAccessWithDb(db,scope))) throw expectedHttpError("access_denied");
  const talent={...target,linkedJobIds:[...new Set([...target.linkedJobIds,...selectedJobIds])]};
  const inboxJobIds = selectedJobIds;
  const {decision, reason, checks: positionChecks} = await reviewedPosition(db, scope, item, inboxJobIds, !!options && "jobId" in options);
  if (inboxJobIds.length > 1) throw expectedHttpError("invalid_request");
  const projection = await prepareRecruitmentInboxProjection(db, { username: reviewer, role: scope.effectiveRole, accountGroup: scope }, {
    sourceInboxId: id, talent, jobId: inboxJobIds[0] || "", mode: "merge", allowTerminal: !(options && "jobId" in options),
    candidate: { name: item.candidate_name, email: item.candidate_email, phone: item.candidate_phone },
  });
  const now = new Date().toISOString();
  await commitMailChange(db, scope, "mergeRecruitmentMailInbox", id, [...projection.statements,
    db.prepare("UPDATE recruitment_mail_inbox SET status='merged',talent_record_id=?,reviewed_by=?,reviewed_at=?,updated_at=?,linked_job_ids=?,job_decision=?,job_reason=? WHERE account_group_id=? AND id=? AND connection_id=?")
      .bind(targetTalentId, reviewer, now, now, JSON.stringify(inboxJobIds), decision, reason, group, id, ownerConnection)],
    [...projection.checks, ...positionChecks, mailInboxCheck(db, scope, item), ...(inboxJobIds.length ? [mailJobCheck(db, scope, inboxJobIds)] : [])],
    [...projection.requiredChanges, projection.statements.length]);
  return { item: publicInbox({ ...item, status: "merged", job_decision:decision, job_reason:reason, linked_job_ids: JSON.stringify(inboxJobIds), talent_record_id: targetTalentId, reviewed_by: reviewer, reviewed_at: now, updated_at: now }), talent, operatingSystem: projection.result };
}

export type ApprovedRecruitmentMailResult = { item: ReturnType<typeof publicInbox>; talent: RecruitmentLibraryRecord };
