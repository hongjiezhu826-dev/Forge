import type { AccessManifest, CapabilityId } from "../app/auth/accessTypes";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import type { ProjectHub } from "../app/projects/projectHubTypes";
import { BUSINESS_TIME_ZONE, businessClock, businessDate, businessWeek, offsetDay, taskDeadline } from "../app/projects/taskDeadline";
import { timestampMs } from "../app/recruitment/recruitmentTime";
import type { QualificationStandard } from "../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../lib/qualificationRoleStandard";
import type { KnowledgeItem } from "./knowledgeLibrary";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { ApprovalTargetKind } from "./approvalTargets";

export type TodayWorkItem = {
  id: string;
  version: number;
  canCompleteHere: number;
  metadata?: { originPath?: string; caseId?: string };
  assignedTo: string;
  createdBy: string;
  title: string;
  detail?: string;
  status: string;
  sourceType?: string;
  priority: string;
  projectId?: string;
  dueAt?: string;
  updatedAt?: string;
  completedAt?: string;
};

type OrganizationScope = "all-members" | "managed-departments";
type AssignedRecruitment = { work: boolean; interviews: boolean };
type SummaryStandard = Pick<QualificationStandard, "id" | "positionId" | "status">;
type SummaryKeyRole = { orgPositionId: string; standardId?: string };

export type TodaySummaryContext = { session: AuthenticatedUser; now: Date };
export type TodaySummaryReaders = {
  workItems: (context: TodaySummaryContext, weekStart: string) => Promise<readonly TodayWorkItem[]>;
  projects: (context: TodaySummaryContext) => Promise<readonly ProjectHub[]>;
  knowledge: (context: TodaySummaryContext) => Promise<readonly KnowledgeItem[]>;
  employees: (context: TodaySummaryContext) => Promise<{ active: number; monthNetChange: number; activeShare?: number }>;
  probation: (context: TodaySummaryContext, scope: OrganizationScope) => Promise<number>;
  recruitment: (context: TodaySummaryContext, scope: OrganizationScope) => Promise<{ positions: number; candidates: number; fillRate?: number }>;
  assignedRecruitment: (context: TodaySummaryContext, grants: AssignedRecruitment) => Promise<number>;
  qualification: (context: TodaySummaryContext, scope: OrganizationScope) => Promise<readonly SummaryStandard[]>;
  keyRoles: (context: TodaySummaryContext) => Promise<readonly SummaryKeyRole[]>;
};

export type TodayKpi = {
  kind: "employees" | "probation" | "completed" | "recruitment" | "assignedRecruitment" | "projects" | "workItems" | "qualification" | "knowledge";
  title: string;
  value: number;
  unit: string;
  status: string;
  detail: string;
  tone: "brand" | "success" | "warning" | "info" | "neutral";
  progress?: number;
};

export const TODAY_TIME_ZONE = BUSINESS_TIME_ZONE;
const priorityOrder: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function todayWorkDay(value: Date | string) {
  return typeof value === "string" && value.length === 10 ? value : businessDate(new Date(value));
}

function canRead(manifest: AccessManifest, id: CapabilityId) {
  const capability = manifest.capabilities[id];
  return capability.canView && (capability.state === "available" || capability.state === "read-only");
}

function summaryScopes(manifest: AccessManifest) {
  const scopes = new Set(manifest.scopeSummary.split(",").map(scope => scope.trim()));
  const forModule = (module: "recruitment" | "qualification"): OrganizationScope | undefined => {
    if (!canRead(manifest, module)) return;
    if (scopes.has(`${module}:all-members`)) return "all-members";
    if (scopes.has(`${module}:managed-departments`)) return "managed-departments";
  };
  const probation = !canRead(manifest, "probation") ? undefined
    : scopes.has("probation:managed-departments") ? "managed-departments"
    : manifest.capabilities.probation.canCreate ? "all-members" : undefined;
  return {
    // Employee governance grants expose an archive or managed departments. Personal records use a separate capability surface.
    employees: canRead(manifest, "employees.governance"),
    probation,
    recruitment: forModule("recruitment"),
    assigned: {
      work: canRead(manifest, "recruitment") && scopes.has("recruitment:assigned-work"),
      interviews: canRead(manifest, "recruitment") && scopes.has("recruitment:assigned-directory-interviews"),
    },
    qualification: forModule("qualification"),
    keyRoles: canRead(manifest, "talentMap") && !scopes.has("talent-map:personal-actions"),
  } as const;
}

