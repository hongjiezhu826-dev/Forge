import { requireTenantScope } from "../../app/auth/accountGroupContext";
import type { RecruitmentActor } from "../../db/recruitment/types";
import { canAccessApplication, canAccessRequisition, canExecuteApplication, canExecuteRequisition,
  canManageRequisition, isActorInterviewer, recruitmentWorkbenchAccessGuard, resolveRecruitmentScope, type RecruitmentScope, type RecruitmentTarget } from "../../db/recruitment/policy";
import type { AiRunRow } from "./runAdapters";
import type { TenantScope } from "../../db/accountGroupTypes";
import { tenantTransactionCheck } from "../../db/tenantTransactions";

type Fact = {
  run_id: string; candidate_id: string; candidate_owner: string; application_id: string;
  interviewers: string;
  requisition_id: string; business_unit: string; department: string; created_by: string; hrbp_username: string; requisition_status: string;
};

const SOURCE_FACTS_SQL = `WITH analysis_targets AS (
      SELECT ? AS account_group_id,json_extract(value,'$.id') AS id,
        json_extract(value,'$.type') AS subject_type,json_extract(value,'$.subject') AS subject_id FROM json_each(?)
    ) SELECT run.id AS run_id,COALESCE(candidate.id,'') AS candidate_id,COALESCE(candidate.owner_username,'') AS candidate_owner,
      COALESCE(application.id,interview_application.id,candidate_application.id,'') AS application_id,
      COALESCE(interview.interviewer_usernames,'[]') AS interviewers,
      COALESCE(requisition.id,'') AS requisition_id,COALESCE(requisition.business_unit,'') AS business_unit,
      COALESCE(requisition.department,'') AS department,COALESCE(requisition.created_by,'') AS created_by,
      COALESCE(requisition.hrbp_username,'') AS hrbp_username,COALESCE(requisition.status,'') AS requisition_status
    FROM analysis_targets run
    LEFT JOIN recruitment_candidates candidate ON candidate.account_group_id=run.account_group_id
      AND run.subject_type='candidate' AND candidate.id=run.subject_id AND candidate.deleted_at=''
    LEFT JOIN recruitment_applications application ON application.account_group_id=run.account_group_id
      AND run.subject_type='application' AND application.id=run.subject_id AND application.deleted_at=''
      AND EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=application.account_group_id AND c.id=application.candidate_id AND c.deleted_at='')
    LEFT JOIN recruitment_interviews interview ON interview.account_group_id=run.account_group_id
      AND run.subject_type='interview' AND interview.id=run.subject_id AND interview.status<>'cancelled'
    LEFT JOIN recruitment_applications interview_application ON interview_application.account_group_id=run.account_group_id
      AND interview_application.id=interview.application_id AND interview_application.deleted_at=''
      AND EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=interview_application.account_group_id AND c.id=interview_application.candidate_id AND c.deleted_at='')
    LEFT JOIN recruitment_applications candidate_application ON candidate_application.account_group_id=run.account_group_id
      AND run.subject_type='candidate' AND candidate_application.candidate_id=candidate.id AND candidate_application.deleted_at=''
    LEFT JOIN recruitment_requisitions requisition ON requisition.account_group_id=run.account_group_id
      AND requisition.id=CASE WHEN run.subject_type='requisition' THEN run.subject_id
        WHEN run.subject_type='application' THEN application.requisition_id
        WHEN run.subject_type='interview' THEN interview_application.requisition_id
        WHEN run.subject_type='candidate' THEN candidate_application.requisition_id ELSE '' END AND requisition.deleted_at=''`;

/** Source associations are checked on both sides; a run ID is never a permission grant. */
async function facts(database: D1Database, actor: RecruitmentActor, rows: AiRunRow[]) {
  const tenant = requireTenantScope(actor);
  const targets = rows.filter((row) => row.account_group_id === tenant.accountGroupId)
    .map((row) => ({ id: row.id, type: row.subject_type, subject: row.subject_id }));
  const result = await database.prepare(SOURCE_FACTS_SQL)
    .bind(tenant.accountGroupId, JSON.stringify(targets)).all<Fact>();
  const map = new Map<string, Fact[]>();
  for (const fact of result.results ?? []) map.set(fact.run_id, [...(map.get(fact.run_id) ?? []), fact]);
  return map;
}

