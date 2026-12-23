import { requireTenantScope, revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import type { TenantScope } from "../../accountGroupTypes";
import { syncHiredEmployeeProjection } from "../../employee/hiredProjection";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { canManageRequisition, resolveRecruitmentScope, RETAINED_LIBRARY_SOURCES } from "../policy";
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from "../tenancy";

const DAY_MS = 24 * 60 * 60 * 1000;
type Helpers = { id(prefix: string): string; object(value: unknown): Record<string, unknown>; parse(value: unknown): unknown; json(value: unknown): string };
type Application = { id: string; candidate_id: string; requisition_id: string; current_stage: string; version: number; stage_entered_at: string;
  business_unit: string; department: string; created_by: string; hrbp_username: string; status: string };

export function createRecruitmentRetentionRepository(database: D1Database, helpers: Helpers, context?: TenantScope) {
  const scope = requireTenantScope({ accountGroup: context });
  const group = scope.accountGroupId;
  const actor = { userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope };
  async function applications() {
    await revalidateTenantScope(database, scope);
    const permissions = await resolveRecruitmentScope(database, actor);
    const rows = await database.prepare(`SELECT a.id,a.candidate_id,a.requisition_id,a.current_stage,a.version,
      r.business_unit,r.department,r.created_by,r.hrbp_username,r.status,
      coalesce((SELECT e.created_at FROM recruitment_stage_events e WHERE e.account_group_id=a.account_group_id
        AND e.application_id=a.id AND e.to_stage=a.current_stage ORDER BY e.created_at DESC LIMIT 1),a.updated_at) stage_entered_at
      FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      WHERE a.account_group_id=? AND a.deleted_at='' AND a.current_stage IN ('hired','rejected','withdrawn') ORDER BY a.id`)
      .bind(group).all<Application>();
    return (rows.results || []).filter((row) => canManageRequisition(permissions, { id: row.requisition_id, businessUnit: row.business_unit,
      department: row.department, createdBy: row.created_by, hrbpUsername: row.hrbp_username, status: row.status }));
  }
  async function synchronizeHiredApplication(applicationId: string, updatedAt: string, hireDate = "") {
    return syncHiredEmployeeProjection(database, scope, applicationId, updatedAt, hireDate);
  }
  async function markCandidateHired(candidateId: string, updatedAt: string) {
    const application = (await applications()).find((row) => row.candidate_id === candidateId && row.current_stage === "hired");
    if (application) await synchronizeHiredApplication(application.id, updatedAt, application.stage_entered_at.slice(0, 10));
  }
  async function synchronizeHiredCandidateStates(updatedAt: string) {
    for (const application of await applications()) {
      if (application.current_stage === "hired") await synchronizeHiredApplication(application.id, updatedAt, application.stage_entered_at.slice(0, 10));
    }
  }
  async function runRetention(referenceAt: string) {
    const authorization = await recruitmentAuthorizationSnapshot(database, scope);
    for (const application of await applications()) {
      const stage = application.current_stage;
      const cutoff = new Date(referenceAt).getTime() - (stage === "hired" ? 7 : 1) * DAY_MS;
      if (!Number.isFinite(Date.parse(application.stage_entered_at)) || Date.parse(application.stage_entered_at) > cutoff) continue;
      const archiveType = stage === "hired" ? "hired_library" : "resume_recycle";
      if (await database.prepare("SELECT id FROM recruitment_candidate_archives WHERE account_group_id=? AND application_id=? AND archive_type=? AND status='active'")
        .bind(group, application.id, archiveType).first()) continue;
      const archiveId = helpers.id("ARC");
      const reason = stage === "hired" ? "已录用满 7 天自动沉淀人才库" : "淘汰或候选人退出满 24 小时自动归入简历回收站";
      const statements = [database.prepare(`INSERT INTO recruitment_candidate_archives(account_group_id,id,application_id,candidate_id,archive_type,source_stage,status,reason,archived_at,created_at,updated_at)
        SELECT ?,?,?,?,?,?,'active',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives WHERE account_group_id=? AND application_id=? AND archive_type=? AND status='active')`)
        .bind(group, archiveId, application.id, application.candidate_id, archiveType, stage, reason, referenceAt, referenceAt, referenceAt, group, application.id, archiveType)];
      if (stage !== "hired") statements.push(database.prepare(`UPDATE recruitment_candidates SET status='archived',version=version+1,updated_at=?
        WHERE account_group_id=? AND id=? AND deleted_at='' AND status<>'archived'
        AND COALESCE(json_extract(CASE WHEN json_valid(profile_payload) THEN profile_payload ELSE '{}' END,'$.libraryEntrySource'),'') NOT IN (SELECT value FROM json_each(?))
        AND NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND current_stage='hired' AND deleted_at='')`)
        .bind(referenceAt, group, application.candidate_id, JSON.stringify(RETAINED_LIBRARY_SOURCES), group, application.candidate_id));
      statements.push(database.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
        VALUES(?,?,?,'archive_application','application',?,'{}',?,'{}',?)`)
        .bind(group, helpers.id("AUD"), scope.actorUsername, application.id, helpers.json({ archiveId, archiveType }), referenceAt));
      await runTenantTransaction(database, scope, statements, { requiredChanges: [0, statements.length - 1], checks: [
        recruitmentAuthorizationCheck(database, scope, authorization), tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM recruitment_applications
          WHERE account_group_id=? AND id=? AND candidate_id=? AND requisition_id=? AND current_stage=? AND version=? AND deleted_at='')`,
          group, application.id, application.candidate_id, application.requisition_id, stage, application.version),
      ] });
    }
  }
  return { markCandidateHired, synchronizeHiredApplication, synchronizeHiredCandidateStates, runRetention };
}
