import type { RecruitmentLibraryRecord } from "../../../app/specialists/specialistTypes";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { tenantObjectKeyReferenceCheck } from "../../fileCompensations";
import { recruitmentTenant, recruitmentAuthorizationSnapshot, recruitmentAuthorizationCheck } from "../tenancy";
import { reviewableInboxRow, mailInboxCheck } from "../mailTenancy";
import { noActivePositionApplication, prepareDirectPositionBridge } from "../directPosition";
import { buildCandidateWorkExperienceStatements } from "../candidateWorkExperiences";
import { mailReportRows, archiveMailReports } from "../mailReportRows";
import { fromRow as recruitmentLibraryFromRow } from "../../recruitmentLibrary";
import { refreshCandidateIdentityKeys } from "../candidateIdentityKeys";
import { candidatePublic, applicationPublic, canExecuteRequisition, id, now, ready, text, json, decimal, type RecruitmentActor } from "./core";

type Input = { legacyTalentId: string; jobId: string; name: string; email?: string; phone?: string; currentTitle?: string;
  experienceYears?: number | null; education?: string; location?: string; summary?: string; sourceInboxId: string; modernCandidateId?: string; allowTerminal?: boolean };
type Row = Record<string, unknown>;
type Inbox = { id: string; connection_id: string; updated_at: string; status: string; object_key: string; linked_job_ids: string;
  talent_record_id: string; candidate_name: string; candidate_email: string; candidate_phone: string;
  provider_message_id:string; attachment_id:string; mailbox_owner_username?:string; reviewed_by:string; created_at:string; reviewed_at:string;
  file_name: string; content_type: string; file_size: number; sha256: string; resume_excerpt: string };

// Keep the receipt shape consumed by older mailbox clients while using the candidate as its source.
export function mailTalentReceipt(inbox: Pick<Inbox,"id"|"provider_message_id"|"attachment_id"|"mailbox_owner_username"|"file_name"|"sha256">,
  key:string, title:string, reviewer:string, linkedJobIds:string[], at:string): RecruitmentLibraryRecord {
  return {id:key,title,kind:"talent",status:"active",summary:"",createdBy:reviewer,createdAt:at,updatedAt:at,linkedJobIds,
    sourceSubmodule:"resume-inbox",payload:{source:{type:"feishu-mail",inboxId:inbox.id,messageId:inbox.provider_message_id,
      attachmentId:inbox.attachment_id,mailboxOwnerUsername:inbox.mailbox_owner_username},
      resumeFile:{name:inbox.file_name,href:"/api/recruitment-mail/file?id="+encodeURIComponent(inbox.id),sha256:inbox.sha256}}};
}

