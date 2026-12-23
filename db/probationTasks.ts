import { prepareGroupSummaryRefresh } from "./userSummaryInvalidation";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { pendingTasks, type InboxTask } from "../lib/probation/tasks";
import type { ProbationCase } from "../lib/probation/types";
import type { TenantScope } from "./accountGroupTypes";
import { caseRecipientBinding, liveOrganization, probationEmployeeAccounts, relation } from "./probation/access";
import { tenantMutationGuard } from "./tenantScope";
import { canDocumentDelivery, regularizationDate, taskDueDate } from "./probation/taskDates";
import { goalDeliveryStatuses, type RecipientCase } from "./probation/goalDelivery";
import { repairUnstartedLineManagers } from "./probation/lineManagerRepair";

const live = `SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active'
  AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`;

export async function readProbationDeliveryStates(db: D1Database, group: string) {
  const unbound=await db.prepare(`SELECT id,employee_id AS employeeId,employee_user_id AS employeeUserId,
    manager_id AS managerId,json_extract(record_json,'$.hr.id') AS hrId FROM probation_cases WHERE account_group_id=?
    AND deleted_at IS NULL AND stage='goals' AND employee_user_id='' AND EXISTS(${live})`).bind(group,group).all<RecipientCase>();
  return goalDeliveryStatuses(db,group,unbound.results);
}

// Earlier cases may have an approval assignment or only the HR identity check.
// Repair the derived queue in place without touching the case or signed history.
export async function reconcileProbationRouting(db: D1Database, group: string) {
  await repairUnstartedLineManagers(db,group);
  const states=await readProbationDeliveryStates(db,group);
  const exceptions=JSON.stringify([...states].filter(([,state])=>state==="needs-review").map(([id])=>id));
  const retired = "(task_key='approve' OR (task_key='bind-employee' AND case_id NOT IN (SELECT value FROM json_each(?))))";
  const desired = `WITH cases AS (SELECT * FROM probation_cases WHERE account_group_id=? AND deleted_at IS NULL
      AND (stage='approval' OR (stage='goals' AND employee_user_id=''))),
    routes AS (
      SELECT id AS case_id,'record' AS task_key,json_extract(record_json,'$.hr.id') AS assignee,'办理试用期结果' AS title,ends_on AS due
      FROM cases WHERE stage='approval' AND json_type(record_json,'$.review.managerBy')='object'
      AND json_type(record_json,'$.review.recorded') IS NOT 'object'
      UNION ALL SELECT id,'goals',manager_id,'填写试用期目标',coalesce(json_extract(record_json,'$.checkOn'),'') FROM cases WHERE stage='goals'
      UNION ALL SELECT id,'bind-employee',json_extract(record_json,'$.hr.id'),'核对冲突的飞书收件身份','' FROM cases
        WHERE stage='goals' AND id IN (SELECT value FROM json_each(?))
    )`;
  const needed = await db.prepare(desired + ` SELECT 1 WHERE EXISTS(${live}) AND (
    EXISTS(SELECT 1 FROM probation_tasks WHERE account_group_id=? AND (${retired} OR (task_key='goals' AND title='制定并发出试用期目标')
      OR (task_key='bind-employee' AND title<>'核对冲突的飞书收件身份')))
    OR EXISTS(SELECT 1 FROM probation_bot_deliveries WHERE account_group_id=? AND ${retired} AND active=1)
    OR EXISTS(SELECT 1 FROM routes r WHERE r.assignee<>'' AND NOT EXISTS(SELECT 1 FROM probation_tasks t
      WHERE t.account_group_id=? AND t.case_id=r.case_id AND t.task_key=r.task_key AND t.assignee_id=r.assignee))
    OR EXISTS(SELECT 1 FROM routes r JOIN json_each('["assigned","near","due"]') k WHERE r.assignee<>'' AND (k.value='assigned' OR r.due<>'')
      AND NOT EXISTS(SELECT 1 FROM probation_bot_deliveries d WHERE d.account_group_id=? AND d.case_id=r.case_id
        AND d.task_key=r.task_key AND d.assignee_id=r.assignee AND d.kind=k.value AND d.active=1)))`)
    .bind(group,exceptions,group,group,exceptions,group,exceptions,group,group).first();
  if (!needed) return states;
  await db.batch([
    prepareGroupSummaryRefresh(db,group),
    db.prepare(`DELETE FROM probation_tasks WHERE account_group_id=? AND ${retired} AND EXISTS(${live})`).bind(group,exceptions,group),
    db.prepare(`UPDATE probation_bot_deliveries SET active=0,status=CASE WHEN status IN ('pending','sending') THEN
      CASE WHEN first_send_at>0 THEN 'uncertain' ELSE 'cancelled' END ELSE status END,lease_token='',lease_until=0
      WHERE account_group_id=? AND ${retired} AND active=1 AND EXISTS(${live})`).bind(group,exceptions,group),
    db.prepare(`UPDATE probation_tasks SET title='核对冲突的飞书收件身份' WHERE account_group_id=? AND task_key='bind-employee'
      AND title<>'核对冲突的飞书收件身份' AND EXISTS(${live})`).bind(group,group),
    db.prepare(`UPDATE probation_tasks SET title='填写试用期目标' WHERE account_group_id=? AND task_key='goals' AND title='制定并发出试用期目标'
      AND EXISTS(${live})`).bind(group,group),
    db.prepare(desired + ` INSERT INTO probation_tasks(account_group_id,case_id,task_key,assignee_id,title,due_on)
      SELECT ?,case_id,task_key,assignee,title,due FROM routes WHERE assignee<>'' AND EXISTS(${live})
      ON CONFLICT(account_group_id,case_id,task_key,assignee_id) DO NOTHING`).bind(group,exceptions,group,group),
    db.prepare(desired + ` INSERT INTO probation_bot_deliveries(account_group_id,id,case_id,task_key,assignee_id,kind,due_on,created_at,available_at)
      SELECT ?,lower(hex(randomblob(16))),r.case_id,r.task_key,r.assignee,k.value,r.due,unixepoch()*1000,unixepoch()*1000
      FROM routes r JOIN json_each('["assigned","near","due"]') k WHERE r.assignee<>'' AND (k.value='assigned' OR r.due<>'') AND EXISTS(${live})
      ON CONFLICT(account_group_id,case_id,task_key,assignee_id,kind) WHERE active=1 DO NOTHING`).bind(group,exceptions,group,group),
  ]);
  return states;
}

