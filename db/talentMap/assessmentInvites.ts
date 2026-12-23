import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { ASSESSMENT_PATH, ASSESSMENT_SOURCE } from "../../lib/operations/workItemPolicy";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { canonicalEmployeeRows } from "../employee/canonicalDirectory";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { assessmentApps, assessmentPeople, sameAssessmentIdentity, sameDirectoryRecipient } from "./assessmentDirectory";
import { date, invalid, type Input } from "./internalInputs";

export type AssessmentRecipient = {
  id: string;
  name: string;
  employeeNo: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  department: string;
  position: string;
  channel: "task" | "directory" | null;
  status: "pending" | "completed" | null;
  dueAt: string | null;
  delivery: "ready" | "unbound" | "muted" | "pending" | "sending" | "sent" | "skipped" | "failed" | "unknown";
};

async function authorize(db: D1Database, scope: TenantScope) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
}

export async function assessmentRecipients(db: D1Database, scope: TenantScope) {
  await authorize(db, scope);
  const rows = await db.prepare(`WITH people AS MATERIALIZED (${assessmentPeople}),
  invitations AS (
    SELECT p.id employee_id,a.id,a.status,a.due_at,a.created_at,'task' kind,
      (SELECT q.status FROM feishu_notification_outbox q WHERE q.account_group_id=a.account_group_id AND q.user_id=a.source_id
        AND q.source_type='task' AND q.source_id=a.id ORDER BY q.created_at DESC,q.id DESC LIMIT 1) delivery
    FROM people p JOIN forge_action_items a ON a.account_group_id=p.account_group_id AND a.source_id=p.subject
      AND a.source_type=? AND a.deleted_at='' AND lower(a.assigned_to)=lower(p.username)
      AND coalesce(json_extract(a.metadata,'$.employeeId'),p.id)=p.id
    WHERE p.channel IS NOT NULL
    UNION ALL
    SELECT p.id,i.id,i.status,i.due_at,i.created_at,'directory',iif(i.delivery='sending','unknown',i.delivery)
    FROM people p JOIN assessment_directory_invitations i ON ${sameDirectoryRecipient} WHERE p.channel IS NOT NULL
  ), latest AS (
    SELECT *,row_number() OVER (PARTITION BY employee_id ORDER BY created_at DESC,id DESC) n FROM invitations
  )
  SELECT e.id,e.name,coalesce(e.roster_employee_no,e.employee_no) employeeNo,e.position,
    e.center_id centerId,coalesce(c.label,e.center_name) centerName,e.department_id departmentId,
    coalesce(d.label,e.department_name) department,
    CASE WHEN a.status='pending' THEN a.kind ELSE p.channel END channel,
    nullif(a.status,'cancelled') status,CASE WHEN a.status<>'cancelled' THEN a.due_at END dueAt,
    CASE WHEN a.delivery IN ('sent','failed') THEN a.delivery
      WHEN p.channel IS NULL OR (p.route='task' AND p.notify_via IS NULL) THEN 'unbound'
      WHEN p.muted THEN 'muted'
      WHEN a.id IS NULL THEN 'ready' ELSE coalesce(a.delivery,'unknown') END AS delivery
    FROM people p JOIN ${canonicalEmployeeRows("active_roster")} e ON e.account_group_id=p.account_group_id AND e.id=p.id
    LEFT JOIN forge_organization_options c ON c.account_group_id=e.account_group_id AND c.id=e.center_id
      AND c.kind='center' AND c.status='active'
    LEFT JOIN forge_organization_options d ON d.account_group_id=e.account_group_id AND d.id=e.department_id
      AND d.center_id=e.center_id AND d.kind='department' AND d.status='active'
    LEFT JOIN latest a ON a.employee_id=p.id AND a.n=1
    ORDER BY department,employeeNo,e.id`)
    .bind(...assessmentApps(scope.accountGroupId), ASSESSMENT_SOURCE).all<AssessmentRecipient>();
  return rows.results;
}

const selected = `SELECT p.id,p.subject,p.username,p.binding_version,p.person_id,p.identity_json,p.binding_id,p.channel,p.muted,p.notify_via
  FROM (${assessmentPeople}) p WHERE p.channel IS NOT NULL AND p.id IN (SELECT value FROM json_each(?))`;
const targets = `SELECT json_extract(value,'$.id') id,json_extract(value,'$.subject') subject,
  json_extract(value,'$.username') username,json_extract(value,'$.binding_version') binding_version,
  json_extract(value,'$.person_id') person_id,json_extract(value,'$.identity_json') identity_json,
  json_extract(value,'$.binding_id') binding_id,json_extract(value,'$.channel') channel,
  json_extract(value,'$.muted') muted,json_extract(value,'$.notify_via') notify_via,json_extract(value,'$.task') task FROM json_each(?)`;
