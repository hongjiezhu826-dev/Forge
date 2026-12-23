import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { DEPARTMENT_REVIEW_SOURCE } from "../../lib/operations/workItemPolicy";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { eligibleManagers } from "../probation/access";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { tenantTransactionCheck } from "../tenantTransactions";
import { currentMapRoles, requireMapRole } from "./access";
import { command, version } from "./commands";
import { date, field, grade, invalid, type Input } from "./internalInputs";
import { directory, reviewEmployeeDirectory } from "./internalRead";
import { editStoredPeriod, readStoredPeriod, snapshotPeriodRole } from "./internalStorage";
import type { Assessment, Period, PeriodRow, ReviewDepartment, ReviewLaunch, ReviewTask, ReviewTaskSummary } from "./internalTypes";

const activeDepartments = `SELECT d.account_group_id,c.id centerId,c.label centerName,d.id departmentId,d.label departmentName
  FROM forge_organization_options d JOIN forge_organization_options c ON c.account_group_id=d.account_group_id
    AND c.id=d.center_id AND c.kind='center' AND c.status='active'
  WHERE d.kind='department' AND d.status='active'`;
// Department managers need the exact department grant. An Owner can be assigned
// only through an explicit center grant in the enterprise that owns the review.
const managersFrom = `FROM (
    SELECT account_group_id,id,name,username,center_id,department_id
    FROM (${eligibleManagers}) WHERE can_manage_case AND department_id<>''
    UNION ALL
    SELECT s.account_group_id,u.id,coalesce(nullif(trim(u.display_name),''),u.username),u.username,s.center_id,s.department_id
    FROM employee_manager_scopes s JOIN forge_users u ON u.id=s.user_id AND u.status='active'
    WHERE s.status='active' AND s.department_id=''
      AND (u.platform_role='platform_owner' OR (u.platform_role='standard' AND EXISTS (
        SELECT 1 FROM account_group_memberships member WHERE member.account_group_id=s.account_group_id
          AND member.user_id=u.id AND member.status='active' AND member.role='owner'
      )))
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
  ) m`;
const managersInDepartment = `${managersFrom} WHERE m.account_group_id=? AND m.center_id=? AND m.department_id IN (?, '')`;
const ownPeriodFrom = `FROM tm_review_periods p JOIN (${activeDepartments}) d ON d.account_group_id=p.account_group_id
    AND d.centerId=p.center_id AND d.departmentId=p.department_id
  WHERE p.account_group_id=? AND json_extract(p.document,'$.reviewerUserId')=?
    AND EXISTS(SELECT 1 ${managersFrom} WHERE m.account_group_id=p.account_group_id
      AND m.center_id=p.center_id AND m.department_id IN (p.department_id, '') AND m.id=json_extract(p.document,'$.reviewerUserId'))`;
// An employee leaving the department becomes unscoreable. Only a persisted grade counts toward completing the whole roster.
const assessment = "COALESCE(entry.payload, legacy.value)";
const taskProgress = `SELECT p.account_group_id,p.id,p.starts_on,p.ends_on,p.version,p.centerName,p.departmentName,
    count(*) AS selected_count,
    count(*) FILTER (WHERE json_type(${assessment},'$.grade')='array') AS scored,
    count(*) FILTER (WHERE e.id IS NOT NULL AND json_type(${assessment},'$.grade') IS NOT 'array') AS pending,
    count(CASE WHEN json_extract(${assessment},'$.history[0].op')='assess' THEN nullif(json_extract(${assessment},'$.history[0].at'),'') END) AS dated_scores,
    max(json_extract(${assessment},'$.history[0].at')) AS scored_at
  FROM (SELECT p.*,d.centerName,d.departmentName ${ownPeriodFrom}) p
  JOIN json_each(p.document,'$.roster') roster
  LEFT JOIN ${reviewEmployeeDirectory} e
    ON e.id=roster.value AND e.account_group_id=p.account_group_id AND e.center_id=p.center_id AND e.department_id=p.department_id
  LEFT JOIN tm_review_entries entry ON entry.account_group_id=p.account_group_id AND entry.period_id=p.id
    AND entry.employee_id=roster.value AND entry.role_id='' AND json_extract(p.document,'$.separateEntries')=1
  LEFT JOIN json_each(p.document,'$.assessments') legacy ON json_extract(p.document,'$.separateEntries') IS NOT 1
    AND json_extract(legacy.value,'$.employeeId')=roster.value
  GROUP BY p.account_group_id,p.id`;