export function clearProbationTaskStatements(
  db: D1Database,
  groupId: string,
  caseId: string,
) {
  const remove = db
    .prepare(
      "DELETE FROM probation_tasks WHERE account_group_id=? AND case_id=?",
    )
    .bind(groupId, caseId);
  const cancel = db
    .prepare(
      `UPDATE probation_bot_deliveries AS d SET active=0,
 status=CASE WHEN status IN ('pending','sending') THEN 'cancelled' ELSE status END,lease_token='',lease_until=0
 WHERE account_group_id=? AND case_id=? AND active=1 AND NOT EXISTS(
  SELECT 1 FROM probation_tasks t WHERE t.account_group_id=d.account_group_id AND t.case_id=d.case_id
  AND t.task_key=d.task_key AND t.assignee_id=d.assignee_id AND (d.kind='assigned' OR d.due_on=t.due_on))`,
    )
    .bind(groupId, caseId);
  return [remove, cancel] as const;
}

export function indexedProbationTasks(record: ProbationCase) {
  const tasks = pendingTasks(record);
  // Retain the conditional task if the employee loses access after HR records the receipt.
  // The inbox and delivery worker evaluate eligibility against live employee data.
  if (
    record.stage === "closing" &&
    record.review?.recorded &&
    !record.review.received
  ) {
    tasks.push({
      key: "manual-close",
      assigneeId: record.hr.id,
      title: "核对员工送达情况并办理人工结案",
      dueOn: record.endsOn,
    });
  }
  return tasks;
}

export function probationTaskStatements(
  db: D1Database,
  groupId: string,
  record: ProbationCase,
): D1PreparedStatement[] {
  const [remove, cancel] = clearProbationTaskStatements(db, groupId, record.id);
  const tasks = indexedProbationTasks(record);
  const replace = db
    .prepare(
      `INSERT INTO probation_tasks(account_group_id,case_id,task_key,assignee_id,title,due_on)
 SELECT ?,?,json_extract(value,'$.key'),json_extract(value,'$.assigneeId'),json_extract(value,'$.title'),json_extract(value,'$.dueOn')
 FROM json_each(?)`,
    )
    .bind(groupId, record.id, JSON.stringify(tasks));
  // Each re-entry after a closed task creates a new delivery identity. Edits to a still-open task retain it.
  const instructions = tasks.flatMap((t) =>
    (t.dueOn ? ["assigned", "near", "due"] : ["assigned"]).map((kind) => ({
      id: crypto.randomUUID(),
      task: t.key,
      assignee: t.assigneeId,
      kind,
      due: t.dueOn,
    })),
  );
  const timestamp = Date.parse(record.updatedAt);
  const enqueue = db
    .prepare(
      `INSERT INTO probation_bot_deliveries(account_group_id,id,case_id,task_key,assignee_id,kind,due_on,created_at,available_at)
 SELECT ?,json_extract(value,'$.id'),?,json_extract(value,'$.task'),json_extract(value,'$.assignee'),json_extract(value,'$.kind'),
 json_extract(value,'$.due'),?,? FROM json_each(?) WHERE 1
 ON CONFLICT(account_group_id,case_id,task_key,assignee_id,kind) WHERE active=1 DO NOTHING`,
    )
    .bind(
      groupId,
      record.id,
      timestamp,
      timestamp,
      JSON.stringify(instructions),
    );
  return [remove, replace, cancel, enqueue];
}

