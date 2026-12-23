import { displayWorkTitle } from "../../lib/recordTitle";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowRight, ArrowUpRight, CalendarDays, Clock3, CircleAlert, CircleCheck, CircleDashed, CircleDot, ChevronRight, FolderKanban } from "lucide-react";

import { todayTaskAccess } from "./todayTaskAccess";
import { requireSingleUser } from "../auth/singleUserAuth";
import { resolveAccessManifest } from "../auth/accessManifest";
import { canUseQualificationReviews } from "../auth/qualificationFormalReview";
import { canEnter, type AccessManifest } from "../auth/accessTypes";
import MotionLink from "../components/ui/MotionLink";
import { ButtonLink } from "../components/ui/Button";
import { PermissionState } from "../components/access/AccessState";
import { EmptyState } from "../components/ui/EmptyState";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SectionHeader } from "../components/ui/SectionHeader";
import { ToneCard } from "../../vendor/tone/ui/card";
import { ToneTooltip } from "../../vendor/tone/ui/tooltip";
import { ToneProgress } from "../../vendor/tone/ui/progress";
import { ToneBadge } from "../../vendor/tone/ui/badge";
import { TodayAgenda, type AgendaEntry } from "./TodayAgenda";
import { ReadableText } from "../components/ui/ReadableText";
import { StatusTag } from "../components/ui/StatusTag";
import { safeBusinessReturnPath } from "../login/returnTo";
import { ProbationWorkItems } from "../operations/ProbationWorkItems";
import { workItemSourceLabel } from "../operations/workItemSourceLabel";
import { CreateWorkItemButton } from "../operations/CreateWorkItemButton";
import { CompleteWorkItem } from "./CompleteWorkItem";
import { TodayKpiMotionCard, TodayProjectMotionCard } from "./TodayMotionCards";
import { TodayKnowledge } from "./TodayKnowledge";
import { TodayQueue } from "./TodayQueue";
import { TodayPreviewLink } from "./TodayPreviewLink";
import { projectRoleLabels, type ProjectHub } from "../projects/projectHubTypes";
import { businessClock, businessDateLabel } from "../projects/taskDeadline";
import { summarizeProjectProgress } from "../../lib/projects/projectProgress";
import { getTodayInterviews, getTodaySummary, TODAY_TIME_ZONE, type TodayKpi, type TodayWorkItem } from "../../db/todaySummary";
import {
  DEPARTMENT_REVIEW_SOURCE,
  ASSESSMENT_SOURCE,
  isOfferDeliveryWorkItem,
  OFFER_APPROVAL_SOURCE,
  OFFER_REVISION_SOURCE,
  OFFER_SEND_SOURCE,
} from "../../lib/operations/workItemPolicy";
import "./today.css";

export const dynamic = "force-dynamic";

const title = "我的工作台｜FORGE HR OS";
const description = "按优先级聚合待办、项目与当前工作资料。";
const myPendingHref = "/inbox?owner=assigned&status=pending";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, images: [] },
  twitter: { title, description, images: [] },
};

const projectStatusLabels: Record<ProjectHub["status"], string> = {
  framing: "界定问题", validating: "验证判断", executing: "推进执行", reviewing: "等待复盘", closed: "已经收口",
};
const actionStatusLabels = { todo: "待开始", doing: "进行中", blocked: "受阻", done: "已完成" };
const actionStatusIcons = { todo: CircleDashed, doing: CircleDot, blocked: CircleAlert, done: CircleCheck };
const priorityLabels: Record<string, string> = { urgent: "紧急", high: "高优先级", medium: "中优先级", low: "低优先级" };
const reviewTaskLabels = new Map([
  ["qualification_review_assignment", "填写评审意见"],
  ["qualification_review_synthesis", "提交综合建议"],
  ["qualification_review_decision", "确认评审结果"],
]);
const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: TODAY_TIME_ZONE, year: "numeric", month: "long", day: "numeric" });
const weekdayFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: TODAY_TIME_ZONE, weekday: "long" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: TODAY_TIME_ZONE, hour: "2-digit", hourCycle: "h23" });

function nextProjectMove(project: ProjectHub) {
  if (!project.currentJudgment.trim()) return null;
  if (!project.evidence.some(item => item.state === "confirmed")) return "补充已确认事实，或寻找能推翻当前判断的反证。";
  const active = project.actions.find(item => item.status === "doing" || item.status === "blocked") ?? project.actions.find(item => item.status === "todo");
  if (active) return active.status === "blocked" ? `先解除阻塞：${active.task}` : `继续推进：${active.task}`;
  if (!project.verification.reviewDate) return "补充行动、验证信号和复盘日期。";
  return `等待 ${project.verification.reviewDate} 回填结果并决定继续、调整或停止。`;
}