const noPending = `NOT EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=? AND a.source_type=?
    AND a.source_id=p.subject AND a.status='pending' AND a.deleted_at='')
  AND NOT EXISTS(SELECT 1 FROM assessment_directory_invitations i
    WHERE i.account_group_id=? AND i.employee_id=p.id AND i.status='pending')`;

export async function inviteAssessments(db: D1Database, scope: TenantScope, body: Input) {
  await authorize(db, scope);
  const ids = body.employeeIds;
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id) || new Set(ids).size !== ids.length)
    invalid("请选择要邀请的员工。");
  const dueAt = date(body, "dueAt", false);
  if (dueAt && dueAt < new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai"}).format(new Date()))
    invalid("截止日期不能早于今天。");
  const group = scope.accountGroupId;
  const args = [...assessmentApps(group),JSON.stringify(ids)];
  const people = (await db.prepare(selected).bind(...args).all<{username:string|null;channel:"task"|"directory"}>()).results;
  if (people.length !== ids.length) invalid("部分员工已无法接收测评，请刷新后重新选择。");
  const now = new Date().toISOString();
  const batch = JSON.stringify(people.map(person => ({...person, task:crypto.randomUUID()})));
  // Only an explicit selection with a newly verified recipient supersedes the old
  // invitation. A first login or a binding rotation does not change the Union ID.
  const statements = [db.prepare(`UPDATE assessment_directory_invitations AS i
    SET status='cancelled',delivery=CASE WHEN delivery='pending' THEN 'skipped' ELSE delivery END,updated_at=?
    WHERE i.account_group_id=? AND i.status='pending' AND EXISTS(
      SELECT 1 FROM (${targets}) t WHERE t.id=i.employee_id AND t.person_id IS NOT NULL
        AND json_extract(t.identity_json,'$.unionId')<>json_extract(i.identity_json,'$.unionId'))`)
    .bind(now,group,batch)];
  const usernames = people.flatMap(p=>p.channel==="task" && p.username ? [p.username] : []);
  if (usernames.length) statements.push(
    db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,
      source_id,title,detail,priority,status,due_at,snoozed_until,deleted_at,metadata,created_at,updated_at)
      SELECT ?,p.task,?,p.username,'task','',?,p.subject,'完成潜能发挥度测评','请根据实际经历作答，生成报告后待办会自动完成。',
        'medium','pending',?,'','',json_object('originPath',?,'employeeId',p.id,'bindingVersion',p.binding_version),?,?
      FROM (${targets}) p WHERE p.channel='task' AND ${noPending}`)
      .bind(group,scope.actorUsername,ASSESSMENT_SOURCE,dueAt,ASSESSMENT_PATH,now,now,batch,group,ASSESSMENT_SOURCE,group),
    db.prepare(`UPDATE feishu_notification_outbox AS q SET status='skipped',
      error_code=CASE WHEN t.muted THEN 'RECIPIENT_MUTED' ELSE 'NO_LONGER_ELIGIBLE' END,updated_at=?
      FROM (${targets}) t WHERE q.account_group_id=? AND q.source_type='task' AND q.status='pending'
        AND q.source_id=t.task AND (t.muted OR t.notify_via IS NULL)`).bind(now,batch,group),
    prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:usernames}),
  );
  if (people.some(p=>p.channel==="directory")) statements.push(
    db.prepare(`INSERT INTO assessment_directory_invitations(account_group_id,id,employee_id,person_id,identity_json,
      user_id,binding_id,created_by,due_at,created_at,updated_at)
      SELECT ?,p.task,p.id,p.person_id,json_set(p.identity_json,'$.tenantUserId',c.tenant_user_id),p.subject,p.binding_id,?,?,?,?
      FROM (${targets}) p JOIN probation_org_people c ON c.account_group_id=? AND c.id=p.person_id
      WHERE p.channel='directory' AND ${noPending}`)
      .bind(group,scope.actorUsername,dueAt,now,now,batch,group,group,ASSESSMENT_SOURCE,group),
  );
  await runTenantTransaction(db,scope,statements,{checks:[tenantTransactionCheck(db,
    `(SELECT count(*) FROM (${selected}) s JOIN (${targets}) t
      ON s.id=t.id AND s.channel=t.channel AND s.muted=t.muted AND s.subject IS t.subject AND s.username IS t.username
      AND s.binding_version IS t.binding_version AND s.binding_id IS t.binding_id AND s.notify_via IS t.notify_via
      AND s.person_id IS t.person_id AND ${sameAssessmentIdentity("t.identity_json","s.identity_json")})=?`,...args,batch,people.length)]});
  return assessmentRecipients(db, scope);
}
