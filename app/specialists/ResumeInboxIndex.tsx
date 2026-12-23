"use client";

import { ChevronRight, Download, Search } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { downloadCsvFile } from "../../lib/client/downloadCsv";
import { Button } from "../components/ui/Button";
import { CardButton } from "../components/ui/CardButton";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { Checkbox } from "../components/ui/SelectionControls";
import { StatusTag } from "../components/ui/StatusTag";
import type { RecruitmentLibraryRecord } from "./specialistTypes";
import {
  EMPTY_INBOX_FILTERS, inboxStatusTone, jobOption, matchesQueue, positionSummary, receivedLabel,
  resumeName, selectedResumeCsv, sourceKey, statusCopy, type InboxFilters, type MailInboxItem,
} from "./resumeInboxView";

type FiltersProps = {
  scopeControl?: ReactNode;
  filters: InboxFilters;
  rows: MailInboxItem[];
  jobs: Map<string, RecruitmentLibraryRecord>;
  busy: boolean;
  onChange: (filters: InboxFilters) => void;
};

export function ResumeInboxFilters({ filters, rows, jobs, busy, onChange, scopeControl }: FiltersProps) {
  const options = useMemo(() => {
    const positionIds = new Set<string>();
    const sources = new Map<string, ChoiceOption>();
    for (const item of rows) {
      for (const id of [...item.linkedJobIds, ...item.suggestedJobIds]) positionIds.add(id);
      const source = sourceKey(item);
      if (source && !sources.has(source)) sources.set(source, {
        value: source, label: item.senderName || source, detail: item.senderName ? item.senderEmail : "",
      });
    }
    const byLabel = (a: ChoiceOption, b: ChoiceOption) => a.label.localeCompare(b.label, "zh-CN");
    if (filters.position) positionIds.add(filters.position);
    if (filters.source && !sources.has(filters.source)) sources.set(filters.source, { value: filters.source, label: filters.source });
    return {
      positions: [...jobs.values()].filter(job => positionIds.has(job.id)).map(jobOption).sort(byLabel),
      sources: [...sources.values()].sort(byLabel),
    };
  }, [rows, jobs, filters.position, filters.source]);
  return <div className="resume-workspace-filters">
    <label className="resume-workspace-search ui-search-field">
      <Search size={17} aria-hidden="true" />
      <input aria-label="搜索简历" type="search" autoComplete="off" disabled={busy} value={filters.query}
        placeholder="搜索姓名、岗位、附件或发件人" onChange={event => onChange({ ...filters, query: event.target.value })} />
    </label>
    <ChoiceSelect aria-label="按岗位筛选" value={filters.position} placeholder="全部岗位" disabled={busy} searchable searchPlaceholder="搜索岗位或部门"
      options={[{ value: "", label: "全部岗位" }, ...options.positions]} onValueChange={position => onChange({ ...filters, position })} />
    <ChoiceSelect aria-label="按来源筛选" value={filters.source} placeholder="全部来源" disabled={busy} searchable searchPlaceholder="搜索来源或邮箱"
      options={[{ value: "", label: "全部来源" }, ...options.sources]} onValueChange={source => onChange({ ...filters, source })} />
    {scopeControl && <div className="rw-inbox-scope-control">{scopeControl}</div>}
    {Object.values(filters).some(Boolean) && <Button disabled={busy} size="small" variant="quiet" onClick={() => onChange(EMPTY_INBOX_FILTERS)}>清除筛选</Button>}
  </div>;
}

type RowsProps = {
  items: MailInboxItem[];
  activeId: string;
  jobs: Map<string, RecruitmentLibraryRecord>;
  enterprise: boolean;
  count: number;
  busy: boolean;
  onOpen: (item: MailInboxItem, trigger: HTMLButtonElement) => void;
};

export function ResumeInboxRows({ items, activeId, jobs, enterprise, count, busy, onOpen }: RowsProps) {
  const rowPrefix = useId();
  const [checked, setChecked] = useState<string[]>([]);
  const selected = items.filter(item => checked.includes(item.id));
  function toggle(id: string, include: boolean) {
    setChecked(current => include ? [...current, id] : current.filter(value => value !== id));
  }
  return <>
    <div className="resume-workspace-listbar">
      <span aria-live="polite">{selected.length ? <>本页已选 <b>{selected.length}</b> 份</> : <><b>{count}</b> 份简历</>}</span>
      <div>
        {selected.length < items.length && <Button size="small" variant="quiet" disabled={busy} onClick={() => setChecked(items.map(item => item.id))}>全选本页</Button>}
        {selected.length > 0 && <>
          <Button size="small" variant="quiet" disabled={busy} onClick={() => setChecked([])}>取消选择</Button>
          <Button size="small" icon={<Download size={14} />} disabled={busy} onClick={() => downloadCsvFile(selectedResumeCsv(selected, jobs), "简历清单.csv")}>导出已选清单</Button>
        </>}
      </div>
    </div>
    <ul className="resume-workspace-rows" data-motion-region="page">
      {items.map((item, index) => {
        const name = resumeName(item);
        const descriptionId = `${rowPrefix}-${index}`;
        const active = item.id === activeId;
        const duplicate = item.status !== "duplicate" && matchesQueue(item, "duplicate");
        const position = positionSummary(item, jobs);
        const source = item.senderName || item.senderEmail || "来源待核对";
        return <li key={item.id} data-selected={active}>
          <Checkbox className="resume-workspace-check" aria-describedby={descriptionId} label={<span className="sr-only">选择{name}</span>}
            checked={checked.includes(item.id)} disabled={busy} onCheckedChange={checked => toggle(item.id, checked)} />
          <CardButton className="resume-workspace-row" aria-label={`查看${name}的简历`} aria-pressed={active} aria-describedby={descriptionId}
            disabled={busy} onClick={event => onOpen(item, event.currentTarget)}>
            <span className="resume-workspace-row-primary">
              <span className="resume-workspace-person">
                <PersonAvatar name={name} size="sm" />
                <span className="resume-workspace-person-copy"><strong title={name}>{name}</strong>
                  {duplicate && <StatusTag status="warning">疑似重复</StatusTag>}
                </span>
              </span>
              <span className="resume-workspace-rowstate">
                <StatusTag status={inboxStatusTone(item.status)}>{statusCopy(item.status)}</StatusTag>
                {item.receivedAt && <time dateTime={item.receivedAt}>{receivedLabel(item.receivedAt, true)}</time>}
              </span>
              <ChevronRight className="resume-workspace-chevron" size={16} aria-hidden="true" />
            </span>
            <span id={descriptionId} className="resume-workspace-row-secondary">
              <span className="resume-workspace-role" title={position}>{position}</span>
              <span className="resume-workspace-row-meta">
                <span title={source}>{source}</span>
                {item.fileName && item.fileName !== name && <span title={item.fileName}>{item.fileName}</span>}
                {enterprise && item.mailboxOwnerUsername && <span title={`经办人 ${item.mailboxOwnerUsername}`}>{item.mailboxOwnerUsername}</span>}
              </span>
            </span>
          </CardButton>
        </li>;
      })}
    </ul>
  </>;
}
