import { accountReviewForCase } from "./rosterAccountReview";
import { rosterDirectory } from "./rosterDirectory";
import { replacementBinding, requireHr, unfiledCountQuery } from "./people";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { parseProbationRecord, parseProbationTasks } from "../../lib/validation/runtimeSchemas";
import { pendingTasks } from "../../lib/probation/tasks";
import { receiptWaitElapsed } from "../../lib/probation/workflow";
import {withApplicableStandard} from './roleStandard';
import type { ProbationTrashItem, ProbationTrashList } from "../../lib/probation/trashTypes";
import type {
  CaseList,
  CaseOverview,
  CaseRights,
  CaseView,
  Person,
  ProbationCase,
  Stage,
} from "../../lib/probation/types";
import type { TenantScope } from "../accountGroupTypes";
import { tenantMutationGuard } from "../tenantScope";
import { caseRecipient, hrRole, liveOrganization, probationAccess, relation } from "./access";
import { indexedProbationTasks, readProbationDeliveryStates, reconcileProbationRouting } from "../probationTasks";
import { canDocumentDelivery, regularizationDate, taskDueDate } from "./taskDates";
import { setGoalDelivery } from "./goalDelivery";
import { trashBoundaryStatement,trashClearPreview } from "./clearTrash";
import { repairUnstartedLineManagers } from "./lineManagerRepair";
import { probationEvidence } from "../hrEvidenceLinks";

type Row = {
  record_json: string;
  display_employee_no: string;
  employee: number;
  manager: number;
  hr: number;
  binding_version: number;
  recipient_available: number;
};
const roles = ["employee", "manager", "hr", "department"] as const;
function scoped(scope: TenantScope) {
  const live = tenantMutationGuard(scope),
    flags = roles.map((role) => relation(scope, role));
  return {
    sql: `WITH scoped AS (SELECT c.account_group_id,c.id,c.employee_id,c.employee_user_id,c.binding_version,c.manager_id,
      c.revision,c.ends_on,c.record_json,e.department_id,CASE c.stage WHEN 'approval' THEN 'closing' ELSE c.stage END AS stage,
      CASE WHEN c.stage<>'archived' AND e.source_candidate_id<>'' AND e.employee_no<>'' AND
      json_extract(c.record_json,'$.employeeNo')=substr('REC-'||e.source_candidate_id,1,80) THEN e.employee_no
      ELSE coalesce(json_extract(c.record_json,'$.employeeNo'),'') END AS display_employee_no,
      CASE WHEN c.stage IN ('approval','closing') THEN EXISTS(${caseRecipient}) ELSE 1 END AS recipient_available, ${flags.map((f, i) => "(" + f.sql + ") AS " + roles[i]).join(",")}
 FROM probation_cases c JOIN employee_records e ON e.account_group_id=c.account_group_id AND e.id=c.employee_id
 WHERE c.account_group_id=? AND c.deleted_at IS NULL AND ${liveOrganization} AND (${live.sql}))`,
    bindings: [
      ...flags.flatMap((f) => f.bindings),
      scope.accountGroupId,
      ...live.bindings,
    ],
  };
}

