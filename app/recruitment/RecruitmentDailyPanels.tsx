import { ArrowUpRight, CalendarDays, ChevronRight } from "lucide-react";
import { Button } from "../components/ui/Button";
import { StatusTag } from "../components/ui/StatusTag";
import { beijingDate } from "./applicationNextAction";
import { needsApplicants, type PositionActivity } from "./positionActivity";
import type { RecruitmentApplication, RecruitmentInterview, RecruitmentWorkspace } from "./recruitmentTypes";

const clock = new Intl.DateTimeFormat("zh-CN", {timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
const day = new Intl.DateTimeFormat("zh-CN", {timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit"});
const weekday = new Intl.DateTimeFormat("zh-CN", {timeZone: "Asia/Shanghai", weekday: "long"});

export function DailyInterviews({ workspace, at, timestamp, onRound, onAll, positionFor }: {
  positionFor: (application: RecruitmentApplication) => string;
  workspace: RecruitmentWorkspace;
  at: number;
  timestamp: (value: string | undefined) => number;
  onRound: (item: RecruitmentInterview) => void;
  onAll: () => void;
}) {
  const today = beijingDate(at);
  const applications = new Map(workspace.applications.map(item => [item.id, item]));
  const candidates = new Map(workspace.candidates.map(item => [item.id, item.name]));
  const rounds = workspace.interviews.map(item => ({ item, time: timestamp(item.scheduledAt) }))
    .filter(({item, time}) => item.status !== "cancelled" && beijingDate(time) === today && applications.has(item.applicationId))
    .sort((a,b) => a.time - b.time || a.item.id.localeCompare(b.item.id));
  return <section className="rw-panel rw-agenda" aria-label="今日安排">
    <header className="rw-panel-title"><h3>今日安排</h3><Button size="small" variant="quiet" onClick={onAll}>面试管理<ArrowUpRight size={14} aria-hidden="true" /></Button></header>
    {rounds.length > 0 && <div className="rw-agenda-date"><time dateTime={today}>{day.format(at)}</time><span>{weekday.format(at)} · {rounds.length} 场面试</span></div>}
    {rounds.length ? <ol>{rounds.map(({item, time}) => {
      const application = applications.get(item.applicationId)!;
      const ongoing = item.status === "scheduled" && at >= time && at < time + item.durationMinutes * 60_000;
      return <li key={item.id} data-current={ongoing || undefined}><button type="button" onClick={() => onRound(item)}>
        <time dateTime={item.scheduledAt}>{clock.format(time)}</time>
        <span><b>{candidates.get(application.candidateId) || "候选人待确认"} · {item.roundName || "面试"}</b>
          <small title={positionFor(application)}>{positionFor(application)}</small>
          <small>{item.durationMinutes} 分钟{item.meetingUrl && " · 线上面试"}</small>
        {(ongoing || item.status === "completed") && <StatusTag status={ongoing ? "info" : "success"}>{ongoing ? "进行中" : "已完成"}</StatusTag>}</span>
      </button></li>;
    })}</ol> : <div className="rw-agenda-empty"><CalendarDays size={22} aria-hidden="true" /><p>今天没有已排期的面试</p></div>}
  </section>;
}

export function PositionActivitySummary({rows, onOpen, onAll}: {
  rows: PositionActivity[];
  onOpen: (id: string) => void;
  onAll: () => void;
}) {
  const open = rows.filter(row => row.position.status === "active").sort((a,b) =>
    Number(needsApplicants(b)) - Number(needsApplicants(a)) || b.position.availableHeadcount - a.position.availableHeadcount
    || b.active - a.active || a.position.title.localeCompare(b.position.title, "zh-CN"));
  return <section className="rw-panel rw-position-summary" aria-label="岗位健康度">
    <header className="rw-panel-title"><h3>岗位健康度</h3><Button variant="quiet" size="small" onClick={onAll}>查看岗位<ArrowUpRight size={14} aria-hidden="true" /></Button></header>
    {open.length ? <ul>{open.slice(0, 4).map(row => <li key={row.position.id}><button type="button" onClick={() => onOpen(row.position.id)}>
      <span><b title={row.position.title}>{row.position.title}</b><small>{[row.position.department, "空缺 " + row.position.availableHeadcount + " 人", "活跃申请 " + row.active + " 份"].filter(Boolean).join(" · ")}</small></span>
      {needsApplicants(row) ? <StatusTag status="warning">开放中 · 待补人选</StatusTag> : <ChevronRight size={16} aria-hidden="true" />}
    </button></li>)}</ul> : <p className="rw-empty-copy">当前没有开放中的岗位。</p>}
  </section>;
}