const levels = ["低", "中", "高"];
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
const missing = () => expectedHttpError("resource_not_found");

async function requireLaunchAccess(db: D1Database, scope: TenantScope) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
}

async function department(db: D1Database, group: string, id: string) {
  const match = await db.prepare(`SELECT centerId,centerName,departmentId,departmentName FROM (${activeDepartments})
    WHERE account_group_id=? AND departmentId=?`).bind(group, id).first<ReviewDepartment>();
  if (!match) throw missing();
  return match;
}

async function reviewers(db: D1Database, group: string, organization: ReviewDepartment) {
  const { results } = await db.prepare(`SELECT m.id,m.name,m.username ${managersInDepartment} ORDER BY m.name,m.id`)
    .bind(group, organization.centerId, organization.departmentId).all<ReviewLaunch["reviewers"][number]>();
  return results;
}

export async function reviewDepartments(db: D1Database, scope: TenantScope, roleId: string) {
  await requireLaunchAccess(db, scope);
  if (roleId) {
    const role = await requireMapRole(db, scope, roleId, "internalManage");
    return { start: today(), departments: [await department(db, scope.accountGroupId, role.departmentId)] };
  }
  const { results } = await db.prepare(`SELECT centerId,centerName,departmentId,departmentName FROM (${activeDepartments})
    WHERE account_group_id=? ORDER BY centerName,departmentName,departmentId`).bind(scope.accountGroupId).all<ReviewDepartment>();
  return { start: today(), departments: results };
}

export async function reviewLaunch(db: D1Database, scope: TenantScope, departmentId: string): Promise<ReviewLaunch> {
  await requireLaunchAccess(db, scope);
  const organization = await department(db, scope.accountGroupId, departmentId);
  const [employees, managers] = await Promise.all([
    directory(db, scope, organization),
    reviewers(db, scope.accountGroupId, organization),
  ]);
  return { employees, reviewers: managers };
}

export async function dispatchReview(db: D1Database, scope: TenantScope, body: Input) {
  await requireLaunchAccess(db, scope);
  const group = scope.accountGroupId;
  const organization = await department(db, group, field(body, "departmentId"));
  const { centerId, departmentId } = organization;
  const roleId = field(body, "roleId", false);
  const role = roleId ? await requireMapRole(db, scope, roleId, "internalManage") : undefined;
  if (role && (role.centerId !== centerId || role.departmentId !== departmentId)) throw missing();
  const access = {
    sql: `EXISTS(SELECT 1 FROM (${activeDepartments}) WHERE account_group_id=? AND centerId=? AND departmentId=?)`,
    bindings: [group, centerId, departmentId],
  };
  const result = await command(db, scope, "internal.dispatchReview", body, access, async () => {
    const start = today();
    const end = date(body, "end");
    if (end < start) invalid("评分截止日期应在发起当天或之后。");
    const ids = body.employeeIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => typeof id !== "string")) {
      invalid("请选择 1 至 500 名参评员工。");
    }
    const roster = [...new Set<string>(ids)];
    const available = new Set((await directory(db, scope, organization)).map(employee => employee.id));
    if (roster.some(id => !available.has(id))) throw missing();
    const candidates = await reviewers(db, group, organization);
    const reviewerId = field(body, "reviewerId", false);
    if (!candidates.length || reviewerId && !candidates.some(reviewer => reviewer.id === reviewerId)) {
      throw new DomainError({
        code: "REVIEW_MANAGER_UNAVAILABLE", status: 409, reasonCode: "review_manager_unavailable",
        publicMessage: candidates.length ? "所选经理已无法接收，请重新选择。" : "本部门没有可评分的部门经理，请先核对部门授权。",
      });
    }
    if (!reviewerId) invalid("请选择接收评分待办的部门经理。");
    const id = crypto.randomUUID();
    const doc: Period = {
      reviewerUserId: reviewerId, roster, performanceBands: levels, potentialBands: levels,
      assessments: [], roles: role ? [await snapshotPeriodRole(db, group, role, "")] : [], priorities: [],
    };
    const checks = [
      tenantTransactionCheck(db, `EXISTS(SELECT 1 ${managersInDepartment} AND m.id=?)`, group, centerId, departmentId, reviewerId),
      tenantTransactionCheck(db, `(SELECT count(*) FROM ${reviewEmployeeDirectory} WHERE account_group_id=? AND center_id=? AND department_id=?
        AND id IN (SELECT value FROM json_each(?)))=?`, group, centerId, departmentId, JSON.stringify(roster), roster.length),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM tm_review_periods WHERE account_group_id=? AND center_id=? AND department_id=?
        AND starts_on<=? AND ends_on>=?)`, group, centerId, departmentId, end, start),
    ];
    if (role) checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.id=?
      AND r.center_id=? AND r.department_id=? AND r.version=? AND r.title=?)`, group, role.id, centerId, departmentId, role.version, role.title));
    return {
      entity: { id, version: 1 },
      statements: [db.prepare(`INSERT INTO tm_review_periods(account_group_id,id,center_id,department_id,starts_on,ends_on,version,document)
        VALUES(?,?,?,?,?,?,1,?)`).bind(group, id, centerId, departmentId, start, end, JSON.stringify(doc))],
      required: [0], checks,
    };
  });
  return { periodId: result.id, version: result.version };
}