export async function countActiveProbationEmployees(db: D1Database, scope: TenantScope, view: "hr" | "department") {
  const { sql, bindings } = scoped(scope);
  const count = await db.prepare(sql + ` SELECT count(DISTINCT employee_id) AS total
    FROM scoped WHERE ${view === "hr" ? "hr" : "department"} AND stage<>'archived'`)
    .bind(...bindings).first<number>("total");
  return count ?? 0;
}
export function project(
  record: ProbationCase,
  rights: CaseRights,
  recipientAvailable = true,
): CaseView {
  if (record.stage === "approval") record.stage = "closing";
  for (const version of record.versions) delete version.feishuRecipient;
  record.openTasks = pendingTasks(record);
  if (!rights.manager && !rights.hr) {
    if (
      record.stage === "tracking" &&
      record.versions.some((v) => v.status === "draft")
    )
      record.openTasks = record.openTasks.filter(
        (task) => task.key !== "goals",
      );
    if (record.review && !record.review.managerBy) {
      record.review.managerNote = "";
      record.review.judgments = [];
    }
    record.versions = record.versions.filter(
      (v) => v.status !== "draft" && (v.status !== "withdrawn" || v.manager),
    );
    const offered = new Set(record.versions.map((v) => v.number));
    if (!offered.has(record.pendingVersion ?? -1)) record.pendingVersion = null;
    record.events = record.events.filter(
      (e) =>
        e.action !== "draft" &&
        e.action !== "edit" &&
        (e.version === null || offered.has(e.version)),
    );
  }
  if (!rights.manager && !rights.hr) {
    record.events = record.events.filter((e) => !e.internal);
    if (record.review) {
      record.review.history = record.review.history
        ?.filter((h) => h.to === "self")
        .map((h) => ({
          ...h,
          review: {
            ...h.review,
            judgments: [],
            managerNote: "",
            archiveRef: "",
            rationale: "",
          },
        }));
      if (record.review.supplementTo === "manager") {
        record.openTasks = record.openTasks
          .filter(
            (task) =>
              task.assigneeId === record.employeeUserId ||
              task.key === "manager",
          )
          .map((task) =>
            task.key === "manager" ? { ...task, dueOn: record.endsOn } : task,
          );
      }
      record.review.managerNote = "";
      record.review.judgments = [];
      record.review.archiveRef = "";
      record.review.rationale = "";
    }
  }
  if (!rights.hr && record.review?.manualClosure) {
    // 其他参与人可以查看结案状态，送达核查仅向 HR 开放。
    record.review.manualClosure = {
      by: record.review.manualClosure.by,
      reason: "",
      basis: "",
    };
    record.events = record.events.map((e) =>
      e.action === "manual-close" ? { ...e, note: "" } : e,
    );
  }
  if (!rights.hr) {
    if (record.extensions) record.extensions = record.extensions.map(extension => ({ ...extension, review: null }));
    record.events = record.events.map(event =>
      event.action === "trash" && event.note ? { ...event, note: "" } : event,
    );
  }
  if (record.stage === "closing") {
    if (!recipientAvailable) record.openTasks = record.openTasks.filter((t) => t.key !== "receive");
    if (rights.hr && record.review?.recorded && !record.review.received &&
      (!recipientAvailable || record.review.decision === "不予录用" || receiptWaitElapsed(record.review.recorded, new Date().toISOString()))) {
      record.openTasks.push({
        key: "manual-close",
        assigneeId: record.hr.id,
        title: "核对员工送达情况并办理人工结案",
        dueOn: record.endsOn,
      });
      return { record, rights, canManuallyClose: true };
    }
  }
  return { record, rights };
}
function parse(row: Row): CaseView {
  const record = parseProbationRecord(row.record_json);
  if (record.stage === "approval") record.stage = "closing";
  return {
    record: { ...record, employeeNo:row.display_employee_no },
    rights: {
      employee: !!row.employee,
      manager: !!row.manager,
      hr: !!row.hr,
      approver: false,
    },
  };
}
/** 内部记录包含已签历史，对外返回前须按可见权限筛选。 */
export async function loadCase(db: D1Database, scope: TenantScope, id: string) {
  const query = scoped(scope);
  const row = await db
    .prepare(
      query.sql +
        " SELECT * FROM scoped WHERE id=? AND (employee OR manager OR hr OR department)",
    )
    .bind(...query.bindings, id)
    .first<Row>();
  if (!row) throw expectedHttpError("resource_not_found");
  return {
    ...parse(row),
    binding: row.binding_version,
    recipientAvailable: !!row.recipient_available,
  };
}
export async function getCase(
  db: D1Database,
  scope: TenantScope,
  id: string,
): Promise<CaseView> {
  await repairUnstartedLineManagers(db,scope.accountGroupId);
  const { record, rights, recipientAvailable } = await loadCase(db, scope, id);
  await setGoalDelivery(db,scope.accountGroupId,record);
  const view = await withApplicableStandard(db,scope,project(record, rights, recipientAvailable));
  if (rights.manager || rights.hr) {
    const evidence = await probationEvidence(db, scope, id, rights.hr);
    if (evidence.length) view.recruitmentEvidence = evidence;
  }
  if (rights.hr && record.stage !== "archived" && record.goalDelivery !== "roster-ready") {
    const replacement=await replacementBinding(db,scope,id);
    const review=!record.employeeUserId || replacement
      ? await accountReviewForCase(db,scope,record,rosterDirectory(scope).apps) : undefined;
    if (review && (!replacement || replacement.conflict || review.roles.length)) view.accountReview=review;
    const duty=review?.roles[0] ?? replacement?.conflict;
    if (duty) view.bindingRoleConflict=duty;
    else if (replacement)
      view.rebindCandidate = {
        id: replacement.id,
        name: replacement.name,
        username: replacement.username,
      };
  }
  if (!rights.employee && !rights.manager && !rights.hr) {
    const grant=probationAccess(scope,"department");
    if (!await db.prepare("SELECT 1 FROM probation_cases c WHERE c.id=? AND "+grant.sql).bind(id,...grant.bindings).first())
      throw expectedHttpError("resource_not_found");
  }
  return view;
}
function positive(value: string | null, fallback: number, max: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}
export async function listTrashedCases(
  db: D1Database,
  scope: TenantScope,
  query: URLSearchParams,
): Promise<ProbationTrashList> {
  requireHr(scope);
  const access = probationAccess(scope, "manage-trash");
  const where = ` FROM probation_cases c WHERE c.deleted_at IS NOT NULL AND (${access.sql})`;
  const limit = positive(query.get("pageSize"), 20, 100);
  const page = positive(query.get("page"), 1, 1000000);
  const [all, rows] = await db.batch([
    trashBoundaryStatement(db,scope),
    db.prepare(`SELECT c.id,json_extract(c.record_json,'$.employeeName') AS employeeName,
      json_extract(c.record_json,'$.employeeNo') AS employeeNo,c.ends_on AS endsOn,
      c.revision,c.deleted_at AS deletedAt,c.deleted_by_name AS deletedByName,
      json_extract(c.record_json,'$.events[#-1].note') AS deleteReason` +
      where + " ORDER BY c.deleted_at DESC,c.id LIMIT ? OFFSET ?")
      .bind(...access.bindings, limit, (page - 1) * limit),
  ]);
  return {
    items: (rows.results as ProbationTrashItem[]).map(({ deleteReason, ...item }) =>
      deleteReason ? { ...item, deleteReason } : item,
    ),
    total: all.results.length,
    ...await trashClearPreview(scope,all.results as Parameters<typeof trashClearPreview>[1]),
  };
}
export async function listCases(
  db: D1Database,
  scope: TenantScope,
  query: URLSearchParams,
  options: { includeAssignedHr?: boolean; readOnly?: boolean } = {},
): Promise<CaseList> {
  const deliveryStates = options.readOnly
    ? await readProbationDeliveryStates(db, scope.accountGroupId)
    : await reconcileProbationRouting(db, scope.accountGroupId);
  const readyIds=JSON.stringify([...deliveryStates].filter(([,state])=>state==="roster-ready").map(([id])=>id));
  const canCreate = hrRole(scope);
  const availableViews: NonNullable<CaseList["availableViews"]> = ["mine"];
  let managedDepartments: CaseList["managedDepartments"];
  if (scope.effectiveRole === "department_manager") {
    const active=tenantMutationGuard(scope);
    const rows=await db.prepare(`SELECT d.id,d.label name,c.label centerName FROM employee_manager_scopes s
      JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
      JOIN forge_organization_options d ON d.account_group_id=c.account_group_id AND d.id=s.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'
      WHERE s.account_group_id=? AND s.user_id=? AND s.status='active' AND (${active.sql}) ORDER BY c.label,d.label,d.id`)
      .bind(scope.accountGroupId,scope.actorUserId,...active.bindings).all<{id:string;name:string;centerName:string}>();
    managedDepartments=rows.results;
    if (managedDepartments.length) availableViews.push("department");
    availableViews.push("team");
  }
  if (canCreate) availableViews.push("hr");
  const defaultView = availableViews.at(-1)!;
  const view = query.get("view") || defaultView;
  const includeAssignedHr = view === "mine" && options.includeAssignedHr !== false;
  const scopes = {
    workbench: "(employee OR manager OR hr OR department)",
    hr: "hr",
    team: "manager",
    department: "department",
    mine: includeAssignedHr ? "(employee OR manager OR (hr AND json_extract(record_json,'$.hr.id')=?))" : "(employee OR manager)",
  };
  const visibility = Object.hasOwn(scopes, view) ? scopes[view as keyof typeof scopes] : "0";
  const filter: string[] = [];
  const args: unknown[] = [];
  for (const [key, column, op] of [
    ["stage", "stage", "="],
    ["department", "json_extract(record_json,'$.department')", "="],
    ["departmentId", "department_id", "="],
    ["manager", "manager_id", "="],
    ["from", "ends_on", ">="],
    ["to", "ends_on", "<="],
  ]) {
    const raw = query.get(key);
    const value = key === "stage" && raw === "approval" ? "closing" : raw;
    if (value) {
      filter.push(column + op + "?");
      args.push(value);
    }
  }
  const search = query.get("search")?.trim();
  if (search) {
    filter.push(
      "instr(lower(json_extract(record_json,'$.employeeName') || ' ' || display_employee_no || ' ' || coalesce(json_extract(record_json,'$.employeeNo'),'') || ' ' || coalesce(json_extract(record_json,'$.position'),'') || ' ' || coalesce(json_extract(record_json,'$.department'),'')),lower(?))>0",
    );
    args.push(search);
  }
  if (view === "workbench" && !query.get("stage")) filter.push("stage<>'archived'");
  const today = "date('now','+8 hours')";
  const overdue = "next_due<" + today;
  const ending = "stage<>'archived' AND ends_on BETWEEN " + today + " AND date('now','+8 hours','+6 days')";
  const weekEnd = "date('now','+8 hours','weekday 0')";
  const thisWeek = `stage<>'archived' AND ends_on BETWEEN date(${weekEnd},'-6 days') AND ${weekEnd}`;
  if (["1", "true"].includes(query.get("overdue") || "")) filter.push(overdue);
  if (query.get("attention") === "incomplete") filter.push("missing_items>0");
  if (query.get("attention") === "ending") filter.push(ending);
  if (query.get("attention") === "week") filter.push(thisWeek);
  if (query.get("attention") === "pending") filter.push("coalesce(overdue_tasks,0)=0 AND missing_items=0 AND pending_start=1");
  if (query.get("assignee")) {
    filter.push("EXISTS(SELECT 1 FROM task_dates t WHERE t.case_id=visible.id AND t.assignee_id=?)");
    args.push(query.get("assignee"));
  }
  const scopedQuery = scoped(scope);
  const scopeBindings = includeAssignedHr ? [...scopedQuery.bindings, scope.actorUserId] : scopedQuery.bindings;
  const permitted = scopedQuery.sql + `, permitted AS MATERIALIZED (SELECT * FROM scoped WHERE ${visibility})`;
  const unindexed = `NOT EXISTS (SELECT 1 FROM probation_tasks t WHERE t.account_group_id=p.account_group_id AND t.case_id=p.id)`;
  // 仅为尚未建立任务索引的导入个案按工作流计算任务，最终读取时复核权限、版本和索引。
  const legacy = await db.prepare(permitted + ` SELECT record_json FROM permitted p WHERE stage<>'archived' AND ${unindexed}`)
    .bind(...scopeBindings).all<{ record_json: string }>();
  const fallback = legacy.results.map(row => {
    const record = parseProbationRecord(row.record_json);
    return { id: record.id, revision: record.revision, tasks: indexedProbationTasks(record) };
  });
  const taskBindings = [...scopeBindings,...(fallback.length ? [JSON.stringify(fallback)] : []),readyIds];
  const legacyTasks = fallback.length ? ` UNION ALL
      SELECT p.id,json_extract(task.value,'$.assigneeId'),json_extract(task.value,'$.key'),
        json_extract(task.value,'$.dueOn'),json_extract(task.value,'$.title')
      FROM json_each(?) item JOIN permitted p ON p.id=json_extract(item.value,'$.id')
        AND p.revision=json_extract(item.value,'$.revision') JOIN json_each(item.value,'$.tasks') task
      WHERE ${unindexed}` : "";
  // 统计和排序前按 project() 的规则筛选草稿、补充材料及送达任务。
  const cte = permitted + `, task_index AS (
      SELECT p.id AS case_id,t.assignee_id,t.task_key,t.due_on,t.title
      FROM permitted p JOIN probation_tasks t ON t.account_group_id=p.account_group_id AND t.case_id=p.id${legacyTasks}
    ), task_dates AS (
      SELECT scoped.id AS case_id,t.assignee_id,t.task_key,
        CASE WHEN t.task_key='record' AND (${regularizationDate("scoped")}) IS NOT NULL THEN '办理转正' ELSE t.title END AS title,
        CASE WHEN NOT (hr OR manager) AND t.task_key='manager' AND json_extract(record_json,'$.review.supplementTo')='manager'
          THEN ends_on ELSE ${taskDueDate("scoped")} END AS due_on
      FROM permitted AS scoped JOIN task_index t ON t.case_id=scoped.id
      WHERE (hr OR manager OR t.task_key<>'goals' OR stage<>'tracking' OR NOT EXISTS (
        SELECT 1 FROM json_each(record_json,'$.versions') v WHERE json_extract(v.value,'$.status')='draft'))
      AND (hr OR manager OR coalesce(json_extract(record_json,'$.review.supplementTo'),'')<>'manager'
        OR t.task_key='manager' OR t.assignee_id=scoped.employee_user_id)
      AND (t.task_key<>'receive' OR recipient_available)
      AND (t.task_key<>'manual-close' OR (hr AND (NOT recipient_available OR ${canDocumentDelivery("scoped")})))
    ), timing AS (
      SELECT case_id,min(nullif(due_on,'')) AS next_due,count(*) FILTER (WHERE due_on<>''
        AND due_on<${today}) AS overdue_tasks,count(*) FILTER (WHERE due_on='') AS undated,
        max(task_key IN ('goals','self','manager') OR task_key LIKE 'confirm-%') AS pending_start
      FROM task_dates GROUP BY case_id
    ), quality AS (
      SELECT permitted.*,next_due,overdue_tasks,undated,pending_start,
        (employee_user_id='' AND permitted.id NOT IN (SELECT value FROM json_each(?))) + (ends_on='') + (stage IN ('goals','tracking')
          AND coalesce(json_extract(record_json,'$.checkOn'),'')='') AS missing_fields
      FROM permitted LEFT JOIN timing ON timing.case_id=permitted.id
    ), visible AS (
      SELECT quality.*,CASE WHEN stage='archived' THEN 0 WHEN missing_fields>0 THEN missing_fields
        ELSE coalesce(undated,0) END AS missing_items FROM quality
    )`;
  const from = " FROM visible";
  const where = from + (filter.length ? " WHERE " + filter.join(" AND ") : "");
  const bindings = [...taskBindings, ...args];
  const limit = positive(query.get("pageSize"), 20, 100),
    page = positive(query.get("page"), 1, 1000000);
  const includeOverview = query.get("overview") === "1";
  const includeAssignees = includeOverview && view !== "workbench";
  const statements = [
    db
      .prepare(cte + " SELECT count(*) AS total" + where)
      .bind(...bindings),
    db
      .prepare(
        cte +
          ` SELECT visible.*,(SELECT json_group_array(json_object('key',t.task_key,'assigneeId',t.assignee_id,
            'dueOn',t.due_on,'title',t.title)) FROM task_dates t WHERE t.case_id=visible.id) AS display_tasks` +
          where +
          ` ORDER BY CASE WHEN ${overdue} THEN 0 WHEN missing_items>0 THEN 1 ELSE 2 END,
            coalesce(next_due,'9999-12-31'),ends_on,id LIMIT ? OFFSET ?`,
      )
      .bind(...bindings, limit, (page - 1) * limit),
    ...(includeOverview ? [
      db.prepare(cte + ` SELECT stage,count(*) AS total,count(*) FILTER (WHERE ${overdue}) AS overdue,
        sum(coalesce(overdue_tasks,0)) AS overdueTasks,sum(missing_items) AS missingItems,
        count(*) FILTER (WHERE missing_items>0) AS incomplete,count(*) FILTER (WHERE ${ending}) AS ending,
        count(*) FILTER (WHERE ${thisWeek}) AS endingThisWeek` + from + " GROUP BY stage")
        .bind(...taskBindings),
    ] : []),
  ];
  const assigneeIndex = statements.length;
  if (includeAssignees) {
    statements.push(db.prepare(cte + ` SELECT t.assignee_id AS id,max(CASE t.assignee_id
      WHEN v.employee_user_id THEN json_extract(v.record_json,'$.employeeName')
      WHEN v.manager_id THEN json_extract(v.record_json,'$.manager.name')
      WHEN json_extract(v.record_json,'$.hr.id') THEN json_extract(v.record_json,'$.hr.name') END) AS name
      FROM task_dates t JOIN permitted v ON v.id=t.case_id WHERE t.assignee_id<>''
      GROUP BY t.assignee_id ORDER BY name,id`).bind(...taskBindings));
  }
  const countIndex = statements.length;
  if (includeOverview && canCreate) statements.push(unfiledCountQuery(db, scope));
  const results = await db.batch(statements);
  const [count, rows, distribution] = results;
  const cases = (rows.results as (Row & { display_tasks: string })[]).map((row) => {
    const data = parse(row);
    const { record, rights } = project(
      data.record,
      data.rights,
      !!row.recipient_available,
    );
    const { versions, review } = record;
    return {
      id: record.id,
      employeeId: record.employeeId,
      employeeName: record.employeeName,
      employeeNo: record.employeeNo,
      employeeUserId: record.employeeUserId,
      goalDelivery: record.employeeUserId ? "linked" as const : deliveryStates.get(record.id) ?? "unavailable" as const,
      department: record.department,
      position: record.position,
      manager: record.manager,
      managerAssignment: record.managerAssignment,
      approver: record.approver,
      hr: record.hr,
      startsOn: record.startsOn,
      endsOn: record.endsOn,
      checkOn: record.checkOn,
      stage: record.stage,
      revision: record.revision,
      activeVersion: record.activeVersion,
      pendingVersion: record.pendingVersion,
      updatedAt: record.updatedAt,
      openTasks: parseProbationTasks(row.display_tasks),
      rights,
      outcome: {
        met: review?.judgments.filter((g) => g.met).length || 0,
        evaluated: review?.judgments.length || 0,
        total:
          versions.find((v) => v.number === record.activeVersion)?.items
            .length || 0,
      },
    };
  });
  const stages: CaseOverview["stages"] = {};
  const overdueStages: CaseOverview["stages"] = {};
  const overview = { stages, overdueStages, overdue: 0, incomplete: 0, ending: 0, overdueTasks: 0, missingItems: 0, endingThisWeek: 0,
    ...(includeOverview && canCreate ? { unfiled: Number((results[countIndex].results[0] as { total: number }).total) } : {}) };
  type Distribution = {stage: Stage; total:number; overdue:number; incomplete:number; ending:number; overdueTasks:number; missingItems:number; endingThisWeek:number};
  for (const row of (distribution?.results || []) as Distribution[]) {
    overview.stages[row.stage] = row.total;
    if (row.overdue) overview.overdueStages[row.stage] = row.overdue;
    overview.overdue += row.overdue;
    overview.incomplete += row.incomplete;
    overview.ending += row.ending;
    overview.overdueTasks += row.overdueTasks;
    overview.missingItems += row.missingItems;
    overview.endingThisWeek += row.endingThisWeek;
  }
  return {
    cases,
    ...(includeOverview ? { overview } : {}),
    ...(includeAssignees ? { assignees: results[assigneeIndex].results as Person[] } : {}),
    total: Number((count.results[0] as { total: number }).total),
    canCreate,
    availableViews,
    ...(managedDepartments && {managedDepartments}),
    defaultView,
  };
}
