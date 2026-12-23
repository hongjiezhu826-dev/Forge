import { hasManagedRecruitmentDepartment, type RecruitmentScope } from "./policy";

// Compare each stored label/ID pair with the same rule used by detail reads.
// On a manager's workspace, apply its matches before each table's ORDER BY/LIMIT.
export async function departmentWorkspaceRead(db: D1Database, group: string, scope: RecruitmentScope) {
  const scoped = !scope.elevated;
  let parameters: string | undefined;
  if (scoped) {
    const {results} = scope.managerDepartments.length ? await db.prepare(`SELECT business_unit,department FROM recruitment_positions WHERE account_group_id=?1 AND deleted_at=''
      UNION SELECT business_unit,department FROM recruitment_requisitions WHERE account_group_id=?1 AND deleted_at=''`)
      .bind(group).all<{business_unit:string; department:string}>() : {results:[]};
    const units = results.filter(row => hasManagedRecruitmentDepartment(scope,row.business_unit,row.department))
      .map(row => [row.business_unit,row.department]);
    const refs = [...(scope.interviewerAliases ?? [])];
    if (!scope.actor.username.toLowerCase().startsWith("feishu:")) refs.push(scope.actor.username.toLowerCase());
    parameters = JSON.stringify({units,refs,username:scope.actor.username,assigned:[...scope.assignedRequisitionIds,...scope.participantRequisitionIds],namedApps:[...scope.interviewApplicationIds],
      namedReqs:[...scope.interviewRequisitionIds]});
  }
  function read(base: string, condition: string, order: string, bindings: unknown[] = []) {
    const sql = scoped ? departmentCte + base + " AND (" + condition + ") " + order : base + " " + order;
    return db.prepare(sql).bind(group,...(parameters ? [parameters] : []),...bindings).all<Record<string,unknown>>();
  }
  return {read, scoped};
}

const departmentCte = `WITH
  units(center,department) AS (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?2,'$.units')),
  own_reqs(id) AS MATERIALIZED (SELECT r.id FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND r.deleted_at='' AND
    (r.id IN (SELECT value FROM json_each(?2,'$.assigned')) OR EXISTS(SELECT 1 FROM units u WHERE u.center=r.business_unit AND u.department=r.department))),
  visible_reqs(id) AS (SELECT id FROM own_reqs UNION SELECT value FROM json_each(?2,'$.namedReqs')),
  visible_apps(id,candidate,req,recruiter) AS MATERIALIZED (
    SELECT a.id,a.candidate_id,a.requisition_id,a.recruiter_username FROM recruitment_applications a
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    WHERE a.account_group_id=?1 AND a.deleted_at='' AND (a.requisition_id IN (SELECT id FROM own_reqs)
      OR a.id IN (SELECT value FROM json_each(?2,'$.namedApps')))),
  visible_rounds(id) AS MATERIALIZED (SELECT i.id FROM recruitment_interviews i JOIN visible_apps a ON a.id=i.application_id
    WHERE i.account_group_id=?1 AND (a.req IN (SELECT id FROM own_reqs) OR (i.status<>'cancelled' AND EXISTS (
      SELECT 1 FROM json_each(i.interviewer_usernames) n JOIN json_each(?2,'$.refs') actor ON actor.value=lower(n.value))))),
  visible_subjects(kind,id) AS (SELECT 'requisition',id FROM own_reqs UNION ALL
    SELECT 'job',o.id FROM recruitment_openings o WHERE o.account_group_id=?1 AND o.requisition_id IN (SELECT id FROM own_reqs) UNION ALL
    SELECT 'candidate',candidate FROM visible_apps UNION ALL SELECT 'application',id FROM visible_apps UNION ALL SELECT 'interview',id FROM visible_rounds),
  application_people(name) AS MATERIALIZED (
    SELECT json_extract(?2,'$.username') UNION ALL SELECT recruiter FROM visible_apps UNION ALL
    SELECT c.owner_username FROM recruitment_candidates c WHERE c.account_group_id=?1 AND c.id IN (SELECT candidate FROM visible_apps) UNION ALL
    SELECT r.created_by FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND r.id IN (SELECT id FROM visible_reqs)),
  assigned_people(name) AS MATERIALIZED (
    SELECT r.hrbp_username FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND r.id IN (SELECT id FROM visible_reqs) UNION ALL
    SELECT a.username FROM recruitment_assignments a WHERE a.account_group_id=?1 AND a.requisition_id IN (SELECT id FROM own_reqs) UNION ALL
    SELECT p.username FROM recruitment_participants p WHERE p.account_group_id=?1 AND p.status='active' AND p.requisition_id IN (SELECT id FROM own_reqs) UNION ALL
    SELECT n.value FROM recruitment_interviews i JOIN json_each(i.interviewer_usernames) n WHERE i.account_group_id=?1 AND i.id IN (SELECT id FROM visible_rounds)),
  visible_people(name) AS (SELECT name FROM application_people UNION ALL SELECT name FROM assigned_people)
  `;