export async function reviewTasks(db: D1Database, scope: TenantScope): Promise<ReviewTaskSummary[]> {
  await revalidateTenantScope(db, scope);
  const { results } = await db.prepare(`SELECT id,starts_on start,ends_on end,centerName,departmentName,pending FROM (${taskProgress})
    WHERE pending>0 ORDER BY end,id`).bind(scope.accountGroupId, scope.actorUserId).all<ReviewTaskSummary>();
  return results;
}

export function departmentReviewWorkItemProjection(scope: TenantScope) {
  return {
    sql: `SELECT p.account_group_id,'department-review:'||p.id AS id,COALESCE(creator.username,'') AS created_by,
      x.username AS assigned_to,'talent_review' AS item_type,'' AS project_id,'${DEPARTMENT_REVIEW_SOURCE}' AS source_type,p.id AS source_id,
      '部门盘点评分：'||p.departmentName AS title,p.centerName||' / '||p.departmentName||' · '||
        CASE WHEN p.scored=p.selected_count THEN '已评 '||p.scored||' 人' ELSE '待评 '||p.pending||' 人' END AS detail,
      'high' AS priority,CASE WHEN p.scored=p.selected_count THEN 'completed' ELSE 'pending' END AS status,
      p.ends_on AS due_at,'' AS snoozed_until,'' AS deleted_at,
      json_object('originPath','/talent-map?view=actions&reviewPeriod='||p.id) AS metadata,
      p.version,COALESCE(sent.created_at,p.starts_on||'T00:00:00.000Z') AS created_at,
      COALESCE(p.scored_at,sent.created_at,p.starts_on||'T00:00:00.000Z') AS updated_at,'ws_default' AS workspace_id,
      CASE WHEN p.scored=p.selected_count AND p.dated_scores=p.selected_count THEN p.scored_at ELSE '' END AS completed_at
      FROM (${taskProgress}) p JOIN actor x ON x.account_group_id=p.account_group_id
      LEFT JOIN tm_commands sent ON sent.account_group_id=p.account_group_id AND sent.entity_id=p.id AND sent.entity_version=1
      LEFT JOIN forge_users creator ON creator.id=sent.actor_id
      WHERE p.pending>0 OR p.scored=p.selected_count`,
    bindings: [scope.accountGroupId, scope.actorUserId],
  };
}

