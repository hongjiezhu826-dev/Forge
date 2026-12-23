import { expectedHttpError } from "../../lib/server/httpErrors";
import type { ProbationIntake } from "../../lib/probation/types";
import type { TenantScope } from "../accountGroupTypes";
import { employeeDirectoryRows } from "../employee/archiveRoster";
import { tenantRequireChanges } from "../tenantTransactions";
import { liveOrganization } from "./access";
import { requireHr } from "./people";

export const pendingProbationIntake = `FROM probation_intake_queue q JOIN ${employeeDirectoryRows("archive")} e
  ON e.account_group_id=q.account_group_id AND e.id=q.employee_id AND e.source_application_id=q.source_application_id
  WHERE q.account_group_id=? AND q.status='pending' AND e.status='active' AND e.deleted_at='' AND e.employment_status='probation'
  AND NOT EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=q.account_group_id AND c.employee_id=q.employee_id
    AND c.deleted_at IS NULL AND c.stage<>'archived')`;

const recruitmentEvidence = `r.account_group_id=q.account_group_id AND r.target_module='probation'
  AND r.target_entity_id=q.employee_id AND r.source_module='recruitment' AND r.source_entity_type='interview_feedback'
  AND EXISTS(SELECT 1 FROM recruitment_interview_feedback f JOIN recruitment_interviews i
    ON i.account_group_id=f.account_group_id AND i.id=f.interview_id WHERE f.account_group_id=r.account_group_id
    AND f.id=r.source_entity_id AND i.application_id=q.source_application_id)`;

export async function listProbationIntake(db: D1Database, scope: TenantScope) {
  requireHr(scope);
  const { results } = await db.prepare(`SELECT q.id,q.employee_id employeeId,e.name employeeName,e.department_name department,e.position,
    q.org_position_id orgPositionId,q.suggested_starts_on suggestedStartsOn,q.suggested_ends_on suggestedEndsOn,
    q.suggested_probation_months suggestedProbationMonths,q.suggested_manager_user_id suggestedManagerUserId,
    q.suggested_manager_name suggestedManagerName,(${liveOrganization}) organizationReady,
    EXISTS(SELECT 1 FROM role_standards s JOIN forge_organization_options p
      ON p.account_group_id=s.account_group_id AND p.id=s.org_position_id
      WHERE s.account_group_id=q.account_group_id AND s.org_position_id=q.org_position_id AND s.status='published'
      AND p.kind='position' AND p.status='active' AND p.center_id=e.center_id AND p.department_id=e.department_id) standardReady,
    (SELECT count(*) FROM hr_evidence_links r WHERE ${recruitmentEvidence}) evidenceCount
    ${pendingProbationIntake} ORDER BY q.suggested_starts_on,q.id`)
    .bind(scope.accountGroupId).all<Omit<ProbationIntake, "standardReady" | "organizationReady"> & {
      standardReady: number; organizationReady: number;
    }>();
  return { items: results.map(row => ({ ...row, standardReady: Boolean(row.standardReady), organizationReady: Boolean(row.organizationReady) })) };
}

type Intake = {
  id: string; employeeId: string; applicationId: string; startsOn: string; endsOn: string; managerUserId: string;
};

export async function resolveProbationIntake(db: D1Database, scope: TenantScope, employeeId: string, queueId?: string) {
  const columns = `SELECT q.id,q.employee_id employeeId,q.source_application_id applicationId,
    q.suggested_starts_on startsOn,q.suggested_ends_on endsOn,q.suggested_manager_user_id managerUserId `;
  if (queueId !== undefined) {
    if (!queueId || queueId.length > 128) throw expectedHttpError("invalid_request");
    const intake = await db.prepare(columns + pendingProbationIntake + " AND q.id=?").bind(scope.accountGroupId, queueId).first<Intake>();
    if (!intake) throw expectedHttpError("resource_not_found");
    if (employeeId && employeeId !== intake.employeeId) throw expectedHttpError("invalid_request");
    return intake;
  }
  return db.prepare(columns + pendingProbationIntake + " AND q.employee_id=?").bind(scope.accountGroupId, employeeId).first<Intake>();
}

export function convertProbationIntake(db: D1Database, scope: TenantScope, intake: Intake, caseId: string, now: string) {
  const group = scope.accountGroupId;
  return [
    db.prepare(`UPDATE probation_intake_queue SET status='converted',probation_case_id=?,updated_at=?
      WHERE account_group_id=? AND id=? AND employee_id=? AND source_application_id=? AND status='pending'`)
      .bind(caseId, now, group, intake.id, intake.employeeId, intake.applicationId),
    tenantRequireChanges(db),
    db.prepare(`UPDATE hr_evidence_links AS r SET target_entity_id=? WHERE EXISTS(
      SELECT 1 FROM probation_intake_queue q WHERE q.account_group_id=? AND q.id=? AND ${recruitmentEvidence})`)
      .bind(caseId, group, intake.id),
    db.prepare(`UPDATE person_lifecycle_links SET probation_case_id=?,updated_at=?
      WHERE account_group_id=? AND application_id=? AND employee_id=?`).bind(caseId, now, group, intake.applicationId, intake.employeeId),
    tenantRequireChanges(db),
    db.prepare(`UPDATE recruitment_hire_outcomes SET probation_case_id=?,updated_at=?
      WHERE account_group_id=? AND application_id=? AND employee_id=?`).bind(caseId, now, group, intake.applicationId, intake.employeeId),
    tenantRequireChanges(db),
  ];
}