function workSourceAction(item: TodayWorkItem, manifest: AccessManifest, projects: ReadonlyMap<string, ProjectHub>) {
  const origin = item.metadata?.originPath;
  if (typeof origin !== "string") return;
  const href = safeBusinessReturnPath(origin);
  const sourceModule = href.split(/[/?#]/u, 2)[1];
  const { capabilities } = manifest;
  switch (sourceModule) {
    case "profile":
    case "talent-assessment":
      return item.sourceType === ASSESSMENT_SOURCE ? { href, label: "开始测评" } : undefined;
    case "projects":
      return capabilities.projects.canView && item.projectId && projects.has(item.projectId) ? { href, label: "查看项目任务" } : undefined;
    case "messages":
      return { href, label: "查看私信" };
    case "recruitment": {
      const scopes = manifest.scopeSummary.split(", ");
      const isOfferTask = isOfferDeliveryWorkItem(item.sourceType ?? "");
      const allowed = capabilities.recruitment.canView && (scopes.includes("recruitment:all-members") || (isOfferTask && scopes.includes("recruitment:assigned-work")));
      if (!allowed) return undefined;
      const label = item.sourceType === OFFER_APPROVAL_SOURCE
        ? "去审批"
        : item.sourceType === OFFER_SEND_SOURCE
          ? "去发送"
          : item.sourceType === OFFER_REVISION_SOURCE
            ? "修改重提"
            : "查看招聘事项";
      return { href, label };
    }
    case "probation":
      return capabilities.probation.canView ? { href, label: "查看试用事项" } : undefined;
    case "administration":
      return capabilities["accounts.governance"].canView ? { href, label: "查看领用事项" } : undefined;
    case "talent-map":
      return capabilities.talentMap.canView ? { href, label: item.sourceType === DEPARTMENT_REVIEW_SOURCE ? "开始评分" : "查看人才地图" } : undefined;
  }
}

function taskDestination(item: TodayWorkItem, manifest: AccessManifest, projects: ReadonlyMap<string, ProjectHub>,
  canOpenFormalReviews: boolean, pendingHref: string) {
  const inboxHref = `${pendingHref}&focus=${encodeURIComponent(item.id)}`;
  const reviewLabel = canOpenFormalReviews ? reviewTaskLabels.get(item.sourceType ?? "") : undefined;
  const caseId = item.metadata?.caseId;
  const casePath = reviewLabel && typeof caseId === "string" && caseId && caseId.length <= 120
    ? `/qualification/reviews/${encodeURIComponent(caseId)}` : undefined;
  const reviewHref = casePath && safeBusinessReturnPath(casePath) === casePath ? casePath : undefined;
  const source = reviewHref ? { href: reviewHref, label: reviewLabel } : workSourceAction(item, manifest, projects);
  const href = source?.href ?? inboxHref;
  const label = (item.projectId && projects.get(item.projectId)?.name) || workItemSourceLabel(item.sourceType ?? "");
  return { href, label, source, reviewHref };
}

function TodayTask({ item, day, pendingHref, soonThrough, manifest, projects, canOpenFormalReviews }: {
  item: Awaited<ReturnType<typeof getTodaySummary>>["workItems"][number];
  day: string; pendingHref: string; soonThrough: string; manifest: AccessManifest; projects: ReadonlyMap<string, ProjectHub>;
  canOpenFormalReviews: boolean;
}) {
  const { href, label, source, reviewHref } = taskDestination(item, manifest, projects, canOpenFormalReviews, pendingHref);
  const access = todayTaskAccess(item, manifest, item.projectId ? projects.get(item.projectId) : undefined);
  const { deadline } = item;
  const dueToday = deadline.day === day;
  const dueSoon = deadline.day > day && deadline.day <= soonThrough;
  const dueLabel = deadline.overdue ? "已逾期" : dueToday ? "今日截止" : dueSoon ? "即将到期" : "";
  const date = dueToday && deadline.at !== null
    ? item.dueAt === day ? "今天" : "今天 " + businessClock(deadline.at)
    : deadline.label;
  const priority = priorityLabels[item.priority] || "未设优先级";
  const DueIcon = dueToday ? Clock3 : CalendarDays;
  const content = <>
    <MotionLink className="today-task-summary tone-focus" data-task-id={item.id} href={href} aria-label={displayWorkTitle(item.title)} title={item.detail}>
      <strong>{displayWorkTitle(item.title)}</strong>
      <small>{label}
        <span className={item.priority === "urgent" || item.priority === "high" ? "today-task-priority" : "sr-only"}> · {priority}</span>
      </small>
    </MotionLink>
    <div className="today-task-due" data-late={deadline.overdue || undefined}>
      {dueLabel && <span className={deadline.overdue ? "today-task-late" : "sr-only"}>{dueLabel}</span>}
      {deadline.at === null ? <span>{date}</span> : <time title={deadline.label} dateTime={item.dueAt}>
        <DueIcon size={14} aria-hidden="true" />{date}
      </time>}
    </div>
  </>;
  if (!access) return <li className="today-task today-task-linked">
    <ArrowUpRight size={16} aria-hidden="true" className="today-task-link-icon" />
    {content}
    <ButtonLink actionId={source ? `today-open-${item.id}` : undefined} href={href} size="small"
      className="today-task-open" variant={reviewHref || (source && isOfferDeliveryWorkItem(item.sourceType ?? "")) ? "primary" : "quiet"}>
      {source?.label ?? "查看待办"}{source && <ArrowRight size={15} aria-hidden="true" />}
    </ButtonLink>
  </li>;

  return <CompleteWorkItem key={item.version} {...access}
    item={{ id: item.id, title: item.title, version: item.version, assignedTo: item.assignedTo,
      projectId: item.projectId ?? "", dueAt: item.dueAt ?? "", detail: item.detail ?? "" }}>
    {content}
  </CompleteWorkItem>;
}

function TodayProject({ project, index }: { project: ProjectHub; index: number }) {
  const { average, completed, total } = summarizeProjectProgress(project.actions);
  const blocked = project.actions.filter(item => item.status === "blocked").length;
  const firstOwner = project.actions[0]?.owner;
  const sharedOwner = project.actions.every(action => action.owner === firstOwner) ? firstOwner : undefined;
  const move = nextProjectMove(project);
  const detail = <div className="today-project-preview">
    <div className="today-project-context">
      <StatusTag status={blocked ? "warning" : "neutral"}>{projectStatusLabels[project.status]}</StatusTag>
      <span>{projectRoleLabels[project.accessRole]}</span>
    </div>
    {average !== null && <section className="today-progress" data-complete={completed === total}>
      <div className="today-progress-heading">
        <h3>平均任务进度</h3>
        <span>已完成 {completed}/{total} 项</span>
        {blocked > 0 && <StatusTag status="warning">{blocked} 项受阻</StatusTag>}
        {sharedOwner && <span className="today-progress-owner">
          负责人 <PersonAvatar name={sharedOwner} size="sm" /><b>{sharedOwner}</b>
        </span>}
      </div>
      <div className="today-progress-meter">
        <ToneProgress ariaLabel="平均任务进度" value={average} />
        <strong>{average}%</strong>
      </div>
    </section>}
    {project.currentJudgment.trim() && <div className="today-project-notes">
      <section><h3>当前判断</h3><ReadableText text={project.currentJudgment} /></section>
      {move && <section><h3>下一步</h3><ReadableText text={move} /></section>}
    </div>}
    {total > 0 ? <section className="today-actions" data-shared-owner={Boolean(sharedOwner)}>
      <header className="today-actions-heading">
        <h3>行动清单</h3>
        {!sharedOwner && <span>负责人</span>}
        <span>截止日期</span>
      </header>
      <ul role="list" aria-label="行动清单">
        {project.actions.map(action => {
          const Icon = actionStatusIcons[action.status];
          return <li key={action.id} data-state={action.status}>
            <a className="today-action-link" href={`/projects?id=${encodeURIComponent(project.id)}&actionId=${encodeURIComponent(action.id)}`}>
              <Icon className="today-action-marker" size={20} aria-hidden="true" />
              <span className="today-action-task">
                <strong>{displayWorkTitle(action.task)}</strong>
                <span className={action.status === "done" ? "sr-only" : "today-action-state"}>{actionStatusLabels[action.status]}</span>
              </span>
              {!sharedOwner && <span className="today-action-owner"><span className="sr-only">负责人 </span>{action.owner || "待分配"}</span>}
              <span className="today-action-date">{action.dueDate
                ? <time dateTime={action.dueDate}><span>截止 </span>{action.dueDate}</time>
                : "未设截止日"}</span>
              <ChevronRight className="today-action-arrow" size={16} aria-hidden="true" />
            </a>
          </li>;
        })}
      </ul>
    </section> : <EmptyState title="暂无任务" />}
  </div>;
  const next = project.actions.find(item => item.status === "doing" || item.status === "blocked")
    ?? project.actions.find(item => item.status === "todo");
  const footer = total > 0 && <div className="today-project-footer">
    <span>已完成 {completed}/{total} 项</span>
    {next && <ToneTooltip content={displayWorkTitle(next.task)} align="end">
      <MotionLink className="today-project-next tone-focus" data-blocked={next.status === "blocked" || undefined}
        aria-label={(next.status === "blocked" ? "受阻任务" : "下一项任务") + " · " + displayWorkTitle(next.task)}
        href={`/projects?id=${encodeURIComponent(project.id)}&actionId=${encodeURIComponent(next.id)}`}>
        {next.status === "blocked" ? "受阻任务" : "下一项任务"}<ChevronRight size={14} aria-hidden="true" />
      </MotionLink>
    </ToneTooltip>}
  </div>;
  return <TodayProjectMotionCard
    tone={blocked ? "brand" : "success"}
    detailKey={`project:${project.id}`}
    name={project.name}
    titleLink={<TodayPreviewLink href={`/projects?id=${encodeURIComponent(project.id)}`} title={project.name} size="wide" detail={detail}>
      <span>{project.name}</span>
    </TodayPreviewLink>}
    averageProgress={average}
    footer={footer}
    index={index}
  />;
}

export default async function TodayPage({ searchParams }: { searchParams?: Promise<{ create?: string; preview?: string }> } = {}) {
  const params = await searchParams;
  const creatingProject = params?.create === "project";
  const session = await requireSingleUser("/today");
  const manifest = await resolveAccessManifest(session);
  const { capabilities } = manifest;
  if (!capabilities.operations.canView) {
    if (capabilities.recruitment.canView) redirect("/recruitment");
    return <PermissionState reason={capabilities.operations.reason} title="我的工作台" />;
  }
  const showProjects = canEnter(manifest, "projects") && capabilities.projects.canView;
  if (creatingProject && showProjects && capabilities.projects.canCreate) redirect("/projects?create=direct");
  const showOperations = canEnter(manifest, "operations") && capabilities.operations.canView;
  const scopes = new Set(manifest.scopeSummary.split(", "));
  const now = new Date();
  const [summary, interviews] = await Promise.all([
    getTodaySummary(manifest, { session, now }),
    getTodayInterviews(manifest, { session, now }),
  ]);
  const kpiHrefs: Record<TodayKpi["kind"], string | undefined> = {
    employees: "/admin/employees",
    probation: scopes.has("probation:managed-departments") ? "/probation?view=department" : "/probation?view=hr",
    completed: showOperations ? "/inbox?owner=assigned&status=completed&period=week" : undefined,
    recruitment: "/recruitment?view=jobs",
    assignedRecruitment: scopes.has("recruitment:assigned-work") ? "/recruitment?view=applications" : "/recruitment?view=interviews",
    projects: showProjects ? "/projects" : undefined,
    workItems: showOperations ? myPendingHref : undefined,
    qualification: "/qualification?tab=standards",
    knowledge: capabilities.knowledge.canView ? "/knowledge-hub" : undefined,
  };
  const projects = new Map(summary.projects.map(project => [project.id, project]));
  const day = summary.today;
  const hour = Number(hourFormat.format(now));
  const greeting = hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好";
  const { upcomingWeek, snoozedCount, workItems, dueThisWeek, dueTodayItems } = summary;
  const visibleKpis = summary.kpis.filter(kpi => kpiHrefs[kpi.kind] !== undefined);
  const hasTodayFocus = workItems.some(({ deadline }) => deadline.overdue || deadline.day === day);
  const canOpenFormalReviews = capabilities.qualification.canView
    && workItems.some(item => reviewTaskLabels.has(item.sourceType ?? ""))
    && await canUseQualificationReviews(session);

  const entries: AgendaEntry[] = [];
  if (showOperations) {
    for (const item of dueTodayItems) {
      if (item.dueAt === day || item.deadline.at === null) continue;
      const target = taskDestination(item, manifest, projects, canOpenFormalReviews, myPendingHref + "&period=today");
      entries.push({
        key: "task:" + item.id, at: item.deadline.at, title: displayWorkTitle(item.title), href: target.href,
        detail: target.label,
      });
    }
  }
  for (const interview of interviews ?? []) {
    const params = new URLSearchParams({ view: "interviews", applicationId: interview.applicationId, interviewId: interview.id });
    entries.push({
      key: "interview:" + interview.id, at: interview.at,
      title: interview.candidate + " · " + interview.round,
      detail: interview.job + (interview.status === "completed" ? " · 已结束" : ""),
      href: "/recruitment?" + params,
    });
  }
  entries.sort((a, b) => a.at - b.at);

  const visibleProjects = summary.activeProjects.slice(0, 3);
  const selected = params?.preview && summary.activeProjects.find(project =>
    "/projects?id=" + encodeURIComponent(project.id) === params.preview);
  if (selected && !visibleProjects.includes(selected)) visibleProjects[2] = selected;

  const knowledge = capabilities.knowledge.canView && <TodayKnowledge
    items={summary.enabledKnowledge}
    canUpload={capabilities.knowledge.state === "available" && capabilities.knowledge.canCreate}
    tasks={workItems.map(item => item.title)}
    projects={summary.activeProjects.map(project => project.name)}
  />;
  const compactSide = showOperations && showProjects && workItems.length >= 4 && visibleProjects.length < 2 && entries.length < 2;

  function preview(items: typeof workItems, period?: "today" | "week") {
    const pendingHref = period ? myPendingHref + "&period=" + period : myPendingHref;
    return {
      pendingHref,
      total: items.length,
      rows: items.slice(0, 6).map(item => <TodayTask key={item.id} item={item} day={day} pendingHref={pendingHref}
        soonThrough={summary.dueSoonThrough} manifest={manifest} projects={projects}
        canOpenFormalReviews={canOpenFormalReviews} />),
    };
  }

  return <PageShell
    key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId])}
    breadcrumbs={<><span>工作台</span><BreadcrumbSeparator /><span aria-current="page">我的工作台</span></>}
    className="today-page"
    density="comfortable"
    actions={showOperations && capabilities.operations.canCreate && <CreateWorkItemButton />}
    description={<time dateTime={day}>{dateFormat.format(now)} · {weekdayFormat.format(now)}</time>}
    title={<>{greeting}，{session.displayName || session.username}<span className="sr-only"> · 我的工作台</span></>}
  >
    {visibleKpis.length > 0 && <section className="today-kpis" aria-label="工作概览">
      {visibleKpis.map(kpi => <TodayKpiMotionCard key={kpi.kind} kpi={kpi} href={kpiHrefs[kpi.kind]} />)}
    </section>}

    {(showOperations || showProjects || interviews) && <div className="today-board">
      <div className="today-columns" data-project-row={entries.length >= 2 && visibleProjects.length >= 2 || undefined}>
        {showOperations && <TodayQueue
          views={{ all: preview(workItems), today: preview(dueTodayItems, "today"), week: preview(dueThisWeek, "week") }}
          hasTodayFocus={hasTodayFocus} snoozedCount={snoozedCount}
          todayOverdue={dueTodayItems.filter(item => item.deadline.overdue).length}
          weekLabel={summary.weekEnd === day ? "本周最后一天" : "今天至" + businessDateLabel(summary.weekEnd, day)}
          upcoming={upcomingWeek.count > 0 && <span>未来 7 天到期 {upcomingWeek.count} 项<span className="today-queue-dates">（{businessDateLabel(upcomingWeek.start, day)}至{businessDateLabel(upcomingWeek.end, day)}）</span></span>}
        />}
        {(showProjects || interviews || entries.length > 0) && <div className="today-side">
          {(showOperations || interviews) && <TodayAgenda entries={entries} canViewInterviews={interviews !== null} />}
          {showProjects && <ToneCard className="today-panel today-projects" role="region" aria-labelledby="today-project-title">
            <SectionHeader className="today-side-header"
              title={<><span id="today-project-title">推进中项目</span><ToneBadge>{summary.activeProjects.length}</ToneBadge></>}
              actions={<ButtonLink href="/projects" size="small" variant="quiet">项目总览 <ArrowUpRight size={14} aria-hidden="true" /></ButtonLink>} />
            {visibleProjects.length ? <div className="today-project-list">
              {visibleProjects.map((project, index) => <TodayProject key={project.id} project={project} index={index} />)}
            </div> : <EmptyState icon={<FolderKanban size={22} />} title="还没有正在推进的项目" />}
          </ToneCard>}
          {compactSide && knowledge}
        </div>}
      </div>
    </div>}

    {!compactSide && knowledge}
    {capabilities.probation.canView && <ProbationWorkItems compact />}
  </PageShell>;
}
