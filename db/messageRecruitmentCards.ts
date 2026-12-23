import type { TenantScope } from "./accountGroupTypes";
import type { TenantContact } from "./tenantDirectory";
import { expectedHttpError } from "../lib/server/httpErrors";
import { tenantTransactionCheck } from "./tenantTransactions";
import { hasRecruitmentWorkbenchAccess } from "./recruitment/policy";

/** Read-only subject facts, not an impersonated authentication session. Both participants must be authorized. */
export async function prepareRecruitmentMessageCard(database: D1Database, scope: TenantScope, recipient: TenantContact,
  referenceKind: string, referenceId: string) {
  if (referenceKind !== "candidate" && referenceKind !== "job") throw expectedHttpError("invalid_request");
  if (!referenceId) throw expectedHttpError("invalid_request");
  const source = referenceKind === "candidate"
    ? `SELECT c.account_group_id,c.id AS candidate_id,c.owner_username AS candidate_owner,c.name AS title,c.current_title AS subtitle,
        a.id AS application_id,r.id AS requisition_id,r.business_unit,r.department
      FROM recruitment_candidates c
      LEFT JOIN recruitment_applications a ON a.account_group_id=c.account_group_id AND a.candidate_id=c.id AND a.deleted_at=''
      LEFT JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      WHERE c.account_group_id=? AND c.id=? AND c.deleted_at=''`
    : `SELECT opening.account_group_id,'' AS candidate_id,'' AS candidate_owner,opening.title,r.department AS subtitle,
        '' AS application_id,r.id AS requisition_id,r.business_unit,r.department
      FROM recruitment_openings opening JOIN recruitment_requisitions r ON r.account_group_id=opening.account_group_id
        AND r.id=opening.requisition_id AND r.deleted_at=''
      WHERE opening.account_group_id=? AND opening.id=?`;
  const participants = JSON.stringify([
    { username: scope.actorUsername, role: scope.effectiveRole, professional:hasRecruitmentWorkbenchAccess(scope.effectiveRole) },
    { username: recipient.username, role: recipient.role, professional:hasRecruitmentWorkbenchAccess(recipient.role) },
  ]);
  const query = `WITH source AS (${source}), subjects AS (
      SELECT json_extract(value,'$.username') AS username,json_extract(value,'$.role') AS role,
        json_extract(value,'$.professional') professional FROM json_each(?)
    ) SELECT source.title,source.subtitle FROM source WHERE NOT EXISTS(
      SELECT 1 FROM subjects actor WHERE NOT EXISTS(
        SELECT 1 FROM source facts WHERE actor.role<>'visitor' AND (
          (facts.candidate_id<>'' AND (actor.professional OR (actor.role<>'department_manager' AND lower(facts.candidate_owner)=lower(actor.username))))
          OR (COALESCE(facts.requisition_id,'')<>'' AND (
            actor.professional
            OR (actor.role='department_manager' AND EXISTS(
              SELECT 1 FROM employee_manager_scopes managed
              JOIN forge_users user ON user.id=managed.user_id AND user.status='active'
              JOIN forge_organization_options center ON center.account_group_id=managed.account_group_id AND center.id=managed.center_id AND center.kind='center' AND center.status='active'
              JOIN forge_organization_options department ON department.account_group_id=managed.account_group_id AND department.id=managed.department_id AND department.center_id=center.id AND department.kind='department' AND department.status='active'
              WHERE managed.account_group_id=facts.account_group_id AND managed.status='active' AND lower(user.username)=lower(actor.username)
                AND ((center.label=facts.business_unit AND department.label=facts.department) OR (center.id=facts.business_unit AND department.id=facts.department))))
            OR (actor.role<>'department_manager' AND (
              EXISTS(SELECT 1 FROM recruitment_assignments assignment
                WHERE assignment.account_group_id=facts.account_group_id AND assignment.requisition_id=facts.requisition_id AND lower(assignment.username)=lower(actor.username))
              OR EXISTS(SELECT 1 FROM recruitment_participants participant WHERE participant.account_group_id=facts.account_group_id
                AND participant.requisition_id=facts.requisition_id AND lower(participant.username)=lower(actor.username)
                AND participant.status='active' AND participant.participant_role<>'interviewer')
            ))
            OR EXISTS(SELECT 1 FROM recruitment_interviews interview
              JOIN recruitment_applications application ON application.account_group_id=interview.account_group_id AND application.id=interview.application_id AND application.deleted_at=''
              JOIN recruitment_candidates candidate ON candidate.account_group_id=application.account_group_id AND candidate.id=application.candidate_id AND candidate.deleted_at=''
              JOIN json_each(CASE WHEN json_valid(interview.interviewer_usernames) THEN interview.interviewer_usernames ELSE '[]' END) named
              WHERE interview.account_group_id=facts.account_group_id AND interview.status<>'cancelled' AND application.requisition_id=facts.requisition_id
                AND (facts.candidate_id='' OR application.id=facts.application_id) AND lower(CAST(named.value AS TEXT))=lower(actor.username))
          ))
        )
      )
    ) LIMIT 1`;
  const bindings = [scope.accountGroupId, referenceId, participants];
  const row = await database.prepare(query).bind(...bindings).first<{ title: string; subtitle: string }>();
  if (!row) {
    const exists = await database.prepare(`SELECT 1 AS present FROM (${source}) LIMIT 1`).bind(scope.accountGroupId, referenceId).first();
    throw expectedHttpError(exists ? "access_denied" : "resource_not_found");
  }
  return {
    metadata: { kind: "recruitment_card", referenceKind, title: row.title, subtitle: row.subtitle || "" },
    checks: [tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM (${query}) current WHERE current.title=? AND current.subtitle=?)`,
      ...bindings, row.title, row.subtitle)],
  };
}