export async function reviewTask(db: D1Database, scope: TenantScope, id: string): Promise<ReviewTask> {
  await revalidateTenantScope(db, scope);
  const row = await db.prepare(`SELECT p.*,d.centerName,d.departmentName ${ownPeriodFrom} AND p.id=?`)
    .bind(scope.accountGroupId, scope.actorUserId, id).first<PeriodRow & Pick<ReviewTaskSummary, "centerName" | "departmentName">>();
  if (!row) throw missing();
  const [doc, available] = await Promise.all([
    readStoredPeriod(db, scope.accountGroupId, row, ""),
    directory(db, scope, { centerId: row.center_id, departmentId: row.department_id }),
  ]);
  const assessments = new Map(doc.assessments.map(assessment => [assessment.employeeId, assessment.grade]));
  const employees = available.filter(e => doc.roster.includes(e.id)).map(e => ({ ...e, grade: assessments.get(e.id) ?? null }));
  return { id, start: row.starts_on, end: row.ends_on, departmentName: row.departmentName, centerName: row.centerName,
    version: row.version, selectedCount: doc.roster.length, pending: employees.filter(e => !e.grade).length, employees };
}

export async function scoreReview(db: D1Database, scope: TenantScope, body: Input) {
  await revalidateTenantScope(db, scope);
  const group = scope.accountGroupId, periodId = field(body, "periodId"), expected = version(body.version);
  const filter = ownPeriodFrom + " AND p.id=?";
  const bindings = [group, scope.actorUserId, periodId];
  const result = await command(db, scope, "internal.scoreReview", body, { sql: `EXISTS(SELECT 1 ${filter})`, bindings }, async () => {
    const row = await db.prepare(`SELECT p.* ${filter}`).bind(...bindings).first<PeriodRow>();
    if (!row) throw missing();
    if (row.version !== expected) throw expectedHttpError("state_conflict");
    const { doc, statements } = await editStoredPeriod(db, scope, row, "");
    const employeeId = field(body, "employeeId");
    const rosterMatch = `EXISTS(SELECT 1 FROM ${reviewEmployeeDirectory} WHERE account_group_id=? AND center_id=? AND department_id=?
      AND id=?)`;
    const employeeScope = [group, row.center_id, row.department_id, employeeId];
    if (!doc.roster.includes(employeeId) || !await db.prepare(`SELECT 1 WHERE ${rosterMatch}`).bind(...employeeScope).first()) throw missing();
    const current = doc.assessments.find(a => a.employeeId === employeeId);
    if (current?.grade) throw expectedHttpError("state_conflict");
    const rated = grade(body);
    const at = new Date().toISOString(), operator = scope.actorUsername;
    function evidence(axis: string) {
      const text = field(body, axis + "Evidence", false);
      return { text, source: text ? "部门经理评分" : "", date: "" };
    }
    const assessed: Assessment = {
      ...current, employeeId, initial: rated, grade: rated, performance: evidence("performance"), potential: evidence("potential"),
      skills: current?.skills ?? "", owner: operator, due: row.ends_on,
      history: [{ op: "assess", before: null, after: rated, reason: "部门经理评分", by: operator, at }],
    };
    doc.assessments = doc.assessments.filter(a => a.employeeId !== employeeId).concat(assessed);
    for (const role of doc.roles) delete role.confirmed;
    const writes = statements();
    const projection = db.prepare(`INSERT INTO talent_nine_box_assessments(account_group_id,id,employee_id,period_id,period_label,
        performance_band,potential_band,performance_evidence_json,potential_evidence_json,calibration_history_json,
        is_current,source_origin,updated_by,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,1,'review_period',?,?)`)
      .bind(group, "department_review:" + JSON.stringify([periodId, employeeId]), employeeId, periodId, row.starts_on + " 至 " + row.ends_on,
        String(rated[0]), String(rated[1]), JSON.stringify(assessed.performance), JSON.stringify(assessed.potential),
        JSON.stringify(assessed.history), operator, at);
    return {
      entity: { id: periodId, version: expected + 1 },
      statements: [...writes, db.prepare(`UPDATE talent_nine_box_assessments SET is_current=0
        WHERE account_group_id=? AND employee_id=? AND is_current=1`).bind(group, employeeId), projection],
      checks: [tenantTransactionCheck(db, rosterMatch, ...employeeScope)],
      required: [0, writes.length + 1],
    };
  });
  return { periodId: result.id, version: result.version };
}
