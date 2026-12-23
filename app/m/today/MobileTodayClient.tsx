"use client";

import { displayWorkTitle } from "../../../lib/recordTitle";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Mail, TextSearch } from "lucide-react";
import Link from "next/link";
import { MobileInboxButton } from "./MobileInboxButton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TaskFocusContext } from "../../today/TodayQueue";
import { MobileAgenda, MobileProjects, MobileProjectDetail, meetingHref } from "./MobileSchedule";
import { MobileTaskRow } from "./MobileTaskRow";
import { Pagination } from "../../components/ui/Pagination";
import { readWorkRoute, workHref, type WorkRoute, type WorkSection } from "./workRoute";
import { shortPositionTitle } from "../../../lib/mobile/recruitmentSelectors";
import { ToneSegmentedControl } from "../../../vendor/tone/ui/segmented-control";
import { Button, ButtonLink } from "../../components/ui/Button";
import { ToneProgress } from "../../../vendor/tone/ui/progress";
import { MobileIconButton, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { ToneCard } from "../../../vendor/tone/ui/card";
import { ToneKpiCard } from "../../../vendor/tone/ui/kpi-card";
import { TonePageHeader } from "../../../vendor/tone/ui/page-header";
import { CreateWorkItemButton } from "../../operations/CreateWorkItemButton";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { SegmentedControl } from "../../components/ui/mobile/SegmentedControl";
import type { MobileWorkData } from "./workData";

type Task = MobileWorkData["tasks"][number];
type Job = NonNullable<MobileWorkData["recruitment"]>["jobs"][number];
const jobHref = (id: string) => `/m/recruitment?tab=candidates&jobId=${encodeURIComponent(id)}`;

type Metric = MobileWorkData["metrics"][number];

function metricTitle(metric: Metric) {
  switch (metric.kind) {
    case "recruitment": return metric.title.split(" / ")[0];
    case "workItems": return "待我处理";
    case "completed": return "已完成待办";
    case "projects": return "推进中项目";
    case "probation": return "试用期员工";
    default: return metric.title;
  }
}

function metricComparison(metric: Metric) {
  switch (metric.kind) {
    case "recruitment": return metric.detail.replace("在流程中", "");
    case "qualification": return "已发布 " + metric.value + " 套";
    case "assignedRecruitment": return "本人受邀参与";
    case "completed": return "本周一至今";
    case "projects": return "我负责或参与";
    case "probation": return "管辖范围内";
    case "knowledge": return "个人与共享资料";
    default: return metric.status;
  }
}

function PositionDetails({ job, source }: { job: Job; source: string }) {
  const change = job.after - job.before;
  const trend = change === 0 ? "持平" : job.before === 0 ? "新增"
    : (change > 0 ? "↑ " : "↓ ") + Math.round(Math.abs(change) / job.before * 100) + "%";
  return <div className="m-work-sheet m-work-job-detail">
    <header className="m-work-task-heading">
      <h3>{job.title}</h3>
      {job.department && <p>{job.department}</p>}
    </header>
    <dl>
      <div><dt>招聘状态</dt><dd>{job.openDays === null ? "开放中" : `开放 ${job.openDays} 天`}</dd></div>
      <div><dt>在途候选人</dt><dd>{job.candidates} 人</dd></div>
      <div><dt>最近面试</dt><dd>{job.lastInterview || "尚无面试"}</dd></div>
    </dl>
    <section className="m-work-mail-stats">
      <h3>{source === "收件日期" ? "邮箱入库简历" : "邮箱来源申请"}</h3>
      <p>按{source}统计</p>
      <div className="m-work-delta m-num">
        <span>上周 <strong>{job.before} 份</strong></span>
        <span>本周 <strong>{job.after} 份</strong></span>
        <ToneBadge tone={change > 0 ? "success" : change < 0 ? "warning" : "neutral"}>{trend}</ToneBadge>
      </div>
    </section>
  </div>;
}

export function MobileTodayClient({ data, initialRoute }: { data: MobileWorkData; initialRoute: WorkRoute }) {
  const [route, setRoute] = useState(initialRoute);
  const { tasks } = data;
  const { section, due: range, status } = route;
  const [feedback, setFeedback] = useState("");
  const feedbackTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(feedbackTimer.current), []);
  function acknowledge(message: string) {
    setFeedback(message);
    window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setFeedback(""), 2400);
  }

  const pendingFocus = useRef<{ id: string; index: number } | null>(null);
  const queue = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function restore() {
      const next = readWorkRoute(new URLSearchParams(window.location.search));
      const scroll = window.history.state?.workScroll;
      setRoute(next);
      if (scroll !== undefined) window.requestAnimationFrame(() => window.scrollTo({ top: scroll, behavior: "instant" }));
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function navigate(next: WorkRoute, push = false) {
    if (push) {
      window.history.replaceState({ ...window.history.state, workScroll: window.scrollY }, "");
      window.history.pushState({ workDetail: Boolean(next.taskId || next.projectId) }, "", workHref(next));
    }
    setRoute(next);
  }

  function setSection(next: WorkSection, keepRange = false, nextStatus: WorkRoute["status"] = "pending") {
    if (next === section && nextStatus === status) return;
    navigate({ section: next, due: keepRange ? range : "all", status: nextStatus, taskId: "", page: 1 }, keepRange || nextStatus !== "pending");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function closeDetail() {
    if (window.history.state?.workDetail) window.history.back();
    else navigate({ ...route, taskId: "", projectId: undefined });
  }

  function openTask(task: Task) {
    navigate({ ...route, taskId: task.id }, true);
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coverageOpen, setCoverageOpen] = useState(false);
  const queueTasks = status === "snoozed" ? data.snoozed : tasks;
  const filtered = queueTasks.filter(task => range === "all" || (range === "today"
    ? task.day === data.today : task.day >= data.today && task.day <= data.weekEnd));
  const selectedTask = queueTasks.find(task => task.id === route.taskId);
  const total = status === "completed" ? data.completed.length : filtered.length;
  const pages = Math.max(1, Math.ceil(total / 6));
  const current = Math.min(pages, route.page);
  if (current !== route.page) setRoute({ ...route, page: current });
  useLayoutEffect(() => {
    const href = workHref(route);
    if (window.location.pathname + window.location.search !== href) {
      window.history.replaceState(window.history.state, "", href);
    }
  }, [route]);
  const start = (current - 1) * 6;
  const visibleTasks = section === "overview" ? filtered.slice(0, 4) :
    section === "todo" && status !== "completed" ? filtered.slice(start, start + 6) : [];
  const filters = <ToneSegmentedControl<"all" | "today" | "week"> className="m-work-filters" ariaLabel="截止范围"
    options={[{ value: "all", label: "全部" }, { value: "today", label: "今天" }, { value: "week", label: "本周" }]}
    value={range} onChange={due => navigate({ ...route, due, page: 1 })} />;

  function rememberTask(id: string) {
    const index = visibleTasks.findIndex(task => task.id === id);
    if (index !== -1) pendingFocus.current = { id, index };
    if (route.taskId === id) closeDetail();
  }

  useLayoutEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    pendingFocus.current = null;
    const rows = [...document.querySelectorAll<HTMLButtonElement>(".m-work-task")];
    const target = rows.find(row => row.dataset.taskId === focus.id) ?? rows[Math.min(focus.index, rows.length - 1)];
    (target ?? document.getElementById("m-work-tasks-title"))?.focus();
  }, [tasks]);

  function taskRow(task: Task, detailOnly = false) {
    return <MobileTaskRow key={task.id} task={task} today={data.today} selected={task.id === route.taskId}
      onOpen={() => openTask(task)} onClose={closeDetail} onFeedback={acknowledge} detailOnly={detailOnly} />;
  }

  function changePage(page: number) {
    navigate({ ...route, page });
    queue.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  const canViewJobs = Boolean(data.recruitment?.canViewJobs);
  const jobs = data.recruitment?.jobs ?? [];
  const schedule = data.recruitment?.schedule ?? [];
  const covered = jobs.filter(job => job.lastInterview);
  const rising = jobs.filter(job => job.after > job.before).length;
  const falling = jobs.filter(job => job.after < job.before).length;
  const [jobId, setJobId] = useState("");
  const selectedJob = jobs.find(job => job.id === jobId);
  const ratio = jobs.length ? Math.round(100 * covered.length / jobs.length) : 0;
  const needle = query.trim().toLowerCase();
  const searchJobs = jobs.filter(job => [job.title, job.department].some(value => value.toLowerCase().includes(needle)));
  const searchTasks = queueTasks.filter(task => task.title.toLowerCase().includes(needle));
  const searchProjects = data.activeProjects.filter(project => project.name.toLowerCase().includes(needle));
  const showSchedule = () => {
    navigate({ section: "schedule", page: 1, status: "pending", due: "all", taskId: "" }, true);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const openProject = (project: MobileWorkData["activeProjects"][number]) => {
    navigate({ ...route, projectId: project.id, taskId: "" }, true);
  };
  const canViewSchedule = data.canViewTasks || Boolean(data.recruitment) || data.activeProjects.length > 0;
  const schedulePanels = <>
    {(data.canViewTasks || data.recruitment) && <MobileAgenda data={data} route={route} openTask={openTask} showSchedule={showSchedule} />}
    <MobileProjects projects={data.activeProjects} openProject={openProject} />
  </>;
  const searchSchedule = schedule.filter(meeting => [meeting.candidate, meeting.job, ...meeting.interviewers].some(value => value.toLowerCase().includes(needle)));

  return <TaskFocusContext.Provider value={rememberTask}>
    <div className="m-work">
      {canViewSchedule && <div className="m-work-views">
        <SegmentedControl<WorkSection> ariaLabel="今日工作分区" value={section} onChange={value => setSection(value)} options={[
          { value: "overview", label: "概览" },
          ...(data.canViewTasks ? [{ value: "todo" as const, label: "待办" }] : []),
          { value: "schedule", label: "日程" },
        ]} />
        <div className="m-work-tools">
          <MobileIconButton aria-label="本页搜索" onClick={() => { setQuery(""); setSearchOpen(true); }}><TextSearch size={19} /></MobileIconButton>
          <MobileInboxButton />
          {data.canCreate && <CreateWorkItemButton iconOnly />}
        </div>
      </div>}
      <div className="m-work-panel" role={canViewSchedule ? "tabpanel" : "region"} aria-label={{ overview: "概览", todo: "待办", schedule: "日程" }[section]}>
        <TonePageHeader className="m-work-header" bordered={false} actions={!canViewSchedule && <MobileInboxButton />}
          title={<>{section === "overview" ? data.heading : section === "todo" ? "待办事项" : "日程安排"}<span className="sr-only"> · 今日工作</span></>}
          meta={<span className="m-work-date">
            <time dateTime={data.today}>{data.dateLabel}</time>
            <span role="status" className="m-work-feedback">{feedback && <><Check size={14} aria-hidden />{feedback}</>}</span>
          </span>} />
        {section === "overview" && <>
          {data.metrics.length > 0 && <section className="m-work-metrics" aria-label="工作概览">
            {data.metrics.map(metric => {
              const local = metric.kind === "workItems" || metric.kind === "completed";
              return <ToneKpiCard key={metric.kind} className="m-work-metric"
                label={metricTitle(metric)}
                value={metric.kind === "workItems" ? tasks.length : metric.value}
                comparison={metricComparison(metric)}
                href={local ? undefined : metric.href}
                onClick={local ? () => setSection("todo", false, metric.kind === "completed" ? "completed" : "pending") : undefined} />;
            })}
          </section>}
          {data.canViewTasks && <ToneCard className="m-work-queue" role="region" aria-labelledby="m-work-tasks-title">
            <header className="m-work-bar">
              <h2 id="m-work-tasks-title" tabIndex={-1}>近期待办<ToneBadge aria-live="polite">{filtered.length}</ToneBadge></h2>
              {filters}
            </header>
            {visibleTasks.length ? visibleTasks.map(task => taskRow(task)) : <p className="m-work-empty">{range === "all" ? "暂无待处理事项。" : "这个时段没有待办。"}</p>}
            <footer className="m-work-foot">
              {filtered.length > 0 && <small><span>已显示 </span>{visibleTasks.length} / {filtered.length} 项</small>}
              <Button className="m-work-link" variant="quiet" size="small" onClick={() => setSection("todo", true)}>
                查看我的待办<ArrowRight size={14} aria-hidden="true" />
              </Button>
            </footer>
          </ToneCard>}
          {schedulePanels}
          {canViewJobs && <ToneCard className="m-work-hiring" role="region" aria-labelledby="m-work-hiring-title">
            <header className="m-work-bar">
              <h2 id="m-work-hiring-title">招聘推进<ToneBadge>{jobs.length}</ToneBadge></h2>
              <Link className="m-work-link tone-focus" href="/m/recruitment?tab=jobs">岗位库<ArrowUpRight size={14} aria-hidden="true" /></Link>
            </header>
            {jobs.length > 0 && <MobileRowButton className="m-work-coverage" onClick={() => setCoverageOpen(true)} aria-label="查看面试推进覆盖率明细">
              <span>面试覆盖率</span>
              <ToneProgress ariaLabel="面试推进覆盖率" value={ratio} size="sm" tone="neutral" />
              <span className="m-num">{ratio}%</span><ChevronRight size={16} />
            </MobileRowButton>}
            {jobs.map(job => <MobileRowButton key={job.id} className="m-work-job m-stagger-item" onClick={() => setJobId(job.id)}
              aria-label={job.title + "，在途 " + job.candidates + " 人，查看岗位进展"} aria-haspopup="dialog">
              <strong title={job.title}>{shortPositionTitle(job.title)}</strong>
              <small>{job.candidates ? job.candidates + " 人在途" : job.openDays === null ? "开放中" : "开放 " + job.openDays + " 天"}</small>
              <ChevronRight size={16} aria-hidden="true" />
            </MobileRowButton>)}
            {!jobs.length && <p className="m-work-empty">当前范围内没有开放岗位。</p>}
            {data.canViewInbox && <Link className="m-work-row m-work-mail tone-focus" href="/m/recruitment?tab=mail"><Mail size={17} /><span className="m-work-copy">简历收件箱</span><ArrowUpRight size={14} /></Link>}
          </ToneCard>}
        </>}
        {section === "todo" && (data.canViewTasks ? <>
          <ToneCard className="m-work-queue" role="region" aria-labelledby="m-work-tasks-title" ref={queue}>
            <header className="m-work-bar">
              <h2 id="m-work-tasks-title" tabIndex={-1}>{{ pending: "待确认", completed: "本周已完成", snoozed: "已延后" }[status]}<ToneBadge aria-live="polite">{total}</ToneBadge></h2>
              {status !== "pending"
                ? <Button size="small" className="m-work-link" variant="quiet" onClick={() => setSection("todo")}>查看待确认<ArrowRight size={14} /></Button>
                : filters}
            </header>
            {status === "completed" ? data.completed.slice(start, start + 6).map(item =>
              <div key={item.id} className="m-work-finished"><Check size={16} /><div><strong>{displayWorkTitle(item.title)}</strong><small>{item.day}</small></div></div>
            ) : visibleTasks.map(task => taskRow(task))}
            {!total && <p className="m-work-empty">{status === "completed" ? "本周暂无已完成事项。" : status === "snoozed" ? "暂无已延后事项。" :
              range === "all" ? "暂无待处理事项。" : "这个时段没有待办。"}</p>}
            {pages > 1 && <Pagination label="待办分页" page={current} pageCount={pages} onPageChange={changePage}
              summary={current + " / " + pages} />}
          </ToneCard>
          {status === "pending" && <ToneCard className="m-work-secondary">
            {data.snoozed.length > 0 && <MobileRowButton className="m-work-row" onClick={() => setSection("todo", false, "snoozed")}>
              <span>已延后</span><small>{data.snoozed.length} 项</small><ChevronRight size={16} />
            </MobileRowButton>}
            <MobileRowButton className="m-work-row" onClick={() => setSection("todo", false, "completed")}>
              <span>本周已完成</span><small>{data.completed.length} 项</small><ChevronRight size={16} />
            </MobileRowButton>
            {data.canProcess && <Link className="m-work-row tone-focus" href="/m/inbox?section=approvals">
              <span>审批中心</span><ArrowUpRight size={16} />
            </Link>}
          </ToneCard>}
        </> : <p className="m-card m-work-empty">当前账号没有待办访问权限。</p>)}
        {section === "schedule" && (canViewSchedule ? schedulePanels : <p className="m-card m-work-empty">当前账号没有日程访问权限。</p>)}
      </div>
    </div>
    <MobileProjectDetail selected={data.activeProjects.find(project => project.id === route.projectId)} closeProject={closeDetail} />
    <MobileSheet open={Boolean(selectedJob)} title="岗位进展" onClose={() => setJobId("")}
      footer={selectedJob && <div className="m-work-job-actions">
        <ButtonLink href={`/m/recruitment?tab=jobs&jobId=${encodeURIComponent(selectedJob.id)}`}>岗位详情</ButtonLink>
        <ButtonLink href={jobHref(selectedJob.id)} variant="primary">查看候选人</ButtonLink>
      </div>}>
      {selectedJob && data.recruitment && <PositionDetails job={selectedJob} source={data.recruitment.mailSource} />}
    </MobileSheet>
    <MobileSheet open={coverageOpen} title="面试推进覆盖率" subtitle="本次开放以来有面试记录的岗位，每岗计一次。" onClose={() => setCoverageOpen(false)}>
      <div className="m-work-sheet"><p>{covered.length} / {jobs.length} 个开放岗位已推进到面试</p>
        {(rising > 0 || falling > 0) && <p>本周简历数量上升 {rising} 岗，下降 {falling} 岗</p>}
        {jobs.map(job => <Link className="m-tile m-work-row" key={job.id} href={jobHref(job.id)}><span className="m-work-result"><strong>{job.title}</strong><small>{job.lastInterview || "尚无面试"}</small></span><ChevronRight size={16} /></Link>)}</div>
    </MobileSheet>
    <MobileSheet open={searchOpen} title="快速搜索" onClose={() => setSearchOpen(false)}>
      <div className="m-work-sheet"><input aria-label="搜索待办、项目、岗位或面试" type="search" placeholder="搜索待办、项目、岗位或面试" value={query} onChange={event => setQuery(event.target.value)} />
        {needle && <>{searchJobs.map(job => <Link className="m-tile m-work-row" key={job.id} href={jobHref(job.id)}><span className="m-work-result"><strong>{job.title}</strong><small>开放岗位</small></span><ChevronRight size={16} /></Link>)}
          {searchSchedule.map(m => <Link className="m-tile m-work-row" key={m.id} href={meetingHref(m.id)}><span className="m-work-result"><strong>{m.candidate} · {m.job}</strong><small>面试</small></span><ChevronRight size={16} /></Link>)}
          {searchTasks.map(task => <MobileRowButton className="m-tile m-work-row" key={task.id} onClick={() => { setSearchOpen(false); openTask(task); }}><span className="m-work-result"><strong>{displayWorkTitle(task.title)}</strong><small>我的待办</small></span><ChevronRight size={16} /></MobileRowButton>)}
          {searchProjects.map(project => <MobileRowButton className="m-tile m-work-row" key={project.id}
            onClick={() => { setSearchOpen(false); openProject(project); }}>
            <span className="m-work-result"><strong>{project.name}</strong><small>推进中项目</small></span><ChevronRight size={16} />
          </MobileRowButton>)}
          {!searchJobs.length && !searchTasks.length && !searchSchedule.length && !searchProjects.length && <p>没有找到匹配的记录。</p>}</>}
      </div>
    </MobileSheet>
    {selectedTask && !visibleTasks.includes(selectedTask) && taskRow(selectedTask, true)}
  </TaskFocusContext.Provider>;
}