export async function readInboxTalent(db:D1Database,group:string,key:string,inbox:Inbox) {
  if (key.startsWith("candidate:")) {
    const candidate=await db.prepare("SELECT name FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(group,key.slice(10)).first<{name:string}>();
    return candidate && mailTalentReceipt(inbox,key,candidate.name,inbox.reviewed_by,JSON.parse(inbox.linked_job_ids),inbox.reviewed_at);
  }
  const row=await db.prepare("SELECT * FROM recruitment_library_records WHERE account_group_id=? AND id=? AND kind IN ('talent','talent-map')")
    .bind(group,key).first<Parameters<typeof recruitmentLibraryFromRow>[0]>();
  return row && recruitmentLibraryFromRow(row);
}

// Internal preparation allows mailbox approval and its projections to share one commit.
export async function prepareRecruitmentInboxPromotion(database: D1Database, actor: RecruitmentActor, input: Input, pendingTalent?: RecruitmentLibraryRecord) {
  return prepareInboxProjection(database, actor, input, pendingTalent);
}

export async function prepareRecruitmentInboxProjection(database: D1Database, actor: RecruitmentActor, input: {
  sourceInboxId: string; talent: RecruitmentLibraryRecord; jobId: string; mode: "merge" | "update" | "link"; allowTerminal?: boolean;
  candidate: { name: string; email?: string; phone?: string };
}) {
  return prepareInboxProjection(database, actor, { ...input.candidate, sourceInboxId: input.sourceInboxId,
    legacyTalentId: input.talent.id, jobId: input.jobId, allowTerminal: input.allowTerminal }, input.talent, input.mode);
}

async function prepareInboxProjection(database: D1Database, actor: RecruitmentActor, input: Input, pendingTalent?: RecruitmentLibraryRecord, mode?: "merge" | "update" | "link") {
  if (input.modernCandidateId && (!pendingTalent || mode)) throw expectedHttpError("invalid_request");
  const scope = await recruitmentTenant(database, actor);
  const group = scope.accountGroupId;
  const authorization = await recruitmentAuthorizationSnapshot(database, scope);
  const inbox = await reviewableInboxRow<Inbox>(database,scope,input.sourceInboxId);
  if (!inbox || ["deleted", "rejected", "blocked"].includes(inbox.status)) throw expectedHttpError("access_denied");
  const links = JSON.parse(inbox.linked_job_ids) as unknown;
  if (!Array.isArray(links) || (!mode && !pendingTalent && input.jobId && (links.length !== 1 || links[0] !== input.jobId))) throw expectedHttpError("invalid_request");
  const checks = [recruitmentAuthorizationCheck(database, scope, authorization), mailInboxCheck(database, scope, inbox)];
  let talent: RecruitmentLibraryRecord;
  if (pendingTalent && mode) {
    if (pendingTalent.id !== input.legacyTalentId || (input.jobId && !pendingTalent.linkedJobIds.includes(input.jobId))) throw expectedHttpError("invalid_request");
    if ((mode === "update" || mode === "link") && (!["approved", "merged"].includes(inbox.status) || inbox.talent_record_id !== pendingTalent.id)) throw expectedHttpError("access_denied");
    if (mode === "merge" && ["approved", "merged"].includes(inbox.status)) throw expectedHttpError("state_conflict");
    talent = pendingTalent;
  } else if (pendingTalent) {
    if (pendingTalent.id !== input.legacyTalentId || pendingTalent.createdBy !== scope.actorUsername || pendingTalent.kind !== "talent"
      || pendingTalent.linkedJobIds.length !== (input.jobId ? 1 : 0) || input.jobId && pendingTalent.linkedJobIds[0] !== input.jobId
      || (pendingTalent.payload.source as { inboxId?: string } | undefined)?.inboxId !== inbox.id
      || ["approved","merged"].includes(inbox.status)) throw expectedHttpError("invalid_request");
    talent = pendingTalent;
  } else {
    if (!["approved", "merged"].includes(inbox.status) || inbox.talent_record_id !== input.legacyTalentId) throw expectedHttpError("access_denied");
    const stored = await readInboxTalent(database,group,input.legacyTalentId,inbox);
    if (!stored) throw expectedHttpError("access_denied");
    talent=stored;
  }
  const direct = talent.id.startsWith("candidate:");
  if (!direct) checks.push(tenantTransactionCheck(database,
    "EXISTS(SELECT 1 FROM recruitment_library_records WHERE account_group_id=? AND id=? AND kind IN ('talent','talent-map') AND status<>'archived' AND updated_at=?)",
    group,talent.id,talent.updatedAt));
  const createdAt = now();
  const directPosition = await database.prepare("SELECT id FROM recruitment_positions WHERE account_group_id=? AND id=?").bind(group, input.jobId).first<{id: string}>();
  const bridge = directPosition ? await prepareDirectPositionBridge(database, actor, directPosition.id, undefined, createdAt) : null;
  const opening = bridge ? null : await database.prepare(`SELECT o.id,o.requisition_id,o.profile_version_id FROM recruitment_openings o
    JOIN recruitment_requisitions r ON r.account_group_id=o.account_group_id AND r.id=o.requisition_id
    WHERE o.account_group_id=? AND o.id=? AND r.deleted_at='' AND o.status NOT IN ('closed','archived')`).bind(group, input.jobId)
    .first<{ id: string; requisition_id: string; profile_version_id: string }>();
  const mapped = opening || bridge ? null : await database.prepare("SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=? AND legacy_type='job' AND legacy_id=? AND target_type='requisition'")
    .bind(group, input.jobId).first<{ target_id: string }>();
  const requisition = bridge ? null : await database.prepare("SELECT * FROM recruitment_requisitions WHERE account_group_id=? AND deleted_at='' AND (id=? OR legacy_id=?)")
    .bind(group, opening?.requisition_id || mapped?.target_id || input.jobId, input.jobId).first<Row>();
  if (input.jobId && !bridge && (!requisition || !await canExecuteRequisition(database, actor, String(requisition.id)))) throw expectedHttpError("access_denied");
  const requisitionId = bridge?.requisitionId || (requisition ? String(requisition.id) : "");
  if (bridge) checks.push(...bridge.checks);
  else if(requisition) checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_requisitions WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')",
    group, requisitionId, Number(requisition!.version)));
  if (opening) checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_openings WHERE account_group_id=? AND id=? AND requisition_id=? AND profile_version_id=? AND status NOT IN ('closed','archived'))",
    group, opening.id, requisitionId, opening.profile_version_id));
  const statements: D1PreparedStatement[] = [...(bridge?.statements || [])];
  const optionalPrefix = statements.length;
  const addAudit = (action: string, type: string, target: string, after: unknown) => statements.push(database.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
    VALUES(?,?,?,?,?,?,'{}',?,?,?)`).bind(group, id("RAE"), actor.username, action, type, target, json(after), json({ sourceInboxId: inbox.id }), createdAt));
  const analysis = input.jobId && mode !== "link" ? await database.prepare(`WITH inboxes AS (SELECT ?2 id), ${mailReportRows}
    SELECT analysis_payload FROM mail_results WHERE job_id=?3 ORDER BY created_at DESC,id DESC LIMIT 1`)
    .bind(group,inbox.id,input.jobId).first<{analysis_payload:string}>() : null;
  const mailAnalysis = analysis ? JSON.parse(analysis.analysis_payload) as Record<string,unknown> : null;
  let candidate = direct ? await database.prepare("SELECT * FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''")
    .bind(group,talent.id.slice(10)).first<Row>() : await database.prepare("SELECT * FROM recruitment_candidates WHERE account_group_id=?1 AND deleted_at='' AND (legacy_id=?2 OR id IN (SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=?1 AND legacy_type='talent' AND legacy_id=?2 AND target_type='candidate'))")
    .bind(group,talent.id).first<Row>();
  if (!candidate && direct && (input.modernCandidateId || mode || !pendingTalent)) throw expectedHttpError("state_conflict");
  if (mode === "link" && !candidate && await database.prepare("SELECT 1 FROM recruitment_candidates WHERE account_group_id=?1 AND deleted_at<>'' AND (legacy_id=?2 OR id IN (SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=?1 AND legacy_type='talent' AND legacy_id=?2 AND target_type='candidate'))").bind(group,talent.id).first())
    throw expectedHttpError("state_conflict");
  if (candidate && candidate.status !== "active") throw new DomainError({code:"RECRUITMENT_CANDIDATE_INACTIVE",status:409,publicMessage:"候选人档案当前不可用，请先在人才档案核验状态。",reasonCode:"candidate_inactive"});
  const writesCandidateIdentity = mode !== "link";
  if (!candidate) {
    const payload = talent.payload;
    candidate = { id: direct ? talent.id.slice(10) : id("CAN"), legacy_id: direct ? "" : talent.id, owner_username: mode === "link" ? talent.createdBy || actor.username : actor.username, name: mode ? talent.title : (!inbox.candidate_name || /^(待确认候选人|候选人待确认|待确认|未命名候选人)$/.test(inbox.candidate_name.trim()) || inbox.candidate_name===inbox.file_name ? "" : text(inbox.candidate_name,160)),
      email: text(mode ? payload.candidateEmail ?? payload.email : inbox.candidate_email,320), phone: text(mode ? payload.candidatePhone ?? payload.phone : inbox.candidate_phone,80), current_title: text(payload.currentTitle,240),
      experience_years: payload.experienceYears == null ? null : decimal(payload.experienceYears,0,0,80,1),
      education: text(payload.education,240), location: text(payload.location,240), summary: talent.summary,
      profile_payload: json({ source: "resume_inbox", sourceInboxId: inbox.id, ...(mailAnalysis ? {mailAnalysis} : {}) }), status: "active", version: 1, deleted_at: "", created_at: createdAt, updated_at: createdAt };
    statements.push(database.prepare(`INSERT INTO recruitment_candidates(account_group_id,id,legacy_id,owner_username,name,email,phone,current_title,experience_years,education,location,summary,profile_payload,status,version,deleted_at,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'active',1,'',?,?)`).bind(group, candidate.id, candidate.legacy_id, candidate.owner_username, candidate.name, candidate.email, candidate.phone,
        candidate.current_title, candidate.experience_years, candidate.education, candidate.location, candidate.summary, candidate.profile_payload, createdAt, createdAt));
    addAudit("inbox_promote_candidate", "candidate", String(candidate.id), candidate);
  } else {
    checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND legacy_id=? AND version=? AND deleted_at='')",
      group, candidate.id, candidate.legacy_id, candidate.version));
  }
  if (mode === "update") {
    const updatedName=input.name === inbox.candidate_name ? candidate.name : text(input.name,160) || candidate.name;
    const updatedEmail=input.email === inbox.candidate_email ? candidate.email : text(input.email,320);
    const updatedPhone=input.phone === inbox.candidate_phone ? candidate.phone : text(input.phone,80);
    statements.push(database.prepare("UPDATE recruitment_candidates SET name=?,email=?,phone=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''")
      .bind(updatedName,updatedEmail,updatedPhone,createdAt,group,candidate.id,candidate.version));
    candidate={...candidate,name:updatedName,email:updatedEmail,phone:updatedPhone,version:Number(candidate.version)+1,updated_at:createdAt};
    addAudit("inbox_update_candidate","candidate",String(candidate.id),candidate);
  }
  if (mailAnalysis) {
    const currentProfile = JSON.parse(String(candidate.profile_payload || "{}")) as Record<string, unknown>;
    if (json(currentProfile.mailAnalysis) !== json(mailAnalysis)) {
      const profile = json({...currentProfile, mailAnalysis});
      statements.push(database.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''")
        .bind(profile, createdAt, group, candidate.id, candidate.version));
      candidate = {...candidate, profile_payload: profile, version: Number(candidate.version)+1, updated_at: createdAt};
      addAudit("inbox_sync_analysis", "candidate", String(candidate.id), {sourceInboxId: inbox.id});
    }
  }
  const ensureMap = async (legacyType: string, legacyId: string, targetType: string, targetId: string) => {
    const existing = await database.prepare("SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=? AND legacy_type=? AND legacy_id=? AND target_type=?")
      .bind(group, legacyType, legacyId, targetType).first<{target_id: string}>();
    if (existing && existing.target_id !== targetId) throw expectedHttpError("state_conflict");
    if (!existing) statements.push(database.prepare("INSERT INTO recruitment_legacy_id_map(account_group_id,id,legacy_type,legacy_id,target_type,target_id,source_hash,relationship_snapshot,migration_run_id,created_at) VALUES(?,?,?,?,?,?,'',?,'',?)")
      .bind(group,id("LMP"),legacyType,legacyId,targetType,targetId,json({sourceInboxId:inbox.id}),createdAt));
  };
  if (!direct) await ensureMap("talent", talent.id, "candidate", String(candidate.id));
  let resumeDocumentId="";
  if (inbox.object_key) {
    const mappedDocument = await database.prepare("SELECT target_id FROM recruitment_legacy_id_map WHERE account_group_id=? AND legacy_type='mail_resume' AND legacy_id=? AND target_type='document'")
      .bind(group, inbox.id).first<{target_id: string}>();
    const document = mappedDocument
      ? await database.prepare("SELECT * FROM recruitment_documents WHERE account_group_id=? AND id=? AND entity_type='candidate' AND entity_id=? AND document_type='resume'")
        .bind(group, mappedDocument.target_id, candidate.id).first<Row>()
      : await database.prepare("SELECT * FROM recruitment_documents WHERE account_group_id=? AND entity_type='candidate' AND entity_id=? AND document_type='resume' AND object_key=? AND deleted_at=''")
        .bind(group, candidate.id, inbox.object_key).first<Row>();
    if (mappedDocument && !document) throw expectedHttpError("state_conflict");
    if (!document || !document.deleted_at) {
      if (document && document.object_key !== inbox.object_key) throw expectedHttpError("state_conflict");
      checks.push(tenantObjectKeyReferenceCheck(database, scope, inbox.object_key));
    }
    const documentId = document ? String(document.id) : id("DOC");
    resumeDocumentId=documentId;
    if (!document) {
      const extracted = text(inbox.resume_excerpt, 120_000);
      statements.push(database.prepare(`INSERT INTO recruitment_documents(account_group_id,id,entity_type,entity_id,document_type,object_key,original_name,content_type,size,sha256,
        extraction_status,extracted_text,proposed_fields,confirmed_fields,access_level,retention_until,extraction_error,uploaded_by,version,deleted_at,created_at,updated_at)
        VALUES(?,?,'candidate',?,'resume',?,?,?,?,?,?,?,'{}','{}','restricted','',?,?,1,'',?,?)`)
        .bind(group, documentId, candidate.id, inbox.object_key, inbox.file_name, inbox.content_type || "application/octet-stream", inbox.file_size || 0, inbox.sha256 || "",
          extracted ? "needs_review" : "failed", extracted, extracted ? "" : "附件中没有提取到可读文字，请人工补充附件原文。", actor.username, createdAt, createdAt));
      addAudit("inbox_attach_resume", "document", documentId, {candidateId: candidate.id, sourceInboxId: inbox.id});
    } else {
      // Preserve explicit document removal when a later correction only changes candidate metadata.
      checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_documents WHERE account_group_id=? AND id=? AND entity_type='candidate' AND entity_id=? AND object_key=? AND version=? AND deleted_at=?)",
        group, documentId, candidate.id, document.object_key, document.version, document.deleted_at));
    }
    await ensureMap("mail_resume", inbox.id, "document", documentId);
  }
  let application: Row | null = null;
  if(input.jobId){
  application = bridge ? await database.prepare(`SELECT a.* FROM recruitment_applications a JOIN recruitment_position_requisitions l
    ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
    WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? ${mode === "link" ? "" : "AND a.deleted_at=''"}
    ORDER BY CASE WHEN a.status='active' AND a.deleted_at='' THEN 0 ELSE 1 END,a.updated_at DESC LIMIT 1`)
    .bind(group, candidate.id, bridge.position.id).first<Row>() : await database.prepare("SELECT * FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND requisition_id=? AND deleted_at=''")
    .bind(group, candidate.id, requisitionId).first<Row>();
  if (!application) {
    if (bridge) checks.push(noActivePositionApplication(database, group, bridge.position.id, String(candidate.id)));
    if (bridge && mode === "link") checks.push(tenantTransactionCheck(database,
      "NOT EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=?)",group,candidate.id,bridge.position.id));
    const recruiter = actor.username;
    application = { id: id("APP"), candidate_id: candidate.id, requisition_id: requisitionId, current_stage: "screening", status: "active",
      source: "resume_inbox", recruiter_username: recruiter, version: 1, deleted_at: "", created_by: actor.username, created_at: createdAt, updated_at: createdAt };
    statements.push(database.prepare(`INSERT INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at)
      VALUES(?,?,'',?,?,'screening','active','resume_inbox',?,1,'',?,?,?)`)
      .bind(group, application.id, candidate.id, requisitionId, recruiter, actor.username, createdAt, createdAt));
    statements.push(database.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
      VALUES(?,?,?,'','screening',?,?,?,?,?)`)
      .bind(group, id("ASE"), application.id, mode === "link" ? "收件箱补关联应聘岗位" : "收件箱人工确认入库",
        mode === "link" ? "投递信息唯一匹配在招岗位" : "人工确认", actor.username, `inbox:${inbox.id}:${application.id}`, createdAt));
    addAudit("inbox_create_application", "application", String(application.id), application);
  } else {
    if (application.deleted_at || (application.status !== "active" && !(mode === "merge" && input.allowTerminal))) throw new DomainError({code:"RECRUITMENT_APPLICATION_ENDED",status:409,publicMessage:"原申请已结束，请在人才档案恢复或另选岗位。",reasonCode:"application_ended"});
    checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND candidate_id=? AND requisition_id=? AND version=? AND deleted_at='')",
      group, application.id, candidate.id, application.requisition_id, application.version));
  }
  await ensureMap("talent_job", `${talent.id}:${input.jobId}`, "application", String(application.id));
  }
  const requiredChanges = statements.map((_, index) => index).filter(index => index >= optionalPrefix);
  if (writesCandidateIdentity) statements.push(...await refreshCandidateIdentityKeys(database, group, {
    id: String(candidate.id), name: String(candidate.name), email: String(candidate.email),
    phone: String(candidate.phone), profile_payload: String(candidate.profile_payload),
  }, createdAt));
  if (resumeDocumentId && mode !== "link") statements.push(...buildCandidateWorkExperienceStatements(database,group,{
    candidateId:String(candidate.id),sourceKind:"mail_parsed",sourceDocId:resumeDocumentId,resumeText:inbox.resume_excerpt,updatedAt:createdAt,
  }));
  statements.push(archiveMailReports(database,group,inbox.id));
  return { scope, statements, checks, requiredChanges, result: { documentId:resumeDocumentId,candidate: candidatePublic(candidate), application: application ? {...applicationPublic(application, createdAt, opening?.id || input.jobId), ...(bridge ? {positionId: bridge.position.id} : {})} : null } };
}

export function createRecruitmentInboxRepository() {
  return {
    async importApprovedInboxCandidate(actor: RecruitmentActor, input: Input) {
      const database = await ready();
      const prepared = await prepareRecruitmentInboxPromotion(database, actor, input);
      await runTenantTransaction(database, prepared.scope, prepared.statements, {
        checks: prepared.checks, requiredChanges: prepared.requiredChanges,
      });
      return prepared.result;
    },
  };
}
