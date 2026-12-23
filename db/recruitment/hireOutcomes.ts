import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { hasCapability } from "../../app/auth/capabilities";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { date, localProbationDate } from "../../lib/probation/validation";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { activePeople } from "../probation/access";
import { organizationPositions } from "../talentMap/positionDirectory";

type Outcome = "regularized" | "extended" | "not_passed" | "resigned_in_probation" | "manual_closed";
type OutcomeChange = { employeeId: string; caseId?: string; outcome: Outcome; at: string; effectiveOn?: string };
const alertSource = "probation_attrition_key_role_alert";

function attritionStatements(db: D1Database, scope: TenantScope, change: OutcomeChange) {
  const group = scope.accountGroupId;
  const context = `WITH vacancy AS MATERIALIZED (
    SELECT e.account_group_id,r.id role_id,p.title,p.centerId,p.departmentId,r.owner_username,
      coalesce(nullif(?1,''),nullif(h.probation_case_id,''),nullif(e.source_application_id,''),e.id||':'||e.hire_date) source_id
    FROM employee_records e JOIN tm_roles r ON r.account_group_id=e.account_group_id AND r.org_position_id=e.org_position_id
    JOIN (${organizationPositions}) p ON p.account_group_id=r.account_group_id AND p.id=r.org_position_id
    LEFT JOIN recruitment_hire_outcomes h ON h.account_group_id=e.account_group_id AND h.application_id=e.source_application_id
    WHERE e.account_group_id=?2 AND e.id=?3 AND e.deleted_at='' AND e.org_position_id<>''
  ), recipients AS MATERIALIZED (
    SELECT p.id,p.username,(p.username=v.owner_username COLLATE NOCASE) AS roleOwner
    FROM vacancy v JOIN (${activePeople}) p ON p.account_group_id=v.account_group_id
    WHERE p.username=v.owner_username COLLATE NOCASE OR (p.role='department_manager' AND EXISTS(
      SELECT 1 FROM employee_manager_scopes s WHERE s.account_group_id=p.account_group_id AND s.user_id=p.id
      AND s.center_id=v.centerId AND s.department_id=v.departmentId AND s.status='active'))
  ), primary_recipient AS (
    SELECT coalesce((SELECT username FROM recipients ORDER BY roleOwner DESC,id LIMIT 1),?4) username
  )`;
  const bindings = [change.caseId ?? "", group, change.employeeId, scope.actorUsername, change.at];
  return [
    db.prepare(context + ` INSERT INTO forge_action_items(account_group_id,id,source_type,source_id,created_by,assigned_to,
      item_type,title,detail,priority,metadata,created_at,updated_at)
      SELECT v.account_group_id,'${alertSource}:'||v.account_group_id||':'||v.source_id,'${alertSource}',v.source_id,?4,a.username,
        'task','核对关键岗位缺口','关键岗位「'||v.title||'」发生试用期流失，请核对人员安排及补位需求。','high',
        json_object('roleId',v.role_id,'sourcePath','/talent-map'),?5,?5
      FROM vacancy v CROSS JOIN primary_recipient a WHERE 1 ON CONFLICT(account_group_id,id) DO NOTHING`).bind(...bindings),
    db.prepare(context + ` INSERT INTO forge_messages(account_group_id,id,sender_username,recipient_username,content,message_type,created_at)
      SELECT v.account_group_id,'${alertSource}:'||v.account_group_id||':'||v.source_id||':'||r.id,?4,r.username,
        '关键岗位「'||v.title||'」发生试用期流失。请与人才地图负责人核对补位需求。','text',?5
      FROM vacancy v CROSS JOIN recipients r CROSS JOIN primary_recipient a
      WHERE r.username<>a.username COLLATE NOCASE AND r.username<>?4 COLLATE NOCASE ON CONFLICT(id) DO NOTHING`).bind(...bindings),
  ];
}

export function probationHireOutcomeStatements(db: D1Database, scope: TenantScope, change: OutcomeChange) {
  const group = scope.accountGroupId;
  const employeeSource = "SELECT source_application_id FROM employee_records WHERE account_group_id=? AND id=?";
  const source = change.caseId ? "probation_case_id=?" : `application_id=(${employeeSource})`;
  return [
    db.prepare(`UPDATE recruitment_hire_outcomes SET probation_outcome=?,probation_decided_at=?,
      retention_days=max(0,coalesce(CAST(julianday(?) - julianday(hired_on) AS INTEGER),0)),updated_at=?
      WHERE account_group_id=? AND employee_id=? AND probation_outcome IN ('in_progress','extended') AND ${source}`)
      .bind(change.outcome, change.at, change.effectiveOn || localProbationDate(change.at), change.at, group, change.employeeId,
        ...(change.caseId ? [change.caseId] : [group, change.employeeId])),
    ...(change.outcome === "resigned_in_probation" ? [db.prepare(`UPDATE probation_intake_queue SET status='dismissed',updated_at=?
      WHERE account_group_id=? AND employee_id=? AND status='pending' AND source_application_id=(${employeeSource})`)
      .bind(change.at, group, change.employeeId, group, change.employeeId),
      prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true})] : []),
    ...(change.outcome === "not_passed" || change.outcome === "resigned_in_probation" ? attritionStatements(db, scope, change) : []),
  ];
}

