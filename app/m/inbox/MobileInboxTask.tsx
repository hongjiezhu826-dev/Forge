"use client";

import { displayWorkTitle } from "../../../lib/recordTitle";
import { CalendarDays, Check, ChevronRight, FolderKanban, Tag, UserRound } from "lucide-react";
import { useContext } from "react";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { ASSESSMENT_PATH, ASSESSMENT_SOURCE } from "../../../lib/operations/workItemPolicy";
import { Button, ButtonLink } from "../../components/ui/Button";
import { ReadableText } from "../../components/ui/ReadableText";
import { MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { SwipeActionRow } from "../../components/ui/mobile/SwipeActionRow";
import { safeBusinessReturnPath } from "../../login/returnTo";
import { inboxStatusLabels } from "../../operations/inboxFilters";
import { workItemSourceLabel } from "../../operations/workItemSourceLabel";
import { taskDeadline } from "../../projects/taskDeadline";
import { TaskControlsContext } from "../../today/CompleteWorkItem";
import { workSourceHref } from "../today/workSourceHref";

export type WorkItemRow = {
  id: string;
  version: number;
  title: string;
  detail: string;
  status: "pending" | "snoozed" | "completed";
  sourceType: string;
  dueAt: string;
  projectId: string;
  assignedTo: string;
  createdBy: string;
  metadata?: { originPath?: string };
  canCompleteHere: number;
};

function taskSource(item: WorkItemRow, secondary: boolean) {
  const assessment = item.sourceType === ASSESSMENT_SOURCE;
  const approval = item.sourceType === "approval";
  const origin = safeBusinessReturnPath(item.metadata?.originPath ?? "");
  const href = assessment
    ? (origin && origin !== "/" ? origin : ASSESSMENT_PATH)
    : approval
      ? "/m/inbox?section=approvals"
      : origin !== "/" && workSourceHref(origin, false);
  if (!href) return null;
  const label = assessment ? (item.status === "completed" ? "测评记录" : "开始测评") : approval ? "查看审批" : "查看关联业务";
  return <ButtonLink variant={secondary ? "secondary" : "primary"} href={href}>{label}</ButtonLink>;
}

export function WorkDeadline({ item }: { item: { status: string; dueAt?: string } }) {
  const due = taskDeadline(item.dueAt, item.status);
  return <span className="m-inbox-deadline">
    {due.at === null ? due.label : <time dateTime={item.dueAt}>{due.label}</time>}
    {due.overdue && <ToneBadge tone="warning">已逾期</ToneBadge>}
  </span>;
}

export function MobileInboxTask({ item, showSnoozed, selected, detailOnly, assignee, project, onOpen, onClose }: {
  item: WorkItemRow;
  showSnoozed: boolean;
  selected: boolean;
  detailOnly: boolean;
  assignee: string;
  project?: string;
  onOpen: () => void;
  onClose: () => void;
}) {
  const controls = useContext(TaskControlsContext);
  const source = selected && taskSource(item, Boolean(controls));
  const summary = <MobileRowButton className="m-inbox-row__main" aria-haspopup="dialog"
    aria-label={"查看待办 " + displayWorkTitle(item.title)} data-task-id={item.id} onClick={onOpen} disabled={controls?.busy}
    aria-describedby={"inbox-date-" + item.id}>
    <strong className="m-inbox-row__title">{displayWorkTitle(item.title)}</strong>
    <span className="m-inbox-task-info" id={"inbox-date-" + item.id}>
      {showSnoozed && item.status === "snoozed" && <ToneBadge>已延后</ToneBadge>}
      <WorkDeadline item={item} />
    </span>
  </MobileRowButton>;
  return <>
    {!detailOnly && (controls ? <SwipeActionRow itemLabel={displayWorkTitle(item.title)} disabled={controls.blocked} actions={[
      { id: "done", label: "完成", tone: "brand", onTrigger: controls.complete },
      { id: "edit", label: "编辑", tone: "neutral", onTrigger: controls.edit },
    ]}>
      <div className="m-inbox-row m-inbox-task-row" data-done={controls.done || undefined} aria-busy={controls.busy}>
        {controls.checkbox}
        {summary}
        {controls.menu}
        {!selected && controls.notice}
      </div>
    </SwipeActionRow> : <div className="m-inbox-row m-inbox-view-row">
      {summary}<ChevronRight size={16} aria-hidden="true" />
    </div>)}
    <MobileSheet open={selected} title="待办详情" onClose={() => { if (!controls?.busy) onClose(); }}
      footer={controls || source ? <div className="m-inbox-task-actions">
        {controls?.notice}
        {source}
        {controls && <Button variant="primary" icon={<Check size={16} />} disabled={controls.blocked}
          loading={controls.busy} onClick={() => void controls.complete()}>标记完成</Button>}
      </div> : null}>
      <div className="m-inbox-record" data-inbox-detail={item.id} aria-busy={controls?.busy}>
        <div className="m-inbox-record-title">
          <h3>{displayWorkTitle(item.title)}</h3>
          <ToneBadge tone={item.status === "completed" ? "success" : "neutral"}>{inboxStatusLabels[item.status]}</ToneBadge>
        </div>
        {item.detail && <ReadableText text={item.detail} steps />}
        <dl className="m-inbox-facts">
          <div><dt><UserRound aria-hidden="true" />负责人</dt><dd>{assignee}</dd></div>
          {project && <div><dt><FolderKanban aria-hidden="true" />所属项目</dt><dd>{project}</dd></div>}
          <div><dt><CalendarDays aria-hidden="true" />{item.status === "snoozed" ? "延后至" : "截止时间"}</dt><dd><WorkDeadline item={item} /></dd></div>
          <div><dt><Tag aria-hidden="true" />来源</dt><dd>{workItemSourceLabel(item.sourceType)}</dd></div>
        </dl>
      </div>
    </MobileSheet>
  </>;
}
