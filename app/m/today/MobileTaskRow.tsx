"use client";

import { displayWorkTitle } from "../../../lib/recordTitle";
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronRight } from "lucide-react";
import { useContext } from "react";
import { WorkItemControls, TaskControlsContext } from "../../today/CompleteWorkItem";
import { Button, ButtonLink } from "../../components/ui/Button";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { SwipeActionRow } from "../../components/ui/mobile/SwipeActionRow";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { ReadableText } from "../../components/ui/ReadableText";
import { businessClock } from "../../projects/taskDeadline";
import type { MobileWorkData } from "./workData";

type Task = MobileWorkData["tasks"][number];

type TaskRowProps = {
  task: Task;
  today: string;
  selected: boolean;
  onOpen: () => void;
  onClose: () => void;
  onFeedback: (message: string) => void;
  detailOnly?: boolean;
};

export function MobileTaskRow(props: TaskRowProps) {
  const { task } = props;
  const row = <TaskContent {...props} />;
  return task.access ? <WorkItemControls key={task.version} item={task} {...task.access}
    mobileFeedback={props.onFeedback}>{row}</WorkItemControls> : row;
}

function TaskContent({ task, today, selected, onOpen, onClose, detailOnly }: TaskRowProps) {
  const controls = useContext(TaskControlsContext);
  const when = task.day === today ? (task.at === null ? "今天" : "今天 " + businessClock(task.at)) : task.due;
  const label = task.approval ? "查看审批" : "查看关联业务";

  const summary = <MobileRowButton className="m-work-row m-work-task" aria-haspopup="dialog"
    aria-label={"查看待办 " + displayWorkTitle(task.title)} data-task-id={task.id} onClick={onOpen} disabled={controls?.busy}>
    {!controls && <ArrowUpRight size={16} aria-hidden="true" />}
    <span className="m-work-copy">
      <strong>{displayWorkTitle(task.title)}</strong>
      <small className="m-work-subtitle">
        <span>{task.subtitle}</span>
        <span data-overdue={task.overdue || undefined}>{task.overdue ? "已逾期" : when}</span>
      </small>
    </span>
    {!controls && <ChevronRight size={16} aria-hidden="true" />}
  </MobileRowButton>;

  const detail = <MobileSheet open={selected} title={task.approval ? "审批事项" : "待办详情"}
    onClose={() => { if (!controls?.busy) onClose(); }}
    footer={(controls || task.href) && <div className="m-work-task-actions">
      {controls?.notice}
      {task.href && <ButtonLink href={task.href} variant={controls ? "secondary" : "primary"}>
        {label}<ArrowRight size={15} aria-hidden="true" />
      </ButtonLink>}
      {controls && <Button variant="primary" icon={<Check size={16} />} disabled={controls.blocked} loading={controls.busy}
        onClick={() => void controls.complete()}>标记完成</Button>}
    </div>}>
    <div className="m-work-sheet">
      <header className="m-work-task-heading"><h3>{displayWorkTitle(task.title)}</h3><p>{task.subtitle}</p></header>
      <div className="m-work-task-due">
        <CalendarDays size={16} aria-hidden="true" />
        <span>{task.due}{task.day && " 截止"}</span>
        {task.overdue && <ToneBadge tone="warning">已逾期</ToneBadge>}
      </div>
      {task.detail && <ReadableText text={task.detail} steps />}
    </div>
  </MobileSheet>;

  return <>
    {!detailOnly && (controls ? <SwipeActionRow itemLabel={displayWorkTitle(task.title)} disabled={controls.blocked} actions={[
      { id: "complete", label: "完成", tone: "brand", onTrigger: controls.complete },
      { id: "edit", label: "编辑", tone: "neutral", onTrigger: controls.edit },
    ]}>
      <div className="m-work-task-line" data-done={controls.done || undefined} aria-busy={controls.busy}>
        {controls.checkbox}
        {summary}
        {controls.menu}
        {!selected && controls.notice}
      </div>
    </SwipeActionRow> : <div className="m-work-source-task">{summary}</div>)}
    {detail}
  </>;
}