export function probationTaskQuery(scope: TenantScope) {
  const guard = tenantMutationGuard(scope);
  const employee = relation(scope, "employee"),
    manager = relation(scope, "manager"),
    hr = relation(scope, "hr");
  return {
    sql: `SELECT t.task_key AS key,t.assignee_id AS assigneeId,
 CASE WHEN t.task_key='record' AND (${regularizationDate("c")}) IS NOT NULL THEN '办理转正' ELSE t.title END AS title,
 ${taskDueDate("c")} AS dueOn,c.id AS caseId,e.name AS employeeName
 FROM probation_tasks t JOIN probation_cases c ON c.account_group_id=t.account_group_id AND c.id=t.case_id
 JOIN employee_records e ON e.account_group_id=c.account_group_id AND e.id=c.employee_id
 LEFT JOIN (${probationEmployeeAccounts}) b ON ${caseRecipientBinding}
 WHERE t.account_group_id=? AND t.assignee_id=? AND c.deleted_at IS NULL AND (${guard.sql}) AND ${liveOrganization} AND
 ((b.subject=c.employee_user_id AND b.binding=c.binding_version) OR (t.task_key IN ('record','manual-close') AND c.stage IN ('approval','closing'))
  OR (t.task_key IN ('goals','bind-employee') AND c.employee_user_id='' AND c.stage='goals')) AND
 (CASE WHEN t.task_key LIKE 'confirm-%' OR t.task_key IN ('progress','supplement','self','receive') THEN (${employee.sql})
 WHEN t.task_key IN ('goals','verify','manager') THEN (${manager.sql})
 WHEN t.task_key='manual-close' AND (b.id IS NULL OR ${canDocumentDelivery("c")})
   AND json_type(c.record_json,'$.review.recorded')='object' AND json_type(c.record_json,'$.review.received')='null' THEN (${hr.sql})
 WHEN t.task_key IN ('start','record','bind-employee') THEN (${hr.sql}) ELSE 0 END)`,
    args: [
      scope.accountGroupId,
      scope.actorUserId,
      ...guard.bindings,
      ...employee.bindings,
      ...manager.bindings,
      ...hr.bindings,
      ...hr.bindings,
    ],
  };
}

export async function listProbationTasks(
  db: D1Database,
  scope: TenantScope,
  limit = 20,
  offset = 0,
): Promise<InboxTask[]> {
  await revalidateTenantScope(db, scope);
  if (scope.effectiveRole === "visitor") return [];
  await reconcileProbationRouting(db, scope.accountGroupId);
  const q = probationTaskQuery(scope);
  const result = await db
    .prepare(
      q.sql +
        " ORDER BY CASE WHEN dueOn='' THEN 1 ELSE 0 END,dueOn,t.case_id,t.task_key LIMIT ? OFFSET ?",
    )
    .bind(...q.args, Math.max(1, Math.min(101, limit)), Math.max(0, offset))
    .all<InboxTask>();
  return result.results;
}

export function liveProbationTaskMatch(
  scope: TenantScope,
  caseId: string,
  taskKey: string,
  dueOn: string,
) {
  const q = probationTaskQuery(scope);
  return {
    sql: q.sql + ` AND c.id=? AND t.task_key=? AND (${taskDueDate("c")})=?`,
    args: [...q.args, caseId, taskKey, dueOn],
  };
}

export async function currentProbationTask(
  db: D1Database,
  scope: TenantScope,
  caseId: string,
  taskKey: string,
) {
  if (scope.effectiveRole === "visitor") return null;
  const q = probationTaskQuery(scope);
  return db
    .prepare(q.sql + " AND c.id=? AND t.task_key=?")
    .bind(...q.args, caseId, taskKey)
    .first<InboxTask>();
}