function allowed(scope: RecruitmentScope, row: AiRunRow, source: Fact[], write: boolean) {
  if (write && scope.readOnly) return false;
  return source.some((fact) => {
    if (row.requisition_id && row.requisition_id !== fact.requisition_id) return false;
    if (row.application_id && row.application_id !== fact.application_id) return false;
    if (row.subject_type === "candidate" && fact.candidate_id
      && (scope.elevated || scope.actor.role !== 'department_manager' && fact.candidate_owner.toLowerCase() === scope.actor.username.toLowerCase())) return true;
    if (!fact.requisition_id) return false;
    const target: RecruitmentTarget = { id: fact.requisition_id, businessUnit: fact.business_unit, department: fact.department,
      createdBy: fact.created_by, hrbpUsername: fact.hrbp_username, status: fact.requisition_status };
    if (!write && row.subject_type === 'interview' && !canAccessRequisition(scope, target)) {
      try {
        const names: unknown = JSON.parse(fact.interviewers);
        return Array.isArray(names) && names.some(name => isActorInterviewer(scope,name));
      } catch { return false; }
    }
    if (row.subject_type === "requisition") return write
      ? canExecuteRequisition(scope, target) || canManageRequisition(scope, target) : canAccessRequisition(scope, target);
    if (!fact.application_id) return false;
    const application = { id: fact.application_id, requisition: target };
    return write ? canExecuteApplication(scope, application) || canManageRequisition(scope, target) : canAccessApplication(scope, application);
  });
}

export async function filterRecruitmentAiRows(database: D1Database, actor: RecruitmentActor, rows: AiRunRow[], write = false) {
  const scope = await resolveRecruitmentScope(database, actor);
  const source = await facts(database, actor, rows);
  return rows.filter((row) => row.account_group_id === requireTenantScope(actor).accountGroupId
    && allowed(scope, row, source.get(String(row.id)) ?? [], write));
}

export async function canAccessRecruitmentAiRun(database: D1Database, actor: RecruitmentActor, row: AiRunRow, write = false) {
  return (await filterRecruitmentAiRows(database, actor, [row], write)).length === 1;
}

/** Rechecks the live recruitment grant and every source join inside the mutation transaction. */
export function recruitmentAiWriteCheck(database: D1Database, scope: TenantScope, row: AiRunRow) {
  const guard = recruitmentAiWriteGuard(scope, row);
  return tenantTransactionCheck(database, guard.sql, ...guard.bindings);
}

/** A document must belong to this exact recruiting source, not merely be readable. */
export function recruitmentDocumentSourceGuard(scope: TenantScope, row: AiRunRow, documentId: string) {
  const target = JSON.stringify([{ id: row.id, type: row.subject_type, subject: row.subject_id }]);
  return { sql: `EXISTS(WITH source AS (${SOURCE_FACTS_SQL}) SELECT 1 FROM source f
    JOIN recruitment_documents d ON d.account_group_id=? AND d.id=? AND d.deleted_at=''
    WHERE (d.entity_type='candidate' AND (d.entity_id=f.candidate_id OR EXISTS(SELECT 1 FROM recruitment_applications a
      WHERE a.account_group_id=d.account_group_id AND a.id=f.application_id AND a.candidate_id=d.entity_id AND a.deleted_at='')))
      OR (d.entity_type='requisition' AND d.entity_id=f.requisition_id)
      OR (d.entity_type='application' AND d.entity_id=f.application_id)
      OR (d.entity_type='interview' AND ?='interview' AND d.entity_id=?)
      OR (d.entity_type='job' AND EXISTS(SELECT 1 FROM recruitment_openings o WHERE o.account_group_id=d.account_group_id
        AND o.id=d.entity_id AND o.requisition_id=f.requisition_id)))`,
    bindings: [scope.accountGroupId, target, scope.accountGroupId, documentId, row.subject_type, row.subject_id] };
}