type Metrics = {
  hiredCount: number; regularizedCount: number; regularizationRate: number;
  extendedCount: number; attritionCount: number; avgRetentionDays: number;
};
const metrics = `count(*) hiredCount,count(*) FILTER(WHERE probation_outcome='regularized') regularizedCount,
  coalesce(1.0*count(*) FILTER(WHERE probation_outcome='regularized')/nullif(count(*),0),0) regularizationRate,
  count(*) FILTER(WHERE probation_outcome='extended') extendedCount,
  count(*) FILTER(WHERE probation_outcome IN ('not_passed','resigned_in_probation')) attritionCount,
  coalesce(avg(retention_days) FILTER(WHERE probation_decided_at<>''),0) avgRetentionDays`;

export async function hireOutcomeAnalytics(db: D1Database, scope: TenantScope, params: URLSearchParams) {
  await revalidateTenantScope(db, scope);
  if (!hasCapability(scope.effectiveRole, "recruitment.workbench.operate")) throw expectedHttpError("access_denied");
  const from = date(params.get("from") ?? "");
  const to = date(params.get("to") ?? "");
  if (from && to && from > to) throw expectedHttpError("invalid_request");
  const filters = ["h.account_group_id=?"];
  const args = [scope.accountGroupId];
  if (from) { filters.push("h.hired_on>=?"); args.push(from); }
  if (to) { filters.push("h.hired_on<=?"); args.push(to); }
  const keys = {
    department: "(r.department_id=? OR r.department=? COLLATE NOCASE OR ((r.id IS NULL OR r.department='') AND (e.department_id=? OR e.department_name=? COLLATE NOCASE)))",
    positionId: "h.position_id=?",
    orgPositionId: "h.org_position_id=?",
    channelSource: "h.channel_source=? COLLATE NOCASE",
    interviewer: "EXISTS(SELECT 1 FROM json_each(h.interviewer_usernames_json) j WHERE j.value=? COLLATE NOCASE)",
  };
  for (const [key, predicate] of Object.entries(keys)) {
    const value = params.get(key)?.trim();
    if (!value) continue;
    if (value.length > 160) throw expectedHttpError("invalid_request");
    filters.push(predicate);
    args.push(value);
    if (key === "department") args.push(value, value, value);
  }
  const filtered = `WITH hires AS MATERIALIZED (SELECT h.*,
    coalesce(nullif(p.title,''),nullif(r.title,''),e.position,'') position_title
    FROM recruitment_hire_outcomes h
    LEFT JOIN recruitment_requisitions r ON r.account_group_id=h.account_group_id AND r.id=h.requisition_id
    LEFT JOIN recruitment_positions p ON p.account_group_id=h.account_group_id AND p.id=h.position_id
    LEFT JOIN employee_records e ON e.account_group_id=h.account_group_id AND e.id=h.employee_id
    WHERE ${filters.join(" AND ")}) `;
  const [summary, channels, positions, interviewers] = await db.batch([
    db.prepare(filtered + `SELECT ${metrics} FROM hires`).bind(...args),
    db.prepare(filtered + `SELECT channel_source channelSource,${metrics} FROM hires GROUP BY channel_source ORDER BY hiredCount DESC,channelSource`).bind(...args),
    db.prepare(filtered + `SELECT position_id positionId,org_position_id orgPositionId,position_title title,${metrics} FROM hires
      GROUP BY position_id,org_position_id,position_title ORDER BY hiredCount DESC,positionId,orgPositionId,title`).bind(...args),
    db.prepare(filtered + `SELECT j.value interviewer,${metrics} FROM hires,json_each(hires.interviewer_usernames_json) j
      GROUP BY j.value ORDER BY hiredCount DESC,interviewer`).bind(...args),
  ]);
  return {
    summary: summary.results[0] as Metrics,
    byChannel: channels.results as (Metrics & { channelSource: string })[],
    byPosition: positions.results as (Metrics & { positionId: string; orgPositionId: string; title: string })[],
    byInterviewer: interviewers.results as (Metrics & { interviewer: string })[],
  };
}
