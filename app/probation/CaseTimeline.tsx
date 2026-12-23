"use client";

import { Check, ChevronDown, ClipboardList, FileText, MessageSquareText, Send, Undo2, type LucideIcon } from "lucide-react";
import type { CaseEvent } from "../../lib/probation/types";
import { ReadableText } from "../components/ui/ReadableText";
import { personLabel, timestamp } from "./shared";
import "./case-timeline.css";

const actions: Record<string, [string, LucideIcon]> = {
  create: ["建立档案", ClipboardList],
  trash: ["删除试用期档案", FileText],
  restore: ["恢复试用期档案", Undo2],
  draft: ["建立目标草稿", FileText],
  edit: ["编辑草稿", FileText],
  issue: ["主管确认并发出", Send],
  confirm: ["员工确认目标", Check],
  return: ["员工提出修改", MessageSquareText],
  withdraw: ["主管撤回目标", Undo2],
  checkin: ["提交进展", Send],
  "checkin-review": ["验收进展", Check],
  start: ["发起期末评估", ClipboardList],
  self: ["提交员工自评", MessageSquareText],
  manager: ["提交主管评估", MessageSquareText],
  "manager-draft": ["保存主管评估草稿", FileText],
  "review-return": ["退回评估补充", Undo2],
  decide: ["历史审批结论", Check],
  record: ["登记档案办理凭据", FileText],
  acknowledge: ["员工确认收悉", Check],
  transfer: ["主管交接", Send],
  "transfer-approver": ["历史审批人交接", Send],
  "manual-close": ["HR 人工结案", Check],
  rebind: ["确认员工本人账号", Check],
  "check-date": ["调整阶段回顾日期", ClipboardList],
};

export function CaseTimeline({ events, caseId }: { events: CaseEvent[]; caseId: string }) {
  if (!events.length) return <p>暂无可查看的办理记录。</p>;
  return <ol className="pb-case-timeline" aria-label="办理时间线" role="list">
    {[...events].reverse().map(event => {
      const [label, Icon] = actions[event.action] ?? [event.action, FileText];
      const checkin = event.action === "checkin" && `/probation/${encodeURIComponent(caseId)}?tab=checkins#checkin-${encodeURIComponent(event.id)}`;
      const heading = <span className="pb-case-timeline__heading">
        <strong>{label}</strong>
        <small><time dateTime={event.at}>{timestamp(event.at)}</time> · {personLabel(event.actor)}</small>
      </span>;
      return <li key={event.id}>
        <span className="pb-case-timeline__node" aria-hidden="true"><Icon size={15} /></span>
        {event.note || checkin ? <details>
          <summary>{heading}<ChevronDown aria-hidden="true" size={15} /></summary>
          {event.note && <ReadableText text={event.note} />}
          {checkin && <a href={checkin}>查看本次提交的成果与验收记录</a>}
        </details> : heading}
      </li>;
    })}
  </ol>;
}
