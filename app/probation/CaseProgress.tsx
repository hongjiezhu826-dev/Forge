import type { ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import type { CaseRights, CaseSummary, ProbationCase, Stage } from "../../lib/probation/types";
import { probationTaskLink } from "../../lib/probation/taskLink";
import { currentStage, localDate, personLabel, stages } from "./shared";

export type CaseTask = NonNullable<CaseSummary["openTasks"]>[number];
export const stageOrder = Object.keys(stages) as (keyof typeof stages)[];
export type GoalIntent = "edit" | "view";
export function goalEntry(row: CaseSummary | ProbationCase, rights: CaseRights): { label:string; intent:GoalIntent; task?:CaseTask } {
  const confirmation=row.openTasks?.find(task=>task.key==="confirm-"+row.pendingVersion);
  const offered=confirmation || ("versions" in row && row.versions.find(v=>v.number===row.pendingVersion)?.status==="offered");
  if (rights.employee && offered && row.pendingVersion) return {label:"确认试用期目标",intent:"view",
    task:confirmation || {key:"confirm-"+row.pendingVersion,title:"确认目标",assigneeId:row.employeeUserId,dueOn:row.checkOn}};
  if(rights.manager && ["goals","tracking"].includes(row.stage) && !offered) return {label:row.activeVersion ? "调整目标" : "填写试用期目标",intent:"edit"};
  return {label:"查看目标",intent:"view"};
}

export function taskAction(key: string, rights: CaseRights) {
  if (key.startsWith("confirm-")) return rights.employee ? "确认目标" : "";
  const actions: Record<string, [keyof CaseRights, string]> = {
    "bind-employee": ["hr", "核对飞书收件人"], goals: ["manager", "填写试用期目标"], progress: ["employee", "填报进展"],
    supplement: ["employee", "补交材料"], verify: ["manager", "验收成果"], start: ["hr", "发起评估"],
    self: ["employee", "填写自评"], manager: ["manager", "填写主管评估"], approve: ["hr", "办理结果"],
    record: ["hr", "办理结果"], receive: ["employee", "确认收悉"], "manual-close": ["hr", "办理结案"],
  };
  const action = actions[key];
  return action && rights[action[0]] ? action[1] : "";
}

export function assignee(row: CaseSummary, id: string) {
  const person = [
    { id: row.employeeUserId, name: row.employeeName }, row.manager, row.hr,
  ].find(person => person && person.id === id);
  return person ? personLabel(person, false) : "待核对";
}

export function shanghaiToday() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
}

export function daysFromToday(date: string, today: string) {
  return (Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000;
}

export function deadlineTone(days: number) {
  return days < 0 ? "overdue" : days <= 7 ? "soon" : undefined;
}

export function TaskDeadline({ task, today, compact = false }: { task: CaseTask; today: string; compact?: boolean }) {
  if (!task.dueOn) return <span className="pb-due" data-tone="pending">{task.key === "bind-employee" ? "待核对本人账号" : "事项日期待定"}</span>;
  const days = daysFromToday(task.dueOn, today);
  if (compact) return <time className="pb-due" dateTime={task.dueOn} title={localDate(task.dueOn)} data-tone={deadlineTone(days)}>
    {days < 0 ? "事项逾期 " + Math.abs(days) + " 天" : days === 0 ? "事项今天截止" :
      "事项截止 " + (task.dueOn.slice(0,4) === today.slice(0,4) ? task.dueOn.slice(5).replace("-", "/") : task.dueOn)}
  </time>;
  return <span className="pb-due" data-tone={deadlineTone(days)}>
    {days < 0 ? "已逾期 " + Math.abs(days) + " 天" : days === 0 ? "今天截止" : "距截止 " + days + " 天"}
    <small><time dateTime={task.dueOn}>{localDate(task.dueOn)}</time></small>
  </span>;
}

export function sortedTasks(row: CaseSummary, today: string) {
  const rank = (task: CaseTask) => !task.dueOn ? 1 : task.dueOn < today ? 0 : 2;
  const tasks=(row.openTasks || []).map(task=>task.key==="approve" ? {...task,key:"record",title:"办理试用期结果",assigneeId:row.hr.id} : task);
  return tasks.sort((a, b) => rank(a) - rank(b) || a.dueOn.localeCompare(b.dueOn));
}

export function detailLink(id: string, query: string, task?: CaseTask, goals?:GoalIntent) {
  const base = task ? probationTaskLink(id, task.key) : "/probation/" + encodeURIComponent(id);
  const [path, target] = base.split("?");
  const params = new URLSearchParams(target);
  if(goals) params.set("tab","goals");
  if(goals==="edit" || task?.key==="goals") params.set("edit","goals");
  for (const [key, value] of new URLSearchParams(query)) {
    if (key !== "employeeId" && !params.has(key)) params.set(key, value);
  }
  return path + (params.size ? "?" + params : "");
}

export type OpenCase = (id: string, task?: CaseTask, goals?:GoalIntent) => void;
export function CaseLink({ id, query, task, goals, onOpen, children, className, label }: {
  id: string; query: string; task?: CaseTask; goals?:GoalIntent; onOpen: OpenCase; children: ReactNode; className?: string; label?: string;
}) {
  return <Link href={detailLink(id, query, task,goals)} prefetch={false} className={className} aria-label={label}
    onClick={event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      onOpen(id, task,goals);
    }}>{children}</Link>;
}
export function GoalLink({row,query,onOpen}: {row:CaseSummary & {rights:CaseRights};query:string;onOpen:OpenCase}) {
  const choice=goalEntry(row,row.rights);
  return <CaseLink id={row.id} query={query} task={choice.task} goals={choice.intent} onOpen={onOpen} className="pb-goal-link"
    label={choice.label+" · "+row.employeeName}>{choice.label}</CaseLink>;
}

