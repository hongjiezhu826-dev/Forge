import type { TenantScope } from "../../accountGroupTypes";
import { tenantTransactionCheck } from "../../tenantTransactions";
import { prepareTenantFileCompensationUpsert } from "../../fileCompensations";

// Source selection is explicit and scoped on every association. The snapshot is
// checked inside the deletion transaction so a new attachment cannot be orphaned.
const DOCUMENTS = `SELECT d.id,d.version,d.object_key FROM recruitment_documents d WHERE d.account_group_id=?1 AND (
  d.entity_type='candidate' AND d.entity_id=?2 OR
  d.entity_type='application' AND d.entity_id IN (SELECT id FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2) OR
  d.entity_type='interview' AND d.entity_id IN (SELECT i.id FROM recruitment_interviews i JOIN recruitment_applications a
    ON a.account_group_id=i.account_group_id AND a.id=i.application_id WHERE i.account_group_id=?1 AND a.candidate_id=?2)) ORDER BY d.id`;
const RUNS = `SELECT r.id FROM recruitment_ai_analysis_runs r WHERE r.account_group_id=?1 AND (
  r.subject_type='candidate' AND r.subject_id=?2 OR r.application_id IN (SELECT id FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2) OR
  r.subject_type='application' AND r.subject_id IN (SELECT id FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2) OR
  r.subject_type='interview' AND r.subject_id IN (SELECT i.id FROM recruitment_interviews i JOIN recruitment_applications a
    ON a.account_group_id=i.account_group_id AND a.id=i.application_id WHERE i.account_group_id=?1 AND a.candidate_id=?2)) ORDER BY r.id`;
const APPLICATIONS = `SELECT id FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2 ORDER BY id`;
const APPROVALS = `SELECT approval_id FROM recruitment_offer_approval_links WHERE account_group_id=?1
  AND application_id IN (${APPLICATIONS}) ORDER BY approval_id`;

