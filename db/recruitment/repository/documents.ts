import { recruitmentTenant } from "../tenancy";
import { normalizeCandidateName, normalizeJobTitle } from "../../../app/recruitment/titleNormalizer";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck, prepareTenantFileCompensationUpsert } from "../../fileCompensations";
import { runTenantTransaction } from "../../tenantTransactions";
import { refreshCandidateIdentityKeys } from "../candidateIdentityKeys";
import { buildCandidateWorkExperienceStatements } from "../candidateWorkExperiences";
import { prepareRecruitmentDocumentGuard } from "./documentGuards";
import type { RecruitmentActor } from "../types";
import { managedIntakeCandidateIds } from './core';
import { hasRecruitmentWorkbenchAccessWithDb, isActorInterviewer, resolveRecruitmentScope } from '../policy';

type Row = Record<string, unknown>;

type DocumentDependencies = {
  ready: () => Promise<D1Database>;
  text: (value: unknown, max?: number) => string;
  decimal: (value: unknown, fallback?: number, min?: number, max?: number, precision?: number) => number;
  object: (value: unknown) => Row;
  parse: (value: unknown, fallback?: unknown) => unknown;
  json: (value: unknown, max?: number) => string;
  now: () => string;
  id: (prefix: string) => string;
  documentPublic: (row: Row) => Record<string, unknown>;
  requisitionFor: (database: D1Database, requisitionId: string, actor?: RecruitmentActor) => Promise<Row | null>;
  applicationFor: (database: D1Database, applicationId: string, actor?: RecruitmentActor) => Promise<Row | null>;
  canAccessRequisition: (database: D1Database, actor: RecruitmentActor, requisitionId: string) => Promise<boolean>;
  canAccessApplication: (database: D1Database, actor: RecruitmentActor, applicationId: string) => Promise<boolean>;
  canAccessAnalysis: (database: D1Database, actor: RecruitmentActor, row: Row) => Promise<boolean>;
  canEditRequisition: (database: D1Database, actor: RecruitmentActor, requisitionId: string) => Promise<boolean>;
  canExecuteApplication: (database: D1Database, actor: RecruitmentActor, applicationId: string) => Promise<boolean>;
  hasOwnerPermissions: (role: RecruitmentActor["role"]) => boolean;
};

export type RecruitmentDocumentRegistration = {
  entityType: string; entityId: string; documentType: string; objectKey: string; originalName: string;
  contentType: string; size: number; sha256?: string; accessLevel?: string; retentionUntil?: string; extractedText?: string; extractionError?: string;
};

export type RecruitmentDocumentUpdate = { extractedText?: unknown; proposedFields?: unknown; extractionError?: unknown };