export function casePriority(row: CaseSummary, today: string) {
  const tasks = sortedTasks(row, today);
  const overdue = tasks.find(task => task.dueOn && task.dueOn < today);
  if (overdue) return { tone: "high", label: "高风险", note: overdue.title + "已过截止日，请联系" + assignee(row, overdue.assigneeId) + "跟进。" };
  if (row.stage === "archived") return { tone: "ok", label: "已办结", note: "已归档" };
  const missing = [
    (row.goalDelivery === "needs-review" || row.goalDelivery === "unavailable") && "飞书收件人",
    !row.endsOn && "试用到期日期",
    ["goals", "tracking"].includes(row.stage) && !row.checkOn && "阶段回顾日期",
  ].filter(Boolean);
  if (missing.length || tasks.some(task => !task.dueOn)) return {
    tone: "warn", label: "待关注", note: (missing.join("、") || "事项截止日期") + "待核对。",
  };
  const pending = tasks.find(task => ["goals", "self", "manager"].includes(task.key) || task.key.startsWith("confirm-"));
  if (pending) return { tone: "info", label: "待启动", note: "等待" + assignee(row, pending.assigneeId) + pending.title + "。" };
  return { tone: "ok", label: "健康", note: tasks.length ? "当前事项按期办理中。" : "当前没有待办事项。" };
}

export function goalsLabel(row: CaseSummary | ProbationCase) {
  if (!row.activeVersion) return row.pendingVersion ? (row.openTasks?.some(t=>t.key==="goals") ? "草稿" : "待确认") : "待填写";
  const outcome = "versions" in row ? {
    total: row.versions.find(v => v.number === row.activeVersion)?.items.length || 0,
    evaluated: row.review?.judgments.length || 0,
    met: row.review?.judgments.filter(g => g.met).length || 0,
  } : row.outcome;
  if (outcome?.evaluated) return outcome.total + " 项目标，" + outcome.met + " 项达标";
  return outcome?.total ? outcome.total + " 项目标" : "已生效";
}

export function StageTrack({ stage, labelled = false, overdue = false }: { stage: Stage; labelled?: boolean; overdue?: boolean }) {
  const current=currentStage(stage),index = stageOrder.indexOf(current);
  return <ol className={"pb-stage-track" + (labelled ? " pb-stage-track--labelled" : "")} data-overdue={overdue || undefined} aria-label={"阶段进度，当前为" + stages[current]} role="list">
    {stageOrder.map((value, i) => {
      const done = i < index;
      const isCurrent = value === current;
      return <li key={value} aria-current={isCurrent ? "step" : undefined} data-before={done || undefined} data-overdue={isCurrent && overdue ? "true" : undefined}>
        <span className="pb-stage-node" aria-hidden="true">
          {done && <Check size={9} strokeWidth={3} />}
        </span>
        <span className={labelled ? undefined : "sr-only"}>{stages[value]}</span>
      </li>;
    })}
  </ol>;
}