function recruitmentPrimaryWriteGuard(scope: TenantScope, row: AiRunRow) {
  const target = JSON.stringify([{ id: row.id, type: row.subject_type, subject: row.subject_id }]);
  const full = recruitmentWorkbenchAccessGuard(scope);
  return { sql: `EXISTS (
    WITH source AS (${SOURCE_FACTS_SQL}),
      actor AS (SELECT ? AS can_execute,? AS subject_type,? AS requisition_id,? AS application_id,? AS username,? AS group_id)
    SELECT 1 FROM source f CROSS JOIN actor x
    WHERE x.can_execute=1
      AND (x.requisition_id='' OR x.requisition_id=f.requisition_id)
      AND (x.application_id='' OR x.application_id=f.application_id)
      AND ((${full.sql})
        OR (x.subject_type='candidate' AND lower(f.candidate_owner)=lower(x.username) AND EXISTS(
          SELECT 1 FROM recruitment_assignments a WHERE a.account_group_id=x.group_id AND lower(a.username)=lower(x.username)))
        OR (f.requisition_id<>'' AND EXISTS(SELECT 1 FROM recruitment_assignments a
          WHERE a.account_group_id=x.group_id AND a.requisition_id=f.requisition_id AND lower(a.username)=lower(x.username)
            AND (a.assignment_role IN ('recruiter','recruitment_lead') OR (a.assignment_role='hrbp' AND x.subject_type='requisition'
              AND (lower(f.created_by)=lower(x.username) OR lower(f.hrbp_username)=lower(x.username)))))))
      AND (
        (x.subject_type='candidate' AND f.candidate_id<>'')
        OR (f.requisition_id<>'' AND (x.subject_type='requisition' OR f.application_id<>'')
        )
      )
  )`, bindings: [scope.accountGroupId, target, !['visitor', 'department_manager'].includes(scope.effectiveRole) ? 1 : 0,
    String(row.subject_type || ""), String(row.requisition_id || ""), String(row.application_id || ""), scope.actorUsername, scope.accountGroupId,
    ...full.bindings] };
}

/** Enqueue, claim, retry and finish bind the stored input's subtargets as well as its root. */
export function recruitmentAiWriteGuard(scope: TenantScope, row: AiRunRow) {
  if (row.account_group_id !== scope.accountGroupId) return { sql: '0', bindings: [] };
  const primary = recruitmentPrimaryWriteGuard(scope, row);
  let snapshot: Record<string, unknown> = {};
  try {
    const parsed = typeof row.input_snapshot === "string" ? JSON.parse(row.input_snapshot) : row.input_snapshot;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) snapshot = parsed;
  } catch { return { sql: "0", bindings: [] }; }
  const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const envelope = snapshot.data ? record(snapshot.data) : snapshot;
  const payload = record(envelope.payload);
  const context = record(payload.context);
  if ((payload.subjectId && payload.subjectId !== row.subject_id)
    || (payload.subjectType && payload.subjectType !== row.subject_type)
    || (payload.analysisType && row.analysis_type && payload.analysisType !== row.analysis_type)) return { sql: "0", bindings: [] };
  const guards: Array<{ sql: string; bindings: unknown[] }> = [primary];
  const target = JSON.stringify([{ id: row.id, type: row.subject_type, subject: row.subject_id }]);
  for (const [key, column] of [["candidate", "candidate_id"], ["application", "application_id"], ["requisition", "requisition_id"]]) {
    const id = record(context[key]).id;
    if (!id) continue;
    const match = key === "candidate" ? `(f.candidate_id=? OR EXISTS(SELECT 1 FROM recruitment_applications a
      WHERE a.account_group_id=? AND a.id=f.application_id AND a.candidate_id=? AND a.deleted_at=''))` : `f.${column}=?`;
    guards.push({ sql: `EXISTS(WITH source AS (${SOURCE_FACTS_SQL}) SELECT 1 FROM source f WHERE ${match})`,
      bindings: [scope.accountGroupId, target, String(id), ...(key === "candidate" ? [scope.accountGroupId, String(id)] : [])] });
  }
  const documents = new Set([payload.documentId, record(context.document).id].filter(Boolean).map(String));
  for (const documentId of documents) guards.push(recruitmentDocumentSourceGuard(scope, row, documentId));
  return { sql: guards.map((guard) => `(${guard.sql})`).join(" AND "), bindings: guards.flatMap((guard) => guard.bindings) };
}