/** D1-owned document persistence. Public services call this only through named ports. */
export function createRecruitmentDocumentsRepository(dependencies: DocumentDependencies) {
  const auditStatement = (database: D1Database, group: string, actor: RecruitmentActor, action: string, documentId: string, before: unknown, after: unknown, createdAt: string) =>
    database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,'document',?,?,?,'{}',?)")
      .bind(group, dependencies.id("RAE"), actor.username, action, documentId, dependencies.json(before), dependencies.json(after), createdAt);

  const canReadApplicationDocument = async (database: D1Database, actor: RecruitmentActor, applicationId: string) => {
    const application = await dependencies.applicationFor(database, applicationId, actor);
    if (!application) return false;
    if (await dependencies.canAccessRequisition(database, actor, String(application.requisition_id))) return true;
    // Department managers can retain the established read contract when they
    // are named on the interview, but never acquire mutation authority from it.
    return actor.role === "department_manager" && await dependencies.canAccessApplication(database, actor, applicationId);
  };

  const canReadInterviewDocument = async (database: D1Database, actor: RecruitmentActor, interviewId: string) => {
    const group = (await recruitmentTenant(database, actor)).accountGroupId;
    const interview = await database.prepare("SELECT application_id,interviewer_usernames,status FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ")
      .bind(group,interviewId).first<{ application_id: string; interviewer_usernames: unknown; status: string }>();
    if (!interview || interview.status === "cancelled") return false;
    const application = await dependencies.applicationFor(database, interview.application_id, actor);
    if (application && await dependencies.canAccessRequisition(database, actor, String(application.requisition_id))) return true;
    const interviewers = dependencies.parse(interview.interviewer_usernames, []);
    const scope = await resolveRecruitmentScope(database,actor);
    return Array.isArray(interviewers) && interviewers.some(ref => isActorInterviewer(scope,ref));
  };

  const canReadCandidateDocument = async (database: D1Database, actor: RecruitmentActor, candidateId: string) => {
    const group = (await recruitmentTenant(database, actor)).accountGroupId;
    const candidate = await database.prepare("SELECT owner_username FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ")
      .bind(group,candidateId).first<{ owner_username: string }>();
    if (!candidate) return false;
    if (await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor))) return true;
    const applications = await database.prepare("SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2 AND deleted_at='' ) ")
      .bind(group,candidateId).all<{ id: string }>();
    return (await Promise.all((applications.results ?? []).map((application) =>
      canReadApplicationDocument(database, actor, application.id)))).some(Boolean);
  };

  const canReadDocumentOwner = async (database: D1Database, actor: RecruitmentActor, entityType: string, entityId: string) => {
    const group = (await recruitmentTenant(database, actor)).accountGroupId;
    if (entityType === "requisition") return dependencies.canAccessRequisition(database, actor, entityId);
    if (entityType === "job") {
      const opening = await database.prepare("SELECT requisition_id FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<{ requisition_id: string }>();
      return Boolean(opening && await dependencies.canAccessRequisition(database, actor, opening.requisition_id));
    }
    if (entityType === "application") return canReadApplicationDocument(database, actor, entityId);
    if (entityType === "candidate") return canReadCandidateDocument(database, actor, entityId);
    if (entityType === "interview") return canReadInterviewDocument(database, actor, entityId);
    return false;
  };

  const canUpdateDocumentOwner = async (database: D1Database, actor: RecruitmentActor, entityType: string, entityId: string) => {
    const group = (await recruitmentTenant(database, actor)).accountGroupId;
    if (actor.role === "visitor" || actor.role === "department_manager") return false;
    if (entityType === "application") return dependencies.canExecuteApplication(database, actor, entityId);
    if (entityType === "interview") {
      const interview = await database.prepare("SELECT application_id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2 AND status<>'cancelled') ")
        .bind(group,entityId).first<{ application_id: string }>();
      return Boolean(interview && await dependencies.canExecuteApplication(database, actor, interview.application_id));
    }
    if (entityType === "requisition") return dependencies.canEditRequisition(database, actor, entityId);
    if (entityType === "job") {
      const opening = await database.prepare("SELECT requisition_id FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<{ requisition_id: string }>();
      return Boolean(opening && await dependencies.canEditRequisition(database, actor, opening.requisition_id));
    }
    if (entityType === "candidate") {
      const candidate = await database.prepare("SELECT owner_username FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ")
        .bind(group,entityId).first<{ owner_username: string }>();
      return Boolean(candidate) && await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor));
    }
    return false;
  };

  const getRecruitmentDocument = async (actor: RecruitmentActor, documentId: string) => {
    const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
    const row = await database.prepare("SELECT * FROM recruitment_documents WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(group,documentId).first<Row>();
    if (!row) return null;
    if (row.entity_type === "candidate" && row.document_type === "photo") {
      const candidateId = String(row.entity_id);
      const candidate = await database.prepare("SELECT id,owner_username FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''").bind(group,candidateId).first<Row>();
      if (!candidate) return null;
      const assignments = await database.prepare(`SELECT r.*,a.candidate_id,a.requisition_id FROM recruitment_requisitions r JOIN recruitment_applications a ON a.account_group_id=r.account_group_id AND a.requisition_id=r.id
        WHERE a.account_group_id=? AND a.candidate_id=? AND a.deleted_at='' AND r.deleted_at=''`).bind(group,candidateId).all<Row>();
      const managed = managedIntakeCandidateIds(await resolveRecruitmentScope(database,actor),[candidate],assignments.results,assignments.results);
      if (!managed.has(candidateId)) return null;
    } else if (!await canReadDocumentOwner(database, actor, String(row.entity_type), String(row.entity_id))) return null;
    return row && storedObjectBelongsToGroup(group, String(row.object_key)) ? { row, public: dependencies.documentPublic(row) } : null;
  };

  return {
    async registerRecruitmentDocument(actor: RecruitmentActor, input: RecruitmentDocumentRegistration) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
      const guard = await prepareRecruitmentDocumentGuard(database, actor, input.entityType, input.entityId);
      if (!await canUpdateDocumentOwner(database, actor, input.entityType, input.entityId)) throw expectedHttpError("access_denied");
      const documentId = dependencies.id("DOC"); const createdAt = dependencies.now(); const extracted = dependencies.text(input.extractedText, 120_000);
      const extractionError = dependencies.text(input.extractionError, 2_000) || (extracted ? "" : "附件中没有提取到可读文字，请人工补充附件原文。");
      const row: Row = {
        account_group_id: group, id: documentId, entity_type: input.entityType, entity_id: input.entityId,
        document_type: dependencies.text(input.documentType, 80) || "attachment", object_key: input.objectKey,
        original_name: dependencies.text(input.originalName, 240), content_type: dependencies.text(input.contentType, 160) || "application/octet-stream",
        size: input.size, sha256: dependencies.text(input.sha256, 80), extraction_status: extractionError ? "failed" : "needs_review",
        extracted_text: extracted, proposed_fields: "{}", confirmed_fields: "{}", access_level: dependencies.text(input.accessLevel, 40) || "restricted",
        retention_until: dependencies.text(input.retentionUntil, 40), extraction_error: extractionError, uploaded_by: actor.username,
        version: 1, deleted_at: "", created_at: createdAt, updated_at: createdAt,
      };
      const statements = [database.prepare("INSERT INTO recruitment_documents(account_group_id,id,entity_type,entity_id,document_type,object_key,original_name,content_type,size,sha256,extraction_status,extracted_text,proposed_fields,confirmed_fields,access_level,retention_until,extraction_error,uploaded_by,version,deleted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'{}','{}',?13,?14,?15,?16,1,'',?17,?18)")
        .bind(group,documentId, row.entity_type, row.entity_id, row.document_type, row.object_key, row.original_name, row.content_type, row.size, row.sha256, row.extraction_status, row.extracted_text, row.access_level, row.retention_until, row.extraction_error, row.uploaded_by, createdAt, createdAt)];
      if (input.entityType === "interview" && input.documentType === "transcript") {
        statements.push(database.prepare("UPDATE recruitment_interviews SET transcript_document_id=?2,version=version+1,updated_at=?3 WHERE recruitment_interviews.account_group_id=?1 AND ( id=?4) ").bind(group,documentId, createdAt, input.entityId));
      }
      statements.push(database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
        .bind(group,dependencies.id("RAE"), actor.username, "upload_document", "document", documentId, "{}", dependencies.json(row), dependencies.json({ objectKey: "[protected]" }), createdAt));
      await runTenantTransaction(database, guard.scope, statements, {
        checks: [...guard.checks, tenantObjectKeyReferenceCheck(database, guard.scope, input.objectKey)],
        requiredChanges: statements.map((_, index) => index),
      });
      return dependencies.documentPublic(row);
    },

    getRecruitmentDocument,

    async getRecruitmentDocumentAnalysisTarget(actor: RecruitmentActor, documentId: string) {
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId;
      const document = await getRecruitmentDocument(actor, documentId);
      if (!document) throw expectedHttpError("resource_not_found");
      if (document.row.document_type === "photo") throw expectedHttpError("invalid_request");
      if (!String(document.row.extracted_text || "").trim()) throw expectedHttpError("invalid_request");
      const entityType = String(document.row.entity_type); const entityId = String(document.row.entity_id);
      if (entityType === "requisition") return { analysisType: "job_extraction" as const, subjectType: "requisition", subjectId: entityId, requisitionId: entityId };
      if (entityType === "job") {
        const opening = await database.prepare("SELECT requisition_id FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<{ requisition_id: string }>();
        if (!opening) throw expectedHttpError("resource_not_found");
        return { analysisType: "job_extraction" as const, subjectType: "requisition", subjectId: opening.requisition_id, requisitionId: opening.requisition_id };
      }
      if (entityType === "candidate") return { analysisType: "candidate_profile" as const, subjectType: "candidate", subjectId: entityId };
      if (entityType === "application") {
        const application = await dependencies.applicationFor(database, entityId, actor);
        if (!application) throw expectedHttpError("resource_not_found");
        return { analysisType: "application_match" as const, subjectType: "application", subjectId: entityId, applicationId: entityId, requisitionId: String(application.requisition_id) };
      }
      if (entityType === "interview") {
        const interview = await database.prepare("SELECT application_id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<{ application_id: string }>();
        if (!interview) throw expectedHttpError("resource_not_found");
        return { analysisType: "interview_transcript" as const, subjectType: "interview", subjectId: entityId, applicationId: interview.application_id };
      }
      throw expectedHttpError("invalid_request");
    },

    async updateRecruitmentDocument(actor: RecruitmentActor, documentId: string, input: RecruitmentDocumentUpdate) {
      if (actor.role === "department_manager") throw expectedHttpError("access_denied");
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId; const current = await getRecruitmentDocument(actor, documentId); if (!current) throw expectedHttpError("resource_not_found");
      const guard = await prepareRecruitmentDocumentGuard(database, actor, String(current.row.entity_type), String(current.row.entity_id), current.row);
      if (!await canUpdateDocumentOwner(database, actor, String(current.row.entity_type), String(current.row.entity_id))) throw expectedHttpError("access_denied");
      const statements: D1PreparedStatement[] = [];
      const requiredChanges: number[] = [];
      const createdAt = dependencies.now(); const extractedChanged = input.extractedText !== undefined;
      const extracted = extractedChanged ? dependencies.text(input.extractedText, 120_000) : String(current.row.extracted_text);
      const proposed = input.proposedFields !== undefined ? dependencies.object(input.proposedFields) : dependencies.parse(current.row.proposed_fields);
      const error = input.extractionError !== undefined ? dependencies.text(input.extractionError, 2_000) : extractedChanged && extracted ? "" : String(current.row.extraction_error);
      const status = error ? "failed" : "needs_review";
      statements.push(database.prepare("UPDATE recruitment_documents SET extracted_text=?2,proposed_fields=?3,extraction_status=?4,extraction_error=?5,version=version+1,updated_at=?6 WHERE recruitment_documents.account_group_id=?1 AND ( id=?7) ")
        .bind(group,extracted, dependencies.json(proposed), status, error, createdAt, documentId));
        requiredChanges.push(statements.length - 1);
      const runId = dependencies.id("EXT");
      statements.push(database.prepare("INSERT INTO recruitment_extraction_runs(account_group_id,id,document_id,status,extractor,extractor_version,input_hash,output_text,proposed_fields,error_message,created_by,started_at,completed_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)")
        .bind(group,runId, documentId, error ? "failed" : extracted ? "succeeded" : "needs_review", "manual", "v1", String(current.row.sha256 || ""), extracted, dependencies.json(proposed), error, actor.username, createdAt, createdAt));
        requiredChanges.push(statements.length - 1);
      statements.push(auditStatement(database, group, actor, "update_document_extraction", documentId, current.row, { ...current.row, extracted_text: extracted, proposed_fields: dependencies.json(proposed), extraction_status: status, extraction_error: error, version: Number(current.row.version) + 1, updated_at: createdAt }, createdAt));
      requiredChanges.push(statements.length - 1);
      await runTenantTransaction(database, guard.scope, statements, { checks: guard.checks, requiredChanges });
      const item = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2) ").bind(group,documentId).first<Row>();
      return item ? dependencies.documentPublic(item) : null;
    },

    async confirmDocumentExtraction(actor: RecruitmentActor, documentId: string, confirmedFields: Row) {
      if (actor.role === "department_manager") throw expectedHttpError("access_denied");
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId; const current = await getRecruitmentDocument(actor, documentId); if (!current) throw expectedHttpError("resource_not_found");
      const guard = await prepareRecruitmentDocumentGuard(database, actor, String(current.row.entity_type), String(current.row.entity_id), current.row);
      if (!await canUpdateDocumentOwner(database, actor, String(current.row.entity_type), String(current.row.entity_id))) throw expectedHttpError("access_denied");
      if (!Object.keys(confirmedFields).length) throw expectedHttpError("invalid_request");
      const statements: D1PreparedStatement[] = [];
      const requiredChanges: number[] = [];
      const createdAt = dependencies.now(); const entityType = String(current.row.entity_type);
      if (entityType === "requisition" || entityType === "job") {
        let requisitionId = String(current.row.entity_id);
        if (entityType === "job") {
          const opening = await database.prepare("SELECT requisition_id FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( id=?2) ").bind(group,requisitionId).first<{ requisition_id: string }>();
          requisitionId = opening?.requisition_id ?? "";
        }
        if (!requisitionId) throw expectedHttpError("invalid_request");
        if (!await dependencies.canEditRequisition(database, actor, requisitionId)) throw expectedHttpError("access_denied");
        const requisition = await dependencies.requisitionFor(database, requisitionId, actor); if (!requisition) throw expectedHttpError("resource_not_found");
        const confirmedTitle = normalizeJobTitle(confirmedFields.title);
        const confirmedBusinessUnit = dependencies.text(confirmedFields.businessUnit, 120) || String(requisition.business_unit || "");
        const confirmedDepartment = dependencies.text(confirmedFields.department, 120) || String(requisition.department || "");
        const confirmedBusinessReason = dependencies.text(confirmedFields.businessReason, 6_000) || String(requisition.business_reason || "");
        const profileFields = { ...confirmedFields };
        delete profileFields.title; delete profileFields.businessUnit; delete profileFields.department; delete profileFields.businessReason;
        const merged = { ...dependencies.object(dependencies.parse(requisition.job_profile_payload)), ...profileFields };
        statements.push(database.prepare("UPDATE recruitment_requisitions SET title=?2,business_unit=?3,department=?4,reason=?5,business_reason=?6,job_profile_payload=?7,version=version+1,updated_at=?8 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?9) ")
          .bind(group,confirmedTitle || requisition.title, confirmedBusinessUnit, confirmedDepartment, confirmedBusinessReason, confirmedBusinessReason, dependencies.json(merged), createdAt, requisitionId));
        requiredChanges.push(statements.length - 1);
        if (confirmedTitle) statements.push(database.prepare("UPDATE recruitment_openings SET title=?2,version=version+1,updated_at=?3 WHERE recruitment_openings.account_group_id=?1 AND ( requisition_id=?4) ").bind(group,confirmedTitle, createdAt, requisitionId));

        const latest = await database.prepare("SELECT max(version) AS version FROM recruitment_job_profile_versions WHERE account_group_id=? AND requisition_id=?")
          .bind(group, requisitionId).first<{ version: number | null }>();
        statements.push(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?,?,?,?,?,'draft','','',?,?)")
          .bind(group, dependencies.id("JPV"), requisitionId, Number(latest?.version || 0) + 1, dependencies.json(merged), actor.username, createdAt));
        requiredChanges.push(statements.length - 1);
      } else if (entityType === "candidate") {
        if ("positionCategoryIds" in confirmedFields) throw expectedHttpError("invalid_request");
        const candidateId = String(current.row.entity_id); const candidate = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group,candidateId).first<Row>();
        if (!candidate) throw expectedHttpError("resource_not_found");
        const profile = { ...dependencies.object(dependencies.parse(candidate.profile_payload)), ...confirmedFields };
        const name = normalizeCandidateName(confirmedFields.name) || String(candidate.name);
        const email = confirmedFields.email !== undefined ? dependencies.text(confirmedFields.email, 320) : String(candidate.email);
        const phone = confirmedFields.phone !== undefined ? dependencies.text(confirmedFields.phone, 80) : String(candidate.phone);
        const payload = dependencies.json(profile);
        statements.push(database.prepare("UPDATE recruitment_candidates SET name=?2,email=?3,phone=?4,current_title=?5,experience_years=?6,education=?7,location=?8,summary=?9,profile_payload=?10,version=version+1,updated_at=?11 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?12) ")
          .bind(group, name, email, phone, confirmedFields.currentTitle !== undefined ? dependencies.text(confirmedFields.currentTitle, 240) : candidate.current_title, confirmedFields.experienceYears === null ? null : confirmedFields.experienceYears !== undefined ? dependencies.decimal(confirmedFields.experienceYears, 0, 0, 80, 1) : candidate.experience_years, confirmedFields.education !== undefined ? dependencies.text(confirmedFields.education, 240) : candidate.education, confirmedFields.location !== undefined ? dependencies.text(confirmedFields.location, 240) : candidate.location, confirmedFields.summary !== undefined ? dependencies.text(confirmedFields.summary, 6_000) : candidate.summary, payload, createdAt, candidateId));
        requiredChanges.push(statements.length - 1);
        statements.push(...await refreshCandidateIdentityKeys(database, group, { id: candidateId, name, email, phone, profile_payload: payload }, createdAt));
        if (current.row.document_type === "resume") statements.push(
          database.prepare("DELETE FROM candidate_work_experiences WHERE account_group_id=? AND candidate_id=? AND source_doc_id=? AND source_kind IN ('intake','mail_parsed')")
            .bind(group, candidateId, documentId),
          ...buildCandidateWorkExperienceStatements(database, group, {
            candidateId, sourceKind: "resume_confirmed", sourceDocId: documentId, profile: confirmedFields,
            resumeText: String(current.row.extracted_text || ""), updatedAt: createdAt,
          }),
        );
      }
      statements.push(database.prepare("UPDATE recruitment_documents SET confirmed_fields=?2,extraction_status='confirmed',version=version+1,updated_at=?3 WHERE recruitment_documents.account_group_id=?1 AND ( id=?4) ")
        .bind(group,dependencies.json(confirmedFields), createdAt, documentId));
        requiredChanges.push(statements.length - 1);
      statements.push(auditStatement(database, group, actor, "confirm_extraction", documentId, current.row, { ...current.row, confirmed_fields: dependencies.json(confirmedFields), extraction_status: "confirmed", version: Number(current.row.version) + 1, updated_at: createdAt }, createdAt));
      requiredChanges.push(statements.length - 1);
      await runTenantTransaction(database, guard.scope, statements, { checks: guard.checks, requiredChanges });
      const item = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2) ").bind(group,documentId).first<Row>();
      return item ? dependencies.documentPublic(item) : null;
    },

    async deleteRecruitmentDocument(actor: RecruitmentActor, documentId: string) {
      if (actor.role === "department_manager") throw expectedHttpError("access_denied");
      const database = await dependencies.ready();
      const group = (await recruitmentTenant(database, actor)).accountGroupId; const current = await getRecruitmentDocument(actor, documentId); if (!current) throw expectedHttpError("resource_not_found");
      const guard = await prepareRecruitmentDocumentGuard(database, actor, String(current.row.entity_type), String(current.row.entity_id), current.row);
      if (!await canUpdateDocumentOwner(database, actor, String(current.row.entity_type), String(current.row.entity_id))) throw expectedHttpError("access_denied");
      const deletedAt = dependencies.now();
      const statements = [database.prepare("UPDATE recruitment_documents SET object_key='',deleted_at=?2,updated_at=?3,version=version+1 WHERE recruitment_documents.account_group_id=?1 AND ( id=?4 AND deleted_at='') ").bind(group,deletedAt, deletedAt, documentId)];
      if (current.row.entity_type === "candidate" && current.row.document_type === "resume") {
        statements.push(database.prepare(`DELETE FROM candidate_work_experiences
          WHERE account_group_id=? AND candidate_id=? AND source_doc_id=? AND source_kind IN ('intake','resume_confirmed','mail_parsed')`)
          .bind(group, current.row.entity_id, documentId));
      }
      if (String(current.row.entity_type) === "interview") statements.push(database.prepare("UPDATE recruitment_interviews SET transcript_document_id='',version=version+1,updated_at=?2 WHERE recruitment_interviews.account_group_id=?1 AND ( id=?3 AND transcript_document_id=?4) ").bind(group,deletedAt, String(current.row.entity_id), documentId));
      const countIndex = statements.length;
      statements.push(database.prepare("SELECT count(*) AS count FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( object_key=?2 AND deleted_at='' ) ").bind(group,String(current.row.object_key)));
      statements.push(database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10 WHERE EXISTS (SELECT 1 FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?11 AND deleted_at=?12) )")
        .bind(group,dependencies.id("RAE"), actor.username, "delete_document", "document", documentId, dependencies.json(current.row), dependencies.json({ ...current.row, deleted_at: deletedAt }), "{}", deletedAt, documentId, deletedAt));
      const cleanup = await prepareTenantFileCompensationUpsert(database, guard.scope, { kind: "delete-unregistered-object", objectKey: String(current.row.object_key),
        domain: "recruitment-os", recordId: documentId, reasonCode: "document_deleted" });
      statements.push(cleanup.statement);
      const results = await runTenantTransaction(database, guard.scope, statements, { checks: guard.checks, requiredChanges: [0, statements.length - 2, statements.length - 1] });
      if (!results[0]?.meta.changes) throw expectedHttpError("state_conflict");
      const remaining = (results[countIndex]?.results?.[0] ?? {}) as { count?: number };
      return { id: documentId, deleted: true, objectKey: current.row.object_key, deleteObject: false, cleanupPending: Number(remaining.count ?? 0) === 0 };
    },
  };
}
