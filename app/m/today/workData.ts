import "server-only";

import type { AuthenticatedUser } from "../../auth/singleUserAuth";
import { canEnter, type AccessManifest } from "../../auth/accessTypes";
import { businessClock } from "../../projects/taskDeadline";
import { getTodaySummary, TODAY_TIME_ZONE, todayWorkDay, type TodayKpi } from "../../../db/todaySummary";
import { getRecruitmentWorkspace } from "../../../db/recruitmentOperatingSystem";
import type { RecruitmentWorkspace } from "../../recruitment/recruitmentTypes";
import { workItemSourceLabel } from "../../operations/workItemSourceLabel";
import { workSourceHref } from "./workSourceHref";
import { mobileRecruitmentAccess } from "../recruitment/recruitmentRoute";
import { summarizeProjectProgress } from "../../../lib/projects/projectProgress";
import { todayTaskAccess } from "../../today/todayTaskAccess";
import { workRecruitment } from "./workRecruitment";

const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: TODAY_TIME_ZONE, year: "numeric", month: "long", day: "numeric" });
const weekdayFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: TODAY_TIME_ZONE, weekday: "long" });

export async function readMobileWork(session: AuthenticatedUser, manifest: AccessManifest) {
  const now = new Date();
  const { canView, allowed } = mobileRecruitmentAccess(manifest, session.role);
  const [summary, workspace] = await Promise.all([
    getTodaySummary(manifest, { session, now }),
    canView ? getRecruitmentWorkspace(session) : null,
  ]);
  // The repository publishes the same scoped workspace payload as /api/recruitment-os.
  const recruitment = workspace ? workRecruitment(workspace as unknown as RecruitmentWorkspace, now, allowed.includes("jobs")) : null;
  const projects = new Map(summary.projects.map(project => [project.id, project]));
  const { capabilities } = manifest;
  const canViewTasks = canEnter(manifest, "operations") && capabilities.operations.canView && session.role !== "visitor";
  const targets: Partial<Record<TodayKpi["kind"], string | false>> = {
    employees: "/m/org",
    probation: "/m/org?section=probation",
    completed: canViewTasks && "/m/today?section=todo",
    recruitment: allowed.includes("jobs") && "/m/recruitment?tab=jobs",
    assignedRecruitment: canView && (allowed.includes("candidates") ? "/m/recruitment?tab=candidates" : "/m/recruitment?tab=interviews"),
    projects: canEnter(manifest, "projects") && capabilities.projects.canView && "/projects",
    workItems: canViewTasks && "/m/today?section=todo",
    qualification: "/m/org?section=qualification",
    knowledge: capabilities.knowledge.canView && "/knowledge-hub",
  };
  const metrics = summary.kpis.flatMap(kpi => {
    const href = targets[kpi.kind];
    return href ? [{ ...kpi, href }] : [];
  });
  const hour = Number(businessClock(now.getTime()).slice(0, 2));
  const greeting = hour < 12 ? "上午好" : hour < 18 ? "下午好" : "晚上好";
  function task(item: (typeof summary.workItems)[number]) {
    const { deadline } = item;
    const approval = item.sourceType === "approval";
    const project = item.projectId ? projects.get(item.projectId) : undefined;
    return {
      id: item.id, version: item.version, title: item.title, detail: item.detail || "",
      subtitle: project?.name || workItemSourceLabel(item.sourceType ?? ""),
      access: todayTaskAccess(item, manifest, project),
      assignedTo: item.assignedTo, projectId: item.projectId ?? "", dueAt: item.dueAt ?? "",
      day: deadline.day, at: item.dueAt === deadline.day ? null : deadline.at,
      overdue: deadline.overdue, due: deadline.label,
      priority: item.priority,
      href: workSourceHref(item.metadata?.originPath, approval), approval,
    };
  }
  const activeProjects = targets.projects ? summary.activeProjects.map(project => {
    const next = project.actions.find(action => action.status === "doing" || action.status === "blocked")
      ?? project.actions.find(action => action.status === "todo");
    return {
      id: project.id, name: project.name, ...summarizeProjectProgress(project.actions),
      next: next && { id: next.id, task: next.task, blocked: next.status === "blocked" },
    };
  }) : [];
  const employeeKpi = summary.kpis.find(kpi => kpi.kind === "employees");
  return {
    dateLabel: dateFormat.format(now) + " · " + weekdayFormat.format(now), today: summary.today, weekEnd: summary.weekEnd, recruitment, metrics,
    activeProjects,
    tasks: canViewTasks ? summary.workItems.map(task) : [],
    snoozed: canViewTasks ? summary.snoozedWorkItems.map(task) : [],
    heading: greeting + "，" + (session.displayName || session.username),
    canViewTasks, canCreate: canViewTasks && capabilities.operations.canCreate,
    staff: employeeKpi ? { label: employeeKpi.title, value: employeeKpi.value } : null,
    completed: (canViewTasks ? summary.completedWorkItems : []).map(item => ({ id: item.id, title: item.title, day: todayWorkDay(item.completedAt) })).sort((a, b) => b.day.localeCompare(a.day)),
    canViewInbox: canView && allowed.includes("mail"),
    canProcess: manifest.capabilities.operations.canEdit && session.role !== "visitor",
  };
}

export type MobileWorkData = Awaited<ReturnType<typeof readMobileWork>>;
