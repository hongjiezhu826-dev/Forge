import { hasRecruitmentWorkbenchAccessWithDb } from "./policy";
import type { TenantScope } from "../accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { refreshCandidateIdentityKeys } from "./candidateIdentityKeys";
import { buildCandidateWorkExperienceStatements } from "./candidateWorkExperiences";

type StoredResume = {
  name: string;
  objectKey: string;
  originalName: string;
  contentType: string;
  size: number;
  sha256: string;
  extractedText: string;
  extractionError: string;
  retentionUntil: string;
};

type ResumeReceipt = { id: string; entity_id: string; extraction_status: string };

const resumeByHash = `FROM recruitment_documents d JOIN recruitment_candidates c
  ON c.account_group_id=d.account_group_id AND c.id=d.entity_id AND c.deleted_at=''
  WHERE d.account_group_id=? AND d.sha256=? AND d.document_type='resume'
    AND d.entity_type='candidate' AND d.deleted_at=''`;

export async function findImportedResume(db: D1Database, scope: TenantScope, fingerprint: string) {
  if (!await hasRecruitmentWorkbenchAccessWithDb(db,scope)) throw expectedHttpError("access_denied");
  return db.prepare(`SELECT d.id,d.entity_id,d.extraction_status ${resumeByHash}
    ORDER BY EXISTS(SELECT 1 FROM recruitment_applications a WHERE a.account_group_id=c.account_group_id
      AND a.candidate_id=c.id AND a.deleted_at='' AND a.status='active' AND a.current_stage NOT IN ('screening','rejected','withdrawn','talent_pool')) DESC,
      EXISTS(SELECT 1 FROM recruitment_applications a WHERE a.account_group_id=c.account_group_id
        AND a.candidate_id=c.id AND a.deleted_at='' AND a.status='active') DESC,
      c.status='active' DESC, c.created_at, c.id, d.created_at, d.id LIMIT 1`)
    .bind(scope.accountGroupId,fingerprint).first<ResumeReceipt>();
}

export async function registerTalentResume(db: D1Database, scope: TenantScope, file: StoredResume): Promise<ResumeReceipt> {
  if (!await hasRecruitmentWorkbenchAccessWithDb(db,scope)) throw expectedHttpError("access_denied");
  if (!/^[0-9a-f]{64}$/.test(file.sha256)) throw expectedHttpError("invalid_request");
  const group=scope.accountGroupId, candidateId="CAN-"+crypto.randomUUID(), documentId="DOC-"+crypto.randomUUID();
  const now=new Date().toISOString();
  const profile=JSON.stringify({source:"talent_library_resume",resumeText:file.extractedText.slice(0,120_000)});
  const extractionStatus=file.extractionError || !file.extractedText.trim() ? "uploaded" : "needs_review";
  await runTenantTransaction(db,scope,[
    db.prepare(`INSERT INTO recruitment_candidates(account_group_id,id,owner_username,name,summary,profile_payload,status,created_at,updated_at)
      VALUES(?,?,?,?,'由简历附件导入，等待人工确认',?,'pending_review',?,?)`)
      .bind(group,candidateId,scope.actorUsername,file.name,profile,now,now),
    db.prepare(`INSERT INTO recruitment_documents(account_group_id,id,entity_type,entity_id,document_type,object_key,original_name,
      content_type,size,sha256,extraction_status,extracted_text,access_level,retention_until,extraction_error,uploaded_by,created_at,updated_at)
      VALUES(?,?,'candidate',?,'resume',?,?,?,?,?,?,?,'restricted',?,?,?,?,?)`)
      .bind(group,documentId,candidateId,file.objectKey,file.originalName,file.contentType,file.size,file.sha256,
        extractionStatus,file.extractedText.slice(0,120_000),file.retentionUntil,file.extractionError.slice(0,400),scope.actorUsername,now,now),
    db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,
      before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'create_candidate','candidate',?,'{}',?,'{}',?)`)
      .bind(group,crypto.randomUUID(),scope.actorUsername,candidateId,JSON.stringify({id:candidateId,status:"pending_review",source:"talent_library_resume",documentId}),now),
    ...await refreshCandidateIdentityKeys(db, group, { id: candidateId, name: file.name, email: "", phone: "", profile_payload: profile }, now),
    ...buildCandidateWorkExperienceStatements(db, group, { candidateId, sourceKind: "intake", sourceDocId: documentId,
      resumeText: file.extractedText, updatedAt: now }),
  ],{checks:[tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 ${resumeByHash})`,group,file.sha256)],requiredChanges:[0,1,2]});
  return {id:documentId,entity_id:candidateId,extraction_status:extractionStatus};
}