export async function prepareRecruitmentCandidatePurge(database: D1Database, scope: TenantScope, candidateId: string, recycleId: string) {
  const group = scope.accountGroupId;
  const snapshotSql = `SELECT json_object('documents',(SELECT json_group_array(json_object('id',id,'version',version,'key',object_key)) FROM (${DOCUMENTS})),
    'runs',(SELECT json_group_array(id) FROM (${RUNS})),
    'applications',(SELECT json_group_array(id) FROM (${APPLICATIONS})),
    'approvals',(SELECT json_group_array(approval_id) FROM (${APPROVALS}))) AS snapshot`;
  const row = await database.prepare(snapshotSql).bind(group, candidateId).first<{ snapshot: string }>();
  const snapshot = JSON.parse(row!.snapshot) as { documents: Array<{ id: string; version: number; key: string }>; runs: string[]; applications: string[]; approvals: string[] };
  const checks = [tenantTransactionCheck(database, `(${snapshotSql})=?3`, group, candidateId, row!.snapshot),
    tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs r WHERE r.account_group_id=?
      AND r.id IN (SELECT value FROM json_each(?)) AND r.status IN ('queued','running','canceling'))`, group, JSON.stringify(snapshot.runs)),
    tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM account_group_file_io io WHERE io.target_group_id=?
      AND io.object_key IN (SELECT json_extract(value,'$.key') FROM json_each(?)) AND io.state IN ('active','uncertain'))`, group, JSON.stringify(snapshot.documents)),
    // SMTP may already have accepted the message. Keep its durable result row until the sender settles.
    tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=?1
      AND (candidate_id=?2 OR application_id IN (${APPLICATIONS})) AND status='sending')`, group, candidateId),
    tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_recommendation_files f
      JOIN recruitment_recommendation_deliveries d ON d.account_group_id=f.account_group_id AND d.id=f.delivery_id
      JOIN recruitment_recommendations r ON r.account_group_id=d.account_group_id AND r.id=d.recommendation_id
      WHERE f.account_group_id=? AND r.candidate_id=? AND f.status='sending')`, group, candidateId),
    tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_background_checks WHERE account_group_id=?1
      AND (candidate_id=?2 OR application_id IN (${APPLICATIONS})) AND settled_at='')`, group, candidateId)];
  const runIds = JSON.stringify(snapshot.runs);
  const approvalIds = JSON.stringify(snapshot.approvals), applicationIds = JSON.stringify(snapshot.applications);
  const statements = [
    database.prepare('DELETE FROM forge_approval_decision_claims WHERE account_group_id=? AND approval_id IN (SELECT value FROM json_each(?))').bind(group, approvalIds),
    database.prepare('DELETE FROM forge_messages WHERE account_group_id=? AND reference_id IN (SELECT value FROM json_each(?))').bind(group, approvalIds),
    database.prepare("DELETE FROM forge_action_items WHERE account_group_id=? AND source_type='approval' AND source_id IN (SELECT value FROM json_each(?))").bind(group, approvalIds),
    database.prepare('DELETE FROM recruitment_offer_approval_links WHERE account_group_id=? AND application_id IN (SELECT value FROM json_each(?))').bind(group, applicationIds),
    database.prepare('DELETE FROM recruitment_offer_drafts WHERE account_group_id=? AND application_id IN (SELECT value FROM json_each(?))').bind(group, applicationIds),
    database.prepare('DELETE FROM forge_approvals WHERE account_group_id=? AND id IN (SELECT value FROM json_each(?))').bind(group, approvalIds),
    database.prepare("DELETE FROM forge_ai_apply_receipts WHERE account_group_id=? AND run_store='recruitment' AND run_id IN (SELECT value FROM json_each(?))").bind(group, runIds),
    database.prepare("DELETE FROM forge_ai_run_events WHERE account_group_id=? AND run_store='recruitment' AND run_id IN (SELECT value FROM json_each(?))").bind(group, runIds)];
  const requiredChanges: number[] = [];
  for (const key of new Set(snapshot.documents.map((document) => document.key).filter(Boolean))) {
    const cleanup = await prepareTenantFileCompensationUpsert(database, scope, { kind: "delete-unregistered-object", objectKey: key,
      domain: "recruitment-purge", recordId: recycleId, reasonCode: "recruitment_purge_cleanup" });
    requiredChanges.push(statements.length); statements.push(cleanup.statement);
  }
  const after = [tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=?1 AND id=?2)
    AND NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=?2)
    AND NOT EXISTS(SELECT 1 FROM recruitment_documents WHERE account_group_id=?1 AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?3)))
    AND NOT EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=?1 AND id IN (SELECT value FROM json_each(?4)))
    AND NOT EXISTS(SELECT 1 FROM forge_ai_run_events WHERE account_group_id=?1 AND run_store='recruitment' AND run_id IN (SELECT value FROM json_each(?4)))
    AND NOT EXISTS(SELECT 1 FROM forge_ai_apply_receipts WHERE account_group_id=?1 AND run_store='recruitment' AND run_id IN (SELECT value FROM json_each(?4)))
    AND NOT EXISTS(SELECT 1 FROM forge_approvals WHERE account_group_id=?1 AND id IN (SELECT value FROM json_each(?5)))
    AND NOT EXISTS(SELECT 1 FROM recruitment_offer_approval_links WHERE account_group_id=?1 AND application_id IN (SELECT value FROM json_each(?6)))
    AND NOT EXISTS(SELECT 1 FROM recruitment_offer_drafts WHERE account_group_id=?1 AND application_id IN (SELECT value FROM json_each(?6)))
    AND NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=?1 AND (candidate_id=?2 OR application_id IN (SELECT value FROM json_each(?6))))`,
    group, candidateId, JSON.stringify(snapshot.documents), runIds, approvalIds, applicationIds)];
  return { statements, checks, after, requiredChanges, fileCount: snapshot.documents.filter((document) => document.key).length };
}
