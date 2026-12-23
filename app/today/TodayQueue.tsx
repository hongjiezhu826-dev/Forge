"use client";

import { ArrowRight, CircleCheck, Clock3 } from "lucide-react";
import { createContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import { ToneBadge } from "../../vendor/tone/ui/badge";
import { ToneCard } from "../../vendor/tone/ui/card";
import { ToneSegmentedControl } from "../../vendor/tone/ui/segmented-control";
import { Button, ButtonLink } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { TodayTaskListMotion } from "./TodayMotionCards";

const ranges = [
  { value: "all", label: "全部" },
  { value: "today", label: "今天" },
  { value: "week", label: "本周" },
] as const;
type DueRange = typeof ranges[number]["value"];
type QueueView = { total: number; rows: ReactNode[]; pendingHref: string };

export const TaskFocusContext = createContext<((id: string) => void) | null>(null);

export function TodayQueue({ views, hasTodayFocus, snoozedCount, upcoming, todayOverdue, weekLabel }: {
  views: Record<DueRange, QueueView>;
  hasTodayFocus: boolean;
  snoozedCount: number;
  upcoming: ReactNode;
  todayOverdue: number;
  weekLabel: string;
}) {
  const due = useOverlayQueryParam("due");
  const filters = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const pendingFocus = useRef<{ id: string; index: number } | null>(null);
  const range = due.value === "today" || due.value === "week" ? due.value : "all";
  const { rows, total, pendingHref } = views[range];
  const filtered = range !== "all";
  const listName = range === "week" ? "本周待办" : range === "today" || hasTodayFocus ? "今日待办" : "近期待办";
  const description = range === "week" ? weekLabel : range === "today"
    ? todayOverdue > 0 && `其中 ${todayOverdue} 项已逾期` : upcoming;
  const emptyTitle = range === "week" ? "本周暂无到期事项"
    : range === "today" ? "今天暂无到期事项"
    : snoozedCount ? "当前没有待确认的事项" : "当前没有等待处理的工作";

  function rememberTask(id: string) {
    const links = list.current?.querySelectorAll<HTMLAnchorElement>(".today-task-summary");
    if (!links) return;
    const index = [...links].findIndex(link => link.dataset.taskId === id);
    if (index !== -1) pendingFocus.current = { id, index };
  }

  useLayoutEffect(() => {
    const requested = pendingFocus.current;
    if (!requested) return;
    pendingFocus.current = null;
    const links = list.current?.querySelectorAll<HTMLAnchorElement>(".today-task-summary");
    if (!links?.length) {
      document.getElementById("today-focus-title")?.focus();
      return;
    }
    const original = [...links].find(link => link.dataset.taskId === requested.id);
    (original ?? links[Math.min(requested.index, links.length - 1)]).focus();
  }, [views]);

  function choose(value: DueRange) {
    if (value === "all") due.close();
    else due.open(value);
  }

  const footer = <footer className="today-queue-footer">
    {total > 0 && <span>已显示 {rows.length} / {total} 项</span>}
    <ButtonLink href="/inbox?owner=all&status=pending" size="small" variant="quiet">查看全部授权</ButtonLink>
    <ButtonLink href={pendingHref} size="small" variant="quiet">查看我的待办 <ArrowRight size={14} aria-hidden="true" /></ButtonLink>
  </footer>;

  return <ToneCard className="today-panel today-queue" data-short={rows.length < 4 || undefined} role="region" aria-labelledby="today-focus-title">
    <header className="today-queue-header">
      <div className="today-queue-heading">
        <h2 id="today-focus-title" tabIndex={-1}>{filtered ? listName : hasTodayFocus ? "今日聚焦" : "近期待办"}</h2>
        <ToneBadge aria-live="polite" aria-atomic="true">{total}</ToneBadge>
      </div>
      <ToneSegmentedControl<DueRange> ref={filters} className="today-queue-filters" ariaLabel="截止范围"
        value={range} options={ranges} onChange={choose} />
    </header>
    {(description || snoozedCount > 0) && <div className="today-queue-meta">
      {description && <span>{description}</span>}
      {snoozedCount > 0 && <ButtonLink href="/inbox?owner=assigned&status=snoozed" size="small"
        variant="quiet" icon={<Clock3 size={14} aria-hidden="true" />}>已延后 {snoozedCount} 项</ButtonLink>}
    </div>}
    {rows.length > 0 ? <>
      <TodayTaskListMotion>
        <TaskFocusContext.Provider value={rememberTask}>
          <ul ref={list} className="today-task-list" role="list" aria-label={listName}>{rows}</ul>
        </TaskFocusContext.Provider>
      </TodayTaskListMotion>
      {footer}
    </> : <>
      <EmptyState icon={<CircleCheck size={22} />} title={emptyTitle} action={filtered
        ? <Button size="small" onClick={() => {
            choose("all");
            filters.current?.querySelector("button")?.focus();
          }}>清除筛选</Button>
        : footer} />
      {filtered && footer}
    </>}
  </ToneCard>;
}