function sortedAssignments(ownWork: readonly TodayWorkItem[], now: Date, status: "pending" | "snoozed") {
  return ownWork.filter(item => item.status === status)
    .map(item => ({ ...item, deadline: taskDeadline(item.dueAt, item.status, now) }))
    .sort((a, b) => {
      if (a.deadline.at !== b.deadline.at) return (a.deadline.at ?? Infinity) - (b.deadline.at ?? Infinity);
      return (priorityOrder[a.priority] ?? 4) - (priorityOrder[b.priority] ?? 4) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
}

export async function buildTodaySummary(manifest: AccessManifest, context: TodaySummaryContext, readers: TodaySummaryReaders) {
  const scopes = summaryScopes(manifest);
  const today = todayWorkDay(context.now);
  const { start: weekStart, end: weekEnd } = businessWeek(today);
  const weekStartTime = new Date(weekStart + "T00:00:00+08:00");
  const dueSoonThrough = offsetDay(today, 3);
  const weekThrough = offsetDay(today, 7);
  const [work, projects, knowledge, employees, probation, recruitment, assigned, standards, keyRoles] = await Promise.all([
    canRead(manifest, "operations") ? readers.workItems(context, weekStartTime.toISOString()) : [],
    canRead(manifest, "projects") ? readers.projects(context) : [],
    canRead(manifest, "knowledge") ? readers.knowledge(context) : [],
    scopes.employees ? readers.employees(context) : undefined,
    !scopes.employees && scopes.probation ? readers.probation(context, scopes.probation) : undefined,
    scopes.recruitment ? readers.recruitment(context, scopes.recruitment) : undefined,
    !scopes.recruitment && (scopes.assigned.work || scopes.assigned.interviews) ? readers.assignedRecruitment(context, scopes.assigned) : undefined,
    scopes.qualification ? readers.qualification(context, scopes.qualification) : undefined,
    scopes.qualification && scopes.keyRoles ? readers.keyRoles(context) : undefined,
  ]);
  const username = context.session.username.toLowerCase();
  const ownWork = work.filter(item => item.assignedTo.toLowerCase() === username);
  const snoozedWorkItems = sortedAssignments(ownWork, context.now, "snoozed");
  const snoozedCount = snoozedWorkItems.length;
  const workItems = sortedAssignments(ownWork, context.now, "pending");
  const completedWorkItems = ownWork.filter((item): item is TodayWorkItem & { completedAt: string } => {
    if (item.status !== "completed" || !item.completedAt) return false;
    const at = Date.parse(item.completedAt);
    return at >= weekStartTime.getTime() && at <= context.now.getTime();
  });
  const completed = completedWorkItems.length;
  const dueThisWeek = workItems.filter(({ deadline }) => deadline.day >= today && deadline.day <= weekEnd);
  const dueTodayItems = dueThisWeek.filter(({ deadline }) => deadline.day === today);
  const dueToday = dueTodayItems.filter(({ deadline }) => !deadline.overdue).length;
  const todayStatus = dueTodayItems.length === dueToday ? `今日截止 ${dueToday} 项` : `今日还有 ${dueToday} 项到期`;
  const dueSoon = workItems.filter(({ deadline }) => deadline.day > today && deadline.day <= dueSoonThrough).length;
  const upcomingWeek = {
    start: offsetDay(today, 1),
    end: weekThrough,
    count: workItems.filter(({ deadline }) => deadline.day > today && deadline.day <= weekThrough).length,
  };
  const overdue = workItems.filter(({ deadline }) => deadline.overdue).length;
  const dueDetail = [
    overdue && dueToday ? `${overdue} 项已逾期` : "",
    dueSoon ? `${dueSoon} 项即将到期` : "",
  ].filter(Boolean).join(" · ");
  const activeProjects = projects.filter(project => project.status !== "closed");
  const personalProjects = activeProjects.filter(project => project.hasDirectAccess || project.ownerUsername.toLowerCase() === username);
  const enabledKnowledge = knowledge.filter(item => item.status === "approved"
    && (item.visibility !== "personal" || item.ownerUsername.toLowerCase() === username));
  const published = standards?.filter(standard => standard.status === "published");
  const publishedById = new Map(published?.map(standard => [standard.id, standard.positionId]));
  const coverage = keyRoles?.length ? Math.round(100 * keyRoles.filter(role =>
    role.standardId && publishedById.get(role.standardId) === role.orgPositionId).length / keyRoles.length) : undefined;

  const kpis: [TodayKpi, TodayKpi, TodayKpi, TodayKpi] = [
    employees ? {
      kind: "employees", title: manifest.capabilities["employees.governance"].state === "read-only" ? "部门在岗员工" : "在岗员工",
      value: employees.active, unit: "人",
      status: `本月净${employees.monthNetChange < 0 ? "减" : "增"} ${Math.abs(employees.monthNetChange)} 人`,
      detail: "含试用期员工", tone: employees.monthNetChange < 0 ? "warning" : "success", progress: employees.activeShare,
    } : probation !== undefined ? {
      kind: "probation", title: "管辖试用期员工", value: probation, unit: "人", status: "在管",
      detail: "尚未归档的试用档案", tone: "info",
    } : {
      kind: "completed", title: "本周已完成待办", value: completed, unit: "项", status: "个人",
      detail: "本周一至今", tone: "success",
    },
    recruitment ? {
      kind: "recruitment", title: scopes.recruitment === "managed-departments" ? "部门在招岗位" : "在招岗位 / 候选人",
      value: recruitment.positions, unit: "岗", status: recruitment.positions ? "活跃" : "暂无在招",
      detail: `${recruitment.candidates} 位候选人在流程中`, tone: "brand", progress: recruitment.fillRate,
    } : assigned !== undefined ? {
      kind: "assignedRecruitment", title: scopes.assigned.work ? "待我面试 / 推进" : "待我面试",
      value: assigned, unit: "项", status: "已分配", detail: "本人当前的招聘协作", tone: "brand",
    } : {
      kind: "projects", title: "个人推进中项目", value: personalProjects.length, unit: "个", status: "协作",
      detail: "我参与的活跃项目", tone: "brand",
    },
    {
      kind: "workItems", title: "待我处理事项", value: workItems.length, unit: "项",
      status: dueToday ? todayStatus : overdue ? `${overdue} 项已逾期` : "今日无截止",
      detail: dueDetail || (dueToday || overdue || upcomingWeek.count ? "" : "近期无到期事项"),
      tone: overdue || dueToday ? "warning" : "neutral",
    },
    published ? {
      kind: "qualification", title: "任职资格标准", value: published.length, unit: "套", status: "已发布",
      detail: coverage !== undefined ? `${coverage}% 关键岗位已关联` : keyRoles ? "暂无可统计的关键岗位" : "当前范围的发布版本",
      tone: "info", progress: coverage,
    } : {
      kind: "knowledge", title: "已启用资料", value: enabledKnowledge.length, unit: "份", status: "资料",
      detail: "当前可用的个人与共享资料", tone: "info",
    },
  ];
  return { kpis, today, dueSoonThrough, upcomingWeek, workItems, dueTodayItems, dueThisWeek, weekEnd, snoozedCount, snoozedWorkItems, completedWorkItems, projects, activeProjects, enabledKnowledge };
}

async function readEmployees({ session, now }: TodaySummaryContext) {
  const [{ env }, { requireTenantScope }, { getEmployeeGovernanceAccess }, { createEmployeeQueries }, { employeeDirectorySettings }] = await Promise.all([
    import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./employeeGovernance"),
    import("./employee/queries"), import("./employee/archiveRoster"),
  ]);
  const db = env.DB;
  const scope = requireTenantScope(session);
  const access = await getEmployeeGovernanceAccess(session);
  if (!access.canView) return { active: 0, monthNetChange: 0 };
  const { directory } = await employeeDirectorySettings(db, scope.accountGroupId, "archive");
  const visible = await createEmployeeQueries(db, scope, directory).listVisible(access);
  const firstDay = todayWorkDay(now).slice(0, 7) + "-01";
  const since = new Date(firstDay + "T00:00:00+08:00").toISOString();
  const { results } = await db.prepare(`WITH events AS (
      SELECT employee_id,created_at,id,json_extract(before_snapshot,'$.employmentStatus') AS before_status,
        json_extract(after_snapshot,'$.employmentStatus') AS after_status
      FROM employee_audit_events WHERE account_group_id=? AND created_at>=? AND created_at<=?
        AND employee_id IN (SELECT value FROM json_each(?))
    ), transitions AS (
      SELECT employee_id,before_status,row_number() OVER (PARTITION BY employee_id ORDER BY created_at,id) AS ordinal
      FROM events WHERE before_status<>after_status AND (before_status='leave' OR after_status='leave')
    ) SELECT employee_id AS employeeId,before_status AS employmentStatus FROM transitions WHERE ordinal=1`)
    .bind(scope.accountGroupId, since, now.toISOString(), JSON.stringify(visible.map(employee => employee.id)))
    .all<{ employeeId: string; employmentStatus: string }>();
  const previousStatus = new Map(results.map(row => [row.employeeId, row.employmentStatus]));
  const isWorking = (status: string) => status === "active" || status === "probation";
  const currentArchive = visible.filter(employee => employee.status === "active");
  const active = currentArchive.filter(employee => isWorking(employee.employmentStatus)).length;
  const opening = currentArchive.filter(employee => (!employee.hireDate || employee.hireDate < firstDay)
    && isWorking(previousStatus.get(employee.id) ?? employee.employmentStatus)).length;
  return { active, monthNetChange: active - opening, activeShare: currentArchive.length ? Math.round(100 * active / currentArchive.length) : undefined };
}

const liveRecruitmentApplications = `FROM recruitment_applications a
  JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
  JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
  WHERE a.account_group_id=?1 AND a.deleted_at='' AND a.status='active'
    AND a.current_stage NOT IN ('rejected','withdrawn','talent_pool','hired')
    AND NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives z WHERE z.account_group_id=a.account_group_id
      AND z.application_id=a.id AND z.status='active')`;

async function readRecruitment({ session }: TodaySummaryContext, mode: OrganizationScope) {
  const [{ env }, { requireTenantScope }, { resolveRecruitmentScope }, { departmentWorkspaceRead }, { supersededScreeningCards }] = await Promise.all([
    import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./recruitment/policy"),
    import("./recruitment/departmentWorkspace"), import("./recruitment/identicalResumeApplication"),
  ]);
  const group = requireTenantScope(session).accountGroupId;
  const scope = await resolveRecruitmentScope(env.DB, session);
  const { read } = await departmentWorkspaceRead(env.DB, group, mode === "managed-departments" ? { ...scope, elevated: false } : scope);
  const [positions, applications] = await Promise.all([
    read(`SELECT count(*) FILTER (WHERE p.authorized_headcount>p.filled_headcount) AS open,
      sum(p.authorized_headcount) AS planned,sum(p.filled_headcount) AS filled FROM recruitment_positions p
      WHERE p.account_group_id=?1 AND p.deleted_at='' AND p.status='active'`,
    "EXISTS(SELECT 1 FROM units u WHERE u.center=p.business_unit AND u.department=p.department)", ""),
    read(`SELECT a.id,a.candidate_id ${liveRecruitmentApplications}`,
      "EXISTS(SELECT 1 FROM units u WHERE u.center=r.business_unit AND u.department=r.department)", ""),
  ]);
  const duplicates = await supersededScreeningCards(env.DB, group, applications.results.map(row => String(row.id)));
  const candidates = new Set(applications.results.filter(row => !duplicates.has(String(row.id))).map(row => row.candidate_id));
  const { open, filled, planned } = positions.results[0];
  return { positions: Number(open), candidates: candidates.size, fillRate: planned ? Math.min(100, Math.round(100 * Number(filled) / Number(planned))) : undefined };
}

export async function getTodayInterviews(manifest: AccessManifest, { session, now }: TodaySummaryContext) {
  const { recruitment, assigned } = summaryScopes(manifest);
  if (!recruitment && !assigned.work && !assigned.interviews) return null;
  const [{ env }, { requireTenantScope }, { resolveRecruitmentScope }, { departmentWorkspaceRead }] = await Promise.all([
    import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./recruitment/policy"),
    import("./recruitment/departmentWorkspace"),
  ]);
  const { accountGroupId } = requireTenantScope(session);
  const scope = await resolveRecruitmentScope(env.DB, session);
  const { read } = await departmentWorkspaceRead(env.DB, accountGroupId, scope);
  const today = businessDate(now);
  // Include neighboring dates before converting offset timestamps to Beijing time.
  const { results } = await read(`SELECT i.id,i.application_id,i.scheduled_at,i.title,i.status,c.name AS candidate,r.title AS job
    FROM recruitment_interviews i
    JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE i.account_group_id=?1 AND i.status IN ('scheduled','completed') AND length(trim(i.scheduled_at))>10
      AND substr(i.scheduled_at,1,10) BETWEEN ? AND ?`,
    "i.id IN (SELECT id FROM visible_rounds)", "", [offsetDay(today, -1), offsetDay(today, 1)]);
  return results.flatMap(row => {
    const at = timestampMs(String(row.scheduled_at));
    if (!Number.isFinite(at) || businessDate(new Date(at)) !== today) return [];
    return [{
      id: String(row.id), applicationId: String(row.application_id), at, status: String(row.status),
      candidate: String(row.candidate), round: String(row.title), job: String(row.job),
    }];
  }).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

async function readAssignedRecruitment({ session }: TodaySummaryContext, { work, interviews }: AssignedRecruitment) {
  const [{ env }, { requireTenantScope }, { resolveRecruitmentScope, interviewActorRefs }] = await Promise.all([
    import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./recruitment/policy"),
  ]);
  const tenant = requireTenantScope(session);
  const group = tenant.accountGroupId;
  const scope = await resolveRecruitmentScope(env.DB, session);
  const assigned = work ? [...scope.assignedRequisitionIds, ...scope.participantRequisitionIds] : [];
  const refs = interviewActorRefs(session.username,scope.interviewerAliases);
  const count = await env.DB.prepare(`WITH pipeline AS (
      SELECT a.id,a.requisition_id ${liveRecruitmentApplications}
    ), my_rounds AS (
      SELECT i.id,i.application_id FROM recruitment_interviews i
      JOIN pipeline a ON a.id=i.application_id WHERE i.account_group_id=?1
        AND i.status IN ('scheduled','completed')
        AND ?4=1 AND EXISTS(SELECT 1 FROM json_each(i.interviewer_usernames) n WHERE lower(n.value) IN (SELECT value FROM json_each(?3)))
        AND (i.status='scheduled' OR NOT EXISTS(
          SELECT 1 FROM recruitment_interview_feedback f WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id
            AND f.status='submitted' AND lower(f.reviewer_username) IN (SELECT value FROM json_each(?3))))
    ) SELECT (SELECT count(*) FROM my_rounds) + (SELECT count(*) FROM pipeline p
      WHERE p.requisition_id IN (SELECT value FROM json_each(?2))
        AND NOT EXISTS(SELECT 1 FROM my_rounds i WHERE i.application_id=p.id)) AS total`)
    .bind(group,JSON.stringify(assigned),JSON.stringify(refs),Number(interviews)).first<number>("total");
  return count ?? 0;
}

async function readQualification({ session }: TodaySummaryContext, mode: OrganizationScope) {
  const [{ env }, { requireTenantScope, revalidateTenantScope }, { tenantMutationGuard }] = await Promise.all([
    import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./tenantScope"),
  ]);
  const scope = await revalidateTenantScope(env.DB, requireTenantScope(session));
  const guard = tenantMutationGuard(scope);
  const department = mode === "managed-departments" ? `AND EXISTS(
    SELECT 1 FROM employee_manager_scopes m JOIN forge_organization_options c
      ON c.account_group_id=m.account_group_id AND c.id=m.center_id AND c.kind='center' AND c.status='active'
      JOIN forge_organization_options d ON d.account_group_id=m.account_group_id AND d.id=m.department_id AND d.center_id=c.id
        AND d.kind='department' AND d.status='active'
      WHERE m.account_group_id=?1 AND m.user_id=? AND m.status='active'
        AND m.center_id=s.center_id AND m.department_id=s.department_id)` : "";
  const departmentBindings = mode === "managed-departments" ? [scope.actorUserId] : [];
  const { results } = await env.DB.prepare(`WITH standards(id,org_position_id,center_id,department_id,status) AS (
      SELECT id,org_position_id,center_id,department_id,status FROM role_standards WHERE account_group_id=?1
      UNION ALL
      SELECT json_extract(item.value,'$.id'),json_extract(item.value,'$.positionId'),json_extract(item.value,'$.centerId'),
        json_extract(item.value,'$.departmentId'),json_extract(item.value,'$.status')
      FROM qualification_workspaces w,json_each(w.payload,'$.standards') item
      WHERE w.account_group_id=?1 AND w.username=?2
        AND NOT EXISTS(SELECT 1 FROM role_standards r WHERE r.account_group_id=?1 AND r.id=json_extract(item.value,'$.id'))
    ) SELECT DISTINCT s.id,s.org_position_id positionId,s.status FROM standards s
      WHERE s.status='published' ${department} AND (${guard.sql})`)
    .bind(scope.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY, ...departmentBindings, ...guard.bindings).all<SummaryStandard>();
  return results;
}

async function readAssignments(manifest: AccessManifest, session: AuthenticatedUser, completedSince: string) {
  const approvalKinds: ApprovalTargetKind[] = [];
  if (canRead(manifest, "projects")) approvalKinds.push("project", "deliverable");
  if (canRead(manifest, "knowledge")) approvalKinds.push("knowledge");
  if (canRead(manifest, "recruitment")) approvalKinds.push("recruitment-offer");
  const { listTodayWorkItems } = await import("./operationReadModels");
  return listTodayWorkItems(session, completedSince, { projects: canRead(manifest, "projects"), approvalKinds });
}

export async function getDueAssignments(manifest: AccessManifest, { session, now }: TodaySummaryContext) {
  if (!canRead(manifest, "operations")) throw expectedHttpError("access_denied");
  const work = await readAssignments(manifest, session, now.toISOString());
  const today = todayWorkDay(now);
  const username = session.username.toLowerCase();
  return sortedAssignments(work.filter(item => item.assignedTo.toLowerCase() === username), now, "pending")
    .flatMap(({ id, title, deadline, dueAt }) => {
      if (deadline.at === null || (!deadline.overdue && deadline.day !== today)) return [];
      const label = deadline.day !== today ? deadline.label : dueAt === today ? "今天" : businessClock(deadline.at);
      return [{ id, title, overdue: deadline.overdue, label }];
    });
}

export function getTodaySummary(manifest: AccessManifest, context: TodaySummaryContext) {
  return buildTodaySummary(manifest, context, {
    workItems: ({ session }, weekStart) => readAssignments(manifest, session, weekStart),
    projects: async ({ session }) => {
      const { listReadableProjectHubs } = await import("./projectHubs");
      return listReadableProjectHubs(session.username, session.role, session.accountGroup);
    },
    knowledge: async ({ session }) => {
      const { listKnowledgeItemsForRole } = await import("./knowledgeLibrary");
      return listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup, username: session.username });
    },
    employees: readEmployees,
    probation: async ({ session }, mode) => {
      const [{ env }, { requireTenantScope }, { countActiveProbationEmployees }] = await Promise.all([
        import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./probation/reads"),
      ]);
      return countActiveProbationEmployees(env.DB, requireTenantScope(session), mode === "managed-departments" ? "department" : "hr");
    },
    recruitment: readRecruitment,
    assignedRecruitment: readAssignedRecruitment,
    qualification: readQualification,
    keyRoles: async ({ session }) => {
      const [{ env }, { requireTenantScope }, { listMapRoles }] = await Promise.all([
        import("cloudflare:workers"), import("../app/auth/accountGroupContext"), import("./talentMap/roles"),
      ]);
      const roles = await listMapRoles(env.DB, requireTenantScope(session));
      return roles.filter(role => role.internal).map(role => ({ orgPositionId: role.orgPositionId, standardId: role.qualificationStandard?.id }));
    },
  });
}
