"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { InboxFilter } from "../../../db/operationInbox";
import { inboxOwners, inboxSortLabel, inboxStatuses, inboxStatusLabels } from "../../operations/inboxFilters";
import { MobileButton, MobileChip, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";

type FilterProps = {
  filter: InboxFilter;
  disabled: boolean;
  onApply: (value: InboxFilter) => void;
};

const all = { label: "全部", value: undefined };
const today = { label: "今日截止", value: "today" } as const;
const periods = {
  open: [all, today, { label: "已逾期", value: "overdue" }],
  pending: [all, today, { label: "本周截止", value: "week" }],
  completed: [all, { label: "本周完成", value: "week" }],
  snoozed: [],
} as const;

export function MobileTaskFilters({ filter, disabled, onApply }: FilterProps) {
  const [draft, setDraft] = useState<InboxFilter | null>(null);
  const { status, owner, period } = filter;
  const summary = inboxOwners.find(item => item.value === owner)!.label + " · " + inboxStatusLabels[status];
  const options = periods[status];

  return <>
    <div className="m-inbox-filter-head">
      <MobileRowButton className="m-inbox-filter-button" aria-label={"筛选待办，" + summary} aria-haspopup="dialog"
        disabled={disabled} onClick={() => setDraft(filter)}>
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>{summary}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </MobileRowButton>
      <span className="m-inbox-order" aria-label={inboxSortLabel(status)} role="note">
        {status === "completed" ? "最近更新" : "截止时间 ↑"}
      </span>
    </div>
    {options.length > 0 && <div className="m-inbox-chips" role="group" aria-label={status === "completed" ? "完成时间筛选" : "截止筛选"}>
      {options.map(({ value, label }) => <MobileChip key={label} active={period === value} disabled={disabled}
        onClick={() => onApply({ ...filter, period: value })}>{label}</MobileChip>)}
    </div>}
    <MobileSheet open={draft !== null} title="筛选待办" onClose={() => setDraft(null)}
      footer={draft && <div className="m-inbox-filter-actions">
        <MobileButton onClick={() => setDraft({ owner: "all", status: "open" })}>重置</MobileButton>
        <MobileButton variant="brand" onClick={() => {
          onApply(draft);
          setDraft(null);
        }}>应用筛选</MobileButton>
      </div>}>
      {draft && <div className="m-inbox-filter-body">
        <div role="group" aria-labelledby="inbox-owner-title">
          <h3 id="inbox-owner-title">待办范围</h3>
          <div className="m-inbox-owner-options">
            {inboxOwners.map(({ label, value }) => <MobileChip key={value} active={draft.owner === value}
              onClick={() => setDraft({ ...draft, owner: value })}>{label}</MobileChip>)}
          </div>
        </div>
        <div role="group" aria-labelledby="inbox-status-title">
          <h3 id="inbox-status-title">待办状态</h3>
          <div className="m-inbox-status-options">
            {inboxStatuses.map(value => <MobileChip key={value} active={draft.status === value}
              onClick={() => setDraft({ owner: draft.owner, status: value, period: value === status ? period : undefined })}>
              {inboxStatusLabels[value]}
            </MobileChip>)}
          </div>
        </div>
      </div>}
    </MobileSheet>
  </>;
}
