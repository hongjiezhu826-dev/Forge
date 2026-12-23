"use client";

import { ArrowRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { shortPositionTitle } from "../../../lib/mobile/recruitmentSelectors";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { ToneCard } from "../../../vendor/tone/ui/card";
import { ToneProgress } from "../../../vendor/tone/ui/progress";
import { ToneRollingNumber } from "../../../vendor/tone/ui/rolling-number";
import { Button, ButtonLink } from "../../components/ui/Button";
import { MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import MotionLink from "../../components/ui/MotionLink";
import { businessDateLabel } from "../../projects/taskDeadline";
import { Timeline, type AgendaEntry } from "../../today/TodayAgenda";
import type { MobileWorkData } from "./workData";
import { workHref, type WorkRoute } from "./workRoute";

type Meeting = NonNullable<MobileWorkData["recruitment"]>["schedule"][number];
type Project = MobileWorkData["activeProjects"][number];

export const meetingHref = (id: string) => `/m/recruitment?tab=interviews&interviewId=${encodeURIComponent(id)}`;

function event(meeting: Meeting): AgendaEntry {
  return {
    key: "meeting:" + meeting.id,
    at: meeting.timestamp,
    title: meeting.candidate + " · " + meeting.topic,
    detail: (meeting.status === "completed" ? "已结束 · " : "") + shortPositionTitle(meeting.job),
    href: meetingHref(meeting.id),
  };
}

export function MobileAgenda({ data, route, openTask, showSchedule }: {
  data: MobileWorkData;
  route: WorkRoute;
  openTask: (item: MobileWorkData["tasks"][number]) => void;
  showSchedule: () => void;
}) {
  const overview = route.section === "overview";
  const entries: AgendaEntry[] = [];
  for (const task of data.tasks) {
    if (task.day !== data.today || task.at === null) continue;
    entries.push({
      key: "task:" + task.id, at: task.at, title: task.title,
      detail: task.subtitle, href: workHref({ ...route, taskId: task.id }),
      onOpen: () => openTask(task),
    });
  }
  const upcoming = new Map<string, AgendaEntry[]>();
  for (const meeting of data.recruitment?.schedule ?? []) {
    if (meeting.day === data.today) entries.push(event(meeting));
    else if (!overview) {
      const daily = upcoming.get(meeting.day) ?? [];
      daily.push(event(meeting));
      upcoming.set(meeting.day, daily);
    }
  }
  entries.sort((a, b) => a.at - b.at);
  return <>
    <ToneCard className="today-agenda m-work-agenda" role="region" aria-label="今日日程">
      <header className="m-work-bar">
        <h2>{overview ? "今日日程" : "今天"}{entries.length > 0 && <ToneBadge>{entries.length}</ToneBadge>}</h2>
        {overview ? <Button className="m-work-link" variant="quiet" size="small" onClick={showSchedule}>
          全部日程<ArrowRight size={14} aria-hidden />
        </Button> : data.recruitment && <MotionLink className="m-work-link tone-focus" href="/m/recruitment?tab=interviews">
          面试管理<ArrowUpRight size={14} aria-hidden />
        </MotionLink>}
      </header>
      {entries.length > 0 ? <Timeline entries={overview ? entries.slice(0, 3) : entries} /> :
        <p className="m-work-empty">今天暂无安排</p>}
    </ToneCard>
    {upcoming.size > 0 && <ToneCard className="today-agenda m-work-agenda m-work-upcoming" role="region" aria-label="后续面试">
      <header className="m-work-bar"><h2>后续面试</h2></header>
      {Array.from(upcoming, ([day, interviews]) => <section key={day}>
        <h3><time dateTime={day}>{businessDateLabel(day, data.today)}</time></h3>
        <Timeline entries={interviews} />
      </section>)}
    </ToneCard>}
  </>;
}

function meter(project: Project) {
  return project.average !== null && <ToneProgress value={project.average} size="sm" tone="neutral"
    ariaLabel={project.name + "平均任务进度"} />;
}

export function MobileProjects({ projects, openProject }: {
  projects: Project[];
  openProject: (project: Project) => void;
}) {
  if (!projects.length) return null;
  return <ToneCard className="m-work-projects" role="region" aria-label="推进中项目">
    <header className="m-work-bar">
      <h2>推进中项目<ToneBadge>{projects.length}</ToneBadge></h2>
      <MotionLink className="m-work-link tone-focus" href="/projects">项目总览<ArrowUpRight size={14} aria-hidden /></MotionLink>
    </header>
    {projects.slice(0, 3).map(project => <MobileRowButton key={project.id} className="m-work-project"
      aria-haspopup="dialog" aria-label={`查看项目进展 ${project.name}，${project.average === null ? "暂无任务" : "平均进度 " + project.average + "%"}`} onClick={() => openProject(project)}>
      <span className="m-work-project-name">
        <strong>{project.name}</strong>
        {project.average === null ? <small>暂无任务</small> : <ToneRollingNumber value={project.average} suffix="%" />}
      </span>
      {meter(project)}
    </MobileRowButton>)}
  </ToneCard>;
}

export function MobileProjectDetail({ selected, closeProject }: {
  selected?: Project;
  closeProject: () => void;
}) {
  return <MobileSheet open={Boolean(selected)} title="项目进展" onClose={closeProject}
    footer={selected && <div className="m-work-job-actions">
      <ButtonLink href={"/projects?id=" + encodeURIComponent(selected.id)} variant="primary">查看项目<ArrowRight size={15} aria-hidden /></ButtonLink>
    </div>}>
    {selected && <div className="m-work-sheet m-work-project-detail">
      <header className="m-work-task-heading"><h3>{selected.name}</h3></header>
      {selected.average === null ? <p>暂无任务</p> : <div className="m-work-project-summary">
        <div className="m-work-project-reading">
          <span>已完成 {selected.completed} / {selected.total} 项</span><strong>平均进度 {selected.average}%</strong>
        </div>
        {meter(selected)}
      </div>}
      {selected.next && <MotionLink className="m-work-project-next tone-focus"
        href={`/projects?id=${encodeURIComponent(selected.id)}&actionId=${encodeURIComponent(selected.next.id)}`}>
        <small data-blocked={selected.next.blocked || undefined}>{selected.next.blocked ? "受阻任务" : "下一项任务"}</small>
        <span>{selected.next.task}</span><ChevronRight size={16} aria-hidden />
      </MotionLink>}
    </div>}
  </MobileSheet>;
}
