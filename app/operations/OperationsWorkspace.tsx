"use client";

import { displayWorkTitle } from "../../lib/recordTitle";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";
import { checkWorkItemChange, submitWorkItemChange, type WorkItemChange, type WorkItemEdit, type WorkItemIssue } from "../../lib/client/workItemChange";
import { CreateWorkItemButton, WorkItemEditor } from "./CreateWorkItemButton";
import { WorkItemActionDialog, type InboxTask } from "./WorkItemActionDialog";
import { useCompletionFeedback } from "../components/useCompletionFeedback";
import { safeBusinessReturnPath } from "../login/returnTo";
import type { InboxPeriod } from "../../lib/operations/inboxPeriod";
import {
  dashboardBaseline, inboxOwners, inboxSortLabel, inboxStatuses, inboxStatusLabels, inboxView,
  matchesDashboardBaseline, type DashboardBaseline,
} from "./inboxFilters";
import { restoredHref } from "../../lib/operations/recycleNavigation";
import {
  DEPARTMENT_REVIEW_SOURCE,
  ASSESSMENT_SOURCE,
  isWorkflowWorkItem,
  OFFER_APPROVAL_SOURCE,
  OFFER_REVISION_SOURCE,
  OFFER_SEND_SOURCE,
} from "../../lib/operations/workItemPolicy";

import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CalendarDays, Check, Ellipsis, Layers, ListChecks, Trash2, UserRound, X, type LucideIcon } from "lucide-react";
import { Fragment, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type {StakeholderAlert} from '../../db/projectStakeholderAlerts';
import type { CapabilityAccess } from "../auth/accessTypes";
import { canAdminEditProject, hasOwnerPermissions } from "../auth/roles";
import { ReadOnlyState } from "../components/access/AccessState";
import { InlineNotice } from "../components/ui/InlineNotice";
import { taskDeadline } from "../projects/taskDeadline";
import { ProbationWorkItems } from "./ProbationWorkItems";
import { MySourcingTasks } from "../talent-map/Handoffs";
import { useDialogs } from "../components/DialogProvider";
import { Button, ButtonLink } from "../components/ui/Button";
import { DialogPresence, Drawer, OverlayHeader, OverlayBody, OverlayFooter } from "../components/ui/Dialog";
import { ReadableText } from "../components/ui/ReadableText";
import { Menu, MenuItem } from "../components/ui/Menu";
import { OperationsPreviewLink } from "./OperationsPreviewLink";
import { workItemSourceLabel } from "./workItemSourceLabel";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import { BreadcrumbSeparator, PageShell, type PageShellProps } from "../components/ui/PageShell";
import { CursorPagination } from "../components/ui/Pagination";
import { StatusTag, type StatusTagProps } from "../components/ui/StatusTag";
import { TabLink, Tabs } from "../components/ui/Tabs";
import { CeramicSkeleton, HoverTrackList, OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";
import { cancelContentTransition } from "../../lib/client/contentTransitions";
type Tab = "overview" | "inbox" | "trash";
type Row = Record<string, unknown> & { id: string };
type Dashboard = {
  access?: CapabilityAccess;
  workItems: InboxTask[];
  focusedWorkItem?: InboxTask | null;
  stakeholderAlerts?: StakeholderAlert[];
  views: Row[];
  recycleItems: Row[];
  notifications: Row[];
  directory: { username: string; displayName: string }[];
  projects: Array<Row & { milestones?: {id: string; title:string}[] }>;
  workItemsPage?: { nextCursor: string; hasMore: boolean; limit: number };
  historyPage?: { nextCursor: string; hasMore: boolean; limit: number };
  session?: { userId: string; username: string; displayName: string; role: string };
};
type DashboardState = { tab: Tab; data: Dashboard; loading: boolean };
type DashboardStateUpdate = DashboardState | ((current: DashboardState) => DashboardState);

const emptyDashboard: Dashboard = { workItems: [], views: [], recycleItems: [], notifications: [], directory: [], projects: [] };

const tabs: Array<{ id: Tab; label: string; href: string; icon: LucideIcon }> = [
  { id: "overview", label: "我的工作", href: "/operations", icon: BriefcaseBusiness },
  { id: "inbox", label: "待办事项", href: "/inbox", icon: ListChecks },
  { id: "trash", label: "回收站", href: "/trash", icon: Trash2 },
];

function str(value: unknown) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function obj(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function filterInboxItems(dashboard: Dashboard, owner: string, status: string) {
  return dashboard.workItems.filter((item) => {
    if (!str(item?.id).trim() || !str(item?.title).trim() || str(item.status) !== status) return false;
    const me = str(dashboard.session?.username).toLowerCase();
    if (owner === "created") return str(item.createdBy).toLowerCase() === me;
    if (owner === "assigned") return str(item.assignedTo).toLowerCase() === me;
    return true;
  });
}


function appendInboxChunk(current: Dashboard, chunk: Dashboard) {
  const known = new Set(current.workItems.map(item => item.id));
  return {
    ...current,
    access: chunk.access,
    workItems: [...current.workItems, ...chunk.workItems.filter(item => !known.has(item.id))],
    workItemsPage: chunk.workItemsPage,
  };
}


function TaskDeadlineValue({ item, now, detail }: { item: Row; now: Date; detail?: boolean }) {
  const due = str(item.dueAt);
  const deadline = taskDeadline(due, str(item.status), now);
  return <dd data-tone={deadline.overdue ? "danger" : "neutral"}>
    {deadline.overdue && <span>已逾期 · </span>}
    {deadline.at !== null ? <time dateTime={due}>{deadline.label}</time> : deadline.label}
    {detail && due && deadline.at === null && <small>，请联系事项创建人核对截止时间。</small>}
  </dd>;
}

function fmtDate(value: unknown, fallback = "未设期限") {
  const raw = str(value);
  if (!raw) return fallback;
  const date = new Date(raw);
  return Number.isNaN(date.valueOf()) ? raw : new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

function statusLabel(value: unknown) {
  const labels: Record<string, string> = { pending: "待确认", snoozed: "已延后", completed: "已完成", rejected: "已拒绝", queued: "排队中", running: "运行中", canceling: "取消中", reviewed: "已复核", applied: "已应用", audited: "已审计", processing: "处理中", retry: "等待重试", dead_letter: "需人工处理", executed: "已执行", succeeded: "已完成", partial: "部分成功", failed: "失败", canceled: "已取消", active: "运行中", paused: "已暂停", archived: "已归档", staged: "待确认", confirmed: "已确认", approved: "已通过", returned: "退回修改", ready: "可检索" };
  return labels[str(value)] ?? str(value) ?? "—";
}

function priorityLabel(value: unknown) {
  const priority = str(value);
  const labels: Record<string, string> = { low: "低优先级", medium: "中优先级", high: "高优先级", urgent: "紧急" };
  return labels[priority] ?? (priority ? `待核对（${priority}）` : "优先级未记录");
}

function sourceLabel(value: unknown) {
  return workItemSourceLabel(str(value));
}

class InboxCursorExpired extends Error {}

async function parseResponse(response: Response) {
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (data.code === "INBOX_CURSOR_EXPIRED") throw new InboxCursorExpired(str(data.error));
  if (!response.ok) throw new Error(str(data.error) || "操作没有完成，请稍后重试。", { cause: response.status });
  return data;
}

function Empty({ title, note }: { title: string; note?: string }) {
  return <div className="ops-empty"><b>{title}</b>{note ? <p>{note}</p> : null}</div>;
}

function StatusPill({ value }: { value: unknown }) {
  const status = str(value);
  const tone: StatusTagProps["status"] = ["completed", "succeeded", "applied", "audited", "approved", "confirmed", "ready", "executed"].includes(status)
    ? "success"
    : ["failed", "rejected", "dead_letter"].includes(status)
      ? "danger"
      : ["pending", "reviewed", "returned", "retry", "partial"].includes(status)
        ? "warning"
        : ["queued", "running", "canceling", "processing", "active"].includes(status)
          ? "info"
          : status === "draft"
            ? "draft"
            : "neutral";
  return <StatusTag className={`ops-status ops-status-${status}`} status={tone}>{statusLabel(value)}</StatusTag>;
}

function OperationsAccessBoundary({ access, children }: { access?: CapabilityAccess; children: React.ReactNode }) {
  return access?.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{children}</ReadOnlyState>
    : <>{children}</>;
}

function sourceAction(item: InboxTask) {
  const meta = obj(item.metadata);
  const source = item.sourceType;
  const caseId = str(meta.caseId);
  const path = source?.startsWith("qualification_review_") && caseId
    ? `/qualification/reviews/${encodeURIComponent(caseId)}` : availableBusinessPath(meta.originPath);
  const href = safeBusinessReturnPath(path);
  if (href === "/") return null;
  const label = source === DEPARTMENT_REVIEW_SOURCE ? (item.status === "completed" ? "查看评分" : "开始评分")
    : source === ASSESSMENT_SOURCE ? (item.status === "completed" ? "测评记录" : "开始测评")
    : source === OFFER_APPROVAL_SOURCE ? "去审批"
    : source === OFFER_SEND_SOURCE ? "去发送"
    : source === OFFER_REVISION_SOURCE ? "修改重提"
    : isWorkflowWorkItem(source) ? "进入正式评审"
    : source === "approval" || item.itemType === "approval" ? "去审批"
    : "查看原讨论";
  return { href, label };
}

function availableBusinessPath(value: unknown) {
  const path = str(value).trim();
  return /^\/(?:compensation|performance|ai-runs|templates|cycles|approvals|imports|versions)(?:[/?#]|$)/u.test(path) ? "" : path;
}

function CompleteButton({ item, disabled, loading, completed, submit }: {
  item: InboxTask; disabled: boolean; loading: boolean; completed: boolean;
  submit: (item: InboxTask, change: WorkItemChange) => Promise<void>;
}) {
  if (completed) return <span role="status" className="ops-complete ops-confirmed">
    <Check size={16} strokeWidth={2.5} aria-hidden="true"/>已完成
  </span>;
  return <Button variant={item.sourceType === "knowledge-comment" ? "primary" : "secondary"} className="ops-complete" aria-label={`完成 ${displayWorkTitle(item.title)}`}
    disabled={disabled} loading={loading}
    onClick={() => void submit(item, { id: item.id, expectedVersion: item.version, status: "completed" })}>完成</Button>;
}

export function OperationsWorkspace({
  embedded = false,
  onRestore,
  initialTab,
  initialFocus = "",
  initialOwner = "all",
  initialStatus = "pending",
  initialPeriod = "",
  returnToTrash,
}: {
  embedded?: boolean;
  onRestore?: () => Promise<void>;
  initialAiAccess?: CapabilityAccess;
  initialTab: Tab;
  initialFocus?: string;
  initialOwner?: string;
  initialStatus?: string;
  initialPeriod?: string;
  returnToTrash?: string;
}) {
  const dialogs = useDialogs();
  const [actionDialog, setActionDialog] = useState<{ item: InboxTask; action: "delay" | "transfer" | "edit" }>();
  const [issues, setIssues] = useState<Record<string, { issue: WorkItemIssue; change: WorkItemChange | WorkItemEdit }>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const activeScope = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<{ id: string; index: number } | null>(null);
  const [dashboardState, setDashboardStateValue] = useState<DashboardState>(() => ({
    tab: initialTab,
    data: emptyDashboard,
    loading: true,
  }));
  const dashboardStateRef = useRef(dashboardState);
  const setDashboardState = useCallback((update: DashboardStateUpdate) => {
    setDashboardStateValue((current) => {
      const next = typeof update === "function" ? update(current) : update;
      dashboardStateRef.current = next;
      return next;
    });
  }, []);
  const data = dashboardState.tab === initialTab ? dashboardState.data : emptyDashboard;
  const loading = dashboardState.tab !== initialTab || dashboardState.loading;
  const [busy, setBusyValue] = useState("");
  const busyRef = useRef("");
  const setBusy = useCallback((update: string | ((current: string) => string)) => {
    const next = typeof update === "function" ? update(busyRef.current) : update;
    busyRef.current = next;
    setBusyValue(next);
  }, []);
  const setNotice = useCallback((message: string) => {
    if (message) dialogs.notify(message, "success");
  }, [dialogs]);
  const setError = useCallback((message: string) => {
    if (message) dialogs.notify(message, "error");
  }, [dialogs]);
  const initialView = inboxView(initialOwner, initialStatus, initialPeriod, "pending");
  const [inboxScope, setInboxScopeValue] = useState<string>(initialView.status);
  const [inboxOwner, setInboxOwnerValue] = useState<string>(initialView.owner);
  const [inboxPeriod, setInboxPeriod] = useState(initialView.period);
  const periodLabel = inboxScope === "completed" ? "本周完成"
    : inboxPeriod === "overdue" ? "已逾期" : inboxPeriod === "today" ? "今天截止" : "今天至周日截止";
  const [inboxPage, setInboxPage] = useState(1);
  const [inboxPageEnds, setInboxPageEnds] = useState<number[]>([]);
  const [inboxPageLoading, setInboxPageLoading] = useState(false);
  const [inboxReload, setInboxReload] = useState(0);
  const inboxPaging = useRef(false);
  const inboxFilterVersion = useRef(0);
  const inboxPageCommit = useRef<{ page: number; resolve: (committed: boolean) => void } | null>(null);
  const resetInboxPage = useCallback(() => {
    inboxFilterVersion.current += 1;
    inboxPageCommit.current?.resolve(false);
    inboxPageCommit.current = null;
    if (inboxPaging.current && document.documentElement.dataset.contentTransition === "page") cancelContentTransition();
    setInboxPage(1);
  }, []);
  const { value: itemFocus, open: openItemQuery, close: closeItemQuery } = useOverlayQueryParam("focus");
  const focusedItemId = initialTab === "inbox" || initialTab === "overview" ? itemFocus ?? "" : "";
  useEffect(() => {
    if (initialFocus && (initialTab === "inbox" || initialTab === "overview")) openItemQuery(initialFocus);
  }, [initialFocus, initialTab, openItemQuery]);
  const focusedItem = data.workItems.find(item => item.id === focusedItemId)
    ?? (data.focusedWorkItem?.id === focusedItemId ? data.focusedWorkItem : null);
  const now = new Date();
  function itemHref(id: string) {
    const query = new URLSearchParams();
    if (initialTab === "inbox") {
      query.set("owner", inboxOwner);
      query.set("status", inboxScope);
      if (inboxPeriod) query.set("period", inboxPeriod);
    }
    query.set("focus", id);
    return `/inbox?${query}`;
  }
  function writeInboxContext(owner: string, status: string, period: InboxPeriod | undefined, focus = "", push = false) {
    if (initialTab !== "inbox" && initialTab !== "overview") return;
    const url = new URL(window.location.href);
    url.searchParams.set("owner", owner);
    url.searchParams.set("status", status);
    if (period) url.searchParams.set("period", period); else url.searchParams.delete("period");
    if (focus) url.searchParams.set("focus", focus); else url.searchParams.delete("focus");
    window.history[push ? "pushState" : "replaceState"](window.history.state, "", `${url.pathname}${url.search}`);
  }
  const selectInboxFilter = useCallback((owner: string, status: string, period?: InboxPeriod) => {
    resetInboxPage();
    pendingFocus.current = null;
    setInboxPageEnds([]);
    setDashboardState({ tab: "inbox", data: emptyDashboard, loading: true });
    setInboxOwnerValue(owner);
    setInboxScopeValue(status);
    setInboxPeriod(period);
  }, [resetInboxPage, setDashboardState]);
  function applyInboxView(owner: string, status: string, period?: InboxPeriod) {
    if (owner === inboxOwner && status === inboxScope && period === inboxPeriod) return;
    selectInboxFilter(owner, status, period);
    writeInboxContext(owner, status, period);
    closeItemQuery();
  }
  function openItem(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    writeInboxContext(inboxOwner, inboxScope, inboxPeriod, id, true);
    openItemQuery(id);
  }
  function closeItem() { closeItemQuery(); writeInboxContext(inboxOwner, inboxScope, inboxPeriod); }
  useEffect(() => {
    if (initialTab !== "inbox") return;
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const { owner, status, period } = inboxView(params.get("owner"), params.get("status"), params.get("period"), "pending");
      if (owner === inboxOwner && status === inboxScope && period === inboxPeriod) return;
      selectInboxFilter(owner, status, period);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialTab, inboxOwner, inboxScope, inboxPeriod, selectInboxFilter]);
  const [restored, setRestored] = useState<{title:string;href:string|null;locationUnavailable:boolean} | null>(null);
  const restoredLink = restored?.href && availableBusinessPath(restored.href) ? restoredHref(restored.href) : null;
  const focusedHeading = useRef<HTMLHeadingElement>(null);
  const workDetailTitle = useRef<HTMLHeadingElement>(null);
  const lastRecordFocus = useRef("");
  const focusedRecords = initialTab === "trash" ? data.recycleItems : undefined;
  const focusedRecord = focusedRecords?.find(row=>row.id===initialFocus);
  useEffect(()=>{
    const key=initialTab+":"+initialFocus;
    if(focusedRecord && focusedHeading.current && lastRecordFocus.current!==key){
      focusedHeading.current.focus();
      lastRecordFocus.current=key;
    }
  },[focusedRecord,initialTab,initialFocus]);
  const visibleRecycleItems = useMemo(() => embedded && initialFocus
    ? data.recycleItems.filter(item => item.id === initialFocus)
    : data.recycleItems, [data.recycleItems, embedded, initialFocus]);
  const dashboardReadGeneration = useRef(0);
  const invalidateDashboardReads = useCallback(() => {
    dashboardReadGeneration.current += 1;
  }, []);

  const loadDashboard = useCallback(async (cursor = "", focus = "") => {
    const params = new URLSearchParams({ tab: initialTab });
    if (initialTab === "inbox") {
      params.set("owner", inboxOwner);
      params.set("status", inboxScope);
      if (inboxPeriod) params.set("period", inboxPeriod);
      if (focus) params.set("focus", focus);
      if (cursor) {
        params.set("limit", "60");
        params.set("cursor", cursor);
      }
    }
    const response = await fetch(`/api/operations?${params}`, { cache: "no-store" });
    return await parseResponse(response) as unknown as Dashboard;
  }, [initialTab, inboxOwner, inboxScope, inboxPeriod]);

  const restartInbox = useCallback((error: InboxCursorExpired) => {
    resetInboxPage();
    setError(error.message);
    setInboxReload(value => value + 1);
  }, [resetInboxPage, setError]);

  const loadPages = useCallback(async (page: number, focus: string, generation: number, baseline?: DashboardBaseline) => {
    let next = await loadDashboard("", focus);
    const origin = baseline ?? dashboardBaseline(next);
    const ends = [next.workItems.length];
    const seen = new Set<string>();
    while (generation === dashboardReadGeneration.current && ends.length < page &&
        next.workItemsPage?.hasMore && matchesDashboardBaseline(next, origin)) {
      const cursor = next.workItemsPage.nextCursor;
      if (!cursor || seen.has(cursor)) throw new Error("分页位置重复，请刷新后重试。");
      seen.add(cursor);
      const chunk = await loadDashboard(cursor);
      if (!matchesDashboardBaseline(chunk, origin)) return { next: chunk, ends: [chunk.workItems.length] };
      next = appendInboxChunk(next, chunk);
      ends.push(next.workItems.length);
    }
    return { next, ends };
  }, [loadDashboard]);

  const refresh = useCallback(async () => {
    const generation = ++dashboardReadGeneration.current;
    const visible = dashboardStateRef.current;
    const visibleData = visible.tab === initialTab ? visible.data : emptyDashboard;
    const baseline = dashboardBaseline(visibleData);
    const previousPage = initialTab === "inbox" && baseline.subjectId ? inboxPage : 1;
    const filterVersion = inboxFilterVersion.current;
    inboxPageCommit.current?.resolve(false);
    inboxPageCommit.current = null;
    setError("");
    setDashboardState({ tab: initialTab, data: visibleData, loading: true });
    try {
      const { next, ends } = await loadPages(previousPage, focusedItemId, generation, baseline);
      if (generation !== dashboardReadGeneration.current) return;
      if (initialTab === "inbox" && filterVersion === inboxFilterVersion.current) {
        if (!matchesDashboardBaseline(next, baseline)) resetInboxPage();
        else setInboxPage(Math.min(previousPage, ends.length));
      }
      setInboxPageEnds(ends);
      setDashboardState({ tab: initialTab, data: next, loading: false });
    } catch (cause) {
      if (generation !== dashboardReadGeneration.current) return;
      if (cause instanceof InboxCursorExpired) return restartInbox(cause);
      const accessDenied = cause instanceof Error && (cause.cause === 401 || cause.cause === 403);
      if (accessDenied) setInboxPageEnds([]);
      setDashboardState({ tab: initialTab, data: accessDenied ? emptyDashboard : visibleData, loading: false });
      throw cause;
    }
  }, [focusedItemId, initialTab, inboxPage, loadPages, resetInboxPage, restartInbox, setDashboardState, setError]);

  useEffect(() => {
    let active = true;
    const generation = ++dashboardReadGeneration.current;
    const timer = window.setTimeout(() => {
      if (!active || generation !== dashboardReadGeneration.current) return;
      if (initialTab === "inbox") resetInboxPage();
      setDashboardState({ tab: initialTab, data: emptyDashboard, loading: true });
      setInboxPageEnds([]);
      setError("");
      const focus = new URLSearchParams(window.location.search).get("focus") ?? "";
      const entry = window.history.state?.forgeInboxReturn;
      const restore = initialTab === "inbox" && entry?.owner === inboxOwner && entry.status === inboxScope && entry.period === inboxPeriod;
      if (restore) {
        const state = { ...window.history.state };
        delete state.forgeInboxReturn;
        window.history.replaceState(state, "");
      }
      void loadPages(restore ? entry.page : 1, focus, generation)
        .then(({ next, ends }) => {
          if (!active || generation !== dashboardReadGeneration.current) return;
          if (restore && entry.userId === next.session?.userId) {
            const index = next.workItems.findIndex(item => item.id === entry.id);
            const target = index < 0 ? entry.index : index;
            const page = ends.findIndex(end => end > target);
            setInboxPage(page === -1 ? ends.length : page + 1);
            pendingFocus.current = { id: entry.id, index: target };
          }
          setInboxPageEnds(ends);
          setDashboardState({ tab: initialTab, data: next, loading: false });
        })
        .catch((cause) => {
          if (!active || generation !== dashboardReadGeneration.current) return;
          setDashboardState({ tab: initialTab, data: emptyDashboard, loading: false });
          setError(cause instanceof Error ? cause.message : "无法读取运行中心。");
        });
    }, 0);
    return () => {
      active = false;
      dashboardReadGeneration.current += 1;
      window.clearTimeout(timer);
    };
  }, [initialTab, loadPages, inboxOwner, inboxScope, inboxPeriod, inboxReload, resetInboxPage, setDashboardState, setError]);

  const mutate = useCallback(async (method: "POST" | "PATCH", payload: Record<string, unknown>, success: string) => {
    if (busyRef.current && busyRef.current !== "inbox:more") return false;
    invalidateDashboardReads();
    setBusy(`${method}:${payload.kind}:${payload.id ?? "new"}`);
    setError("");
    try {
      const reply=await parseResponse(await fetch("/api/operations", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }));
      setNotice(success);
      if(initialTab==="trash" && payload.kind==="recycle"){
        const receipt=obj(reply.restored);
        const matched=receipt.id===payload.id && receipt.entityType===payload.entityType;
        setRestored(matched?{title:str(receipt.title),href:typeof receipt.href==="string"?receipt.href:null,locationUnavailable:receipt.locationUnavailable===true}:null);
        setDashboardState(current=>({...current,data:{...current.data,recycleItems:current.data.recycleItems.filter(item=>!(item.id===payload.id && item.recycleType===payload.entityType))}}));
        await onRestore?.();
        return true;
      }
      try { await refresh(); } catch { setError("已保存，但列表刷新失败，请刷新后查看。"); }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败。");
      return false;
    } finally {
      setBusy("");
    }
  }, [initialTab,invalidateDashboardReads, refresh, setBusy, setDashboardState, setError, setNotice, onRestore]);

  const purgeRecycleItem = useCallback(async (item: Row, entityType: string) => {
    if (busyRef.current) return;
    const title = str(item.recycleTitle) || "这个对象";
    if (!(await dialogs.confirm({
      title: `彻底删除“${title}”？`,
      description: "相关版本、关系和项目内数据将立即清理，且无法恢复。",
      confirmLabel: "彻底删除",
      tone: "danger",
    }))) return;
    if (busyRef.current) return;
    setBusy(`DELETE:recycle:${item.id}`);
    setError("");
    try {
      const query = new URLSearchParams({ kind: "recycle", id: item.id, entityType });
      await parseResponse(await fetch(`/api/operations?${query}`, { method: "DELETE" }));
      setNotice(`“${title}”已彻底删除。`);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "彻底删除失败。");
    } finally {
      setBusy("");
    }
  }, [dialogs, refresh, setBusy, setError, setNotice]);

  const purgeAllRecycleItems = useCallback(async () => {
    if (busyRef.current || !visibleRecycleItems.length || !(await dialogs.confirm({
      title: `彻底删除回收站中的 ${visibleRecycleItems.length} 个对象？`,
      description: `删除已加载的 ${visibleRecycleItems.length} 个对象。${data.historyPage?.hasMore ? "未加载的记录继续保留。" : ""}系统会按当前账号现有权限逐条清理；相关版本、关系和项目内数据将永久删除，且无法恢复。`,
      confirmLabel: "清空回收站",
      tone: "danger",
    }))) return;
    const recycleTypeRank: Record<string, number> = { "work-item": 0, cycle: 1, template: 2, project: 3 };
    const rank = (item: Row) => recycleTypeRank[str(item.recycleType)] ?? 2;
    if (busyRef.current) return;
    const orderedItems = [...visibleRecycleItems].sort((left, right) => rank(left) - rank(right));
    invalidateDashboardReads();
    setBusy("DELETE:recycle:all");
    setError("");
    let successCount = 0;
    let failureCount = 0;
    try {
      for (const item of orderedItems) {
        try {
          const query = new URLSearchParams({ kind: "recycle", id: item.id, entityType: str(item.recycleType) });
          await parseResponse(await fetch(`/api/operations?${query}`, { method: "DELETE" }));
          successCount += 1;
        } catch {
          failureCount += 1;
        }
      }
      await refresh();
      if (successCount) setNotice(`已彻底删除 ${successCount} 个回收对象。`);
      if (failureCount) setError(`${failureCount} 个对象未能删除，已继续保留，请刷新后重试。`);
    } finally {
      setBusy("");
    }
  }, [data.historyPage?.hasMore, dialogs, invalidateDashboardReads, refresh, setBusy, setError, setNotice, visibleRecycleItems]);

  const loadMoreHistory = useCallback(async () => {
    const cursor = str(data.historyPage?.nextCursor);
    if (!cursor || busyRef.current || initialTab !== "trash") return;
    const generation = dashboardReadGeneration.current;
    const baseline = dashboardBaseline(data);
    setBusy("history:more");
    try {
      const next = await parseResponse(await fetch(`/api/operations?tab=${initialTab}&limit=60&cursor=${encodeURIComponent(cursor)}`, { cache: "no-store" })) as unknown as Dashboard;
      if (generation !== dashboardReadGeneration.current) return;
      setDashboardState(current => {
        if (current.tab !== initialTab || !matchesDashboardBaseline(current.data, baseline)) return current;
        if (!matchesDashboardBaseline(next, baseline)) return { tab: initialTab, data: next, loading: false };
        const identity = (row: Row) => `${str(row.recycleType)}:${row.id}`;
        const known = new Set(current.data.recycleItems.map(identity));
        return { ...current, data: { ...current.data, recycleItems: [...current.data.recycleItems, ...next.recycleItems.filter(row => !known.has(identity(row)))], historyPage: next.historyPage, access: next.access } };
      });
    } catch (cause) {
      if (generation === dashboardReadGeneration.current) setError(cause instanceof Error ? cause.message : "无法继续加载历史记录。");
    } finally { setBusy(current => current === "history:more" ? "" : current); }
  }, [data, initialTab, setBusy, setDashboardState, setError]);

  const loadedInboxPageCount = Math.max(1, inboxPageEnds.length);
  const currentInboxPage = Math.min(inboxPage, loadedInboxPageCount);
  const inboxPageCount = loadedInboxPageCount + (data.workItemsPage?.hasMore ? 1 : 0);
  const pageStart = currentInboxPage === 1 ? 0 : inboxPageEnds[currentInboxPage - 2];
  const visibleInboxItems = data.workItems.slice(pageStart, inboxPageEnds[currentInboxPage - 1]);
  useLayoutEffect(() => {
    const commit = inboxPageCommit.current;
    if (!commit || (initialTab === "inbox" && commit.page !== currentInboxPage)) return;
    inboxPageCommit.current = null;
    if (initialTab === "inbox") {
      const first = listRef.current?.querySelector<HTMLAnchorElement>(".ops-detail-trigger");
      first?.focus({ preventScroll: true });
      const grid = listRef.current?.closest(".ops-inbox-grid");
      if (grid && grid.getBoundingClientRect().top < 0) grid.scrollIntoView({ block: "start", behavior: "instant" });
    }
    commit.resolve(initialTab === "inbox");
  }, [currentInboxPage, initialTab]);
  useEffect(() => () => {
    inboxFilterVersion.current += 1;
    inboxPageCommit.current?.resolve(false);
    inboxPageCommit.current = null;
  }, []);
  async function changeInboxPage(nextPage: number): Promise<boolean> {
    if (initialTab !== "inbox" || busyRef.current || inboxPaging.current || nextPage === currentInboxPage) return false;
    inboxPaging.current = true;
    setInboxPageLoading(true);
    const generation = dashboardReadGeneration.current;
    const filterVersion = inboxFilterVersion.current;
    try {
      if (nextPage > loadedInboxPageCount) {
        const cursor = data.workItemsPage?.nextCursor;
        if (!cursor || !data.workItemsPage?.hasMore) return false;
        const baseline = dashboardBaseline(data);
        setBusy("inbox:more");
        const next = await loadDashboard(cursor);
        if (generation !== dashboardReadGeneration.current || filterVersion !== inboxFilterVersion.current) return false;
        if (!baseline.subjectId || !matchesDashboardBaseline(next, baseline)) {
          resetInboxPage();
          setInboxPageEnds([next.workItems.length]);
          setDashboardState({ tab: "inbox", data: next, loading: false });
          return false;
        }
        if (next.workItemsPage?.nextCursor === cursor) {
          setError("分页位置重复，请刷新后重试。");
          return false;
        }
        const appended = appendInboxChunk(data, next);
        setDashboardState({ tab: "inbox", data: appended, loading: false });
        if (appended.workItems.length === data.workItems.length) return false;
        setInboxPageEnds([...inboxPageEnds, appended.workItems.length]);
      }
      // Animate only after React commits the requested page, never the list that was already on screen.
      return await new Promise<boolean>((resolve) => {
        inboxPageCommit.current = { page: nextPage, resolve };
        setInboxPage(nextPage);
      });
    } catch (cause) {
      if (generation === dashboardReadGeneration.current && filterVersion === inboxFilterVersion.current) {
        if (cause instanceof InboxCursorExpired) restartInbox(cause);
        else {
          if (cause instanceof Error && (cause.cause === 401 || cause.cause === 403)) {
            resetInboxPage();
            setInboxPageEnds([]);
            setDashboardState({ tab: "inbox", data: emptyDashboard, loading: false });
          }
          setError(cause instanceof Error ? cause.message : "无法继续加载事项。");
        }
      }
      return false;
    } finally {
      setBusy(current => current === "inbox:more" ? "" : current);
      inboxPaging.current = false;
      setInboxPageLoading(false);
    }
  }
  const activeAccess = data.access;
  const canWrite = activeAccess?.canEdit === true;

  const itemBusy = Boolean(busy) && busy !== "inbox:more";
  const waitForCheckmark = useCompletionFeedback();
  function itemAccess(item: InboxTask) {
    const project = data.projects.find(entry => entry.id === item.projectId);
    const owner = hasOwnerPermissions(data.session?.role);
    const me = data.session?.username.toLowerCase();
    const creator = me === str(item.createdBy).toLowerCase();
    const related = creator || me === str(item.assignedTo).toLowerCase();
    const manager = owner || Boolean(project && data.session &&
      ["sponsor", "pm", "pmo"].includes(str(project.accessRole)) && canAdminEditProject(data.session.role, project.accessRole));
    const stored = issues[item.id];
    const issue = stored && stored.change.expectedVersion === item.version ? stored.issue : undefined;
    const writable = canWrite && data.session?.role !== "visitor" && issue?.kind !== "denied"
      && !isWorkflowWorkItem(item.sourceType) && item.itemType !== "approval"
      && item.sourceType !== "approval" && item.sourceType !== "performance";
    const edit = writable && (owner || related);
    return {
      project, issue, edit: edit && (item.status === "pending" || item.status === "snoozed"),
      transfer: edit && (!item.projectId || manager),
      remove: writable && data.access?.canDelete && (owner || creator || (item.projectId && manager)),
    };
  }

  function rememberSource(item: InboxTask, event: MouseEvent<HTMLAnchorElement>) {
    if (initialTab !== "inbox" || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const position = {
      userId: data.session?.userId, owner: inboxOwner, status: inboxScope, period: inboxPeriod, page: currentInboxPage,
      id: item.id, index: data.workItems.findIndex(row => row.id === item.id),
    };
    window.history.replaceState({ ...window.history.state, forgeInboxReturn: position }, "");
  }

  function projectHref(item: InboxTask) {
    const params = new URLSearchParams({ id: item.projectId });
    if (item.itemType === "task" && !isWorkflowWorkItem(item.sourceType)) params.set("actionId", item.id);
    return `/projects?${params}`;
  }

  useLayoutEffect(() => {
    const requested = pendingFocus.current;
    if (!requested || loading || busy || focusedItem || actionDialog) return;
    pendingFocus.current = null;
    const links = listRef.current?.querySelectorAll<HTMLAnchorElement>(".ops-detail-trigger");
    if (!links?.length) {
      activeScope.current?.focus();
      return;
    }
    const retained = [...links].find(link => link.dataset.workItemId === requested.id);
    (retained ?? links[Math.min(Math.max(requested.index - pageStart, 0), links.length - 1)]).focus();
  }, [actionDialog, busy, focusedItem, loading, pageStart, data]);

  function clearIssue(id: string) {
    setIssues(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function submitTask(item: InboxTask, change: WorkItemChange | WorkItemEdit, verifyOnly = false) {
    if (busyRef.current && busyRef.current !== "inbox:more") return;
    invalidateDashboardReads();
    setBusy(`work:${item.id}`);
    const index = data.workItems.findIndex(row => row.id === item.id);
    try {
      const result = verifyOnly ? await checkWorkItemChange(change) : await submitWorkItemChange(change);
      if ("message" in result) {
        setIssues(current => ({ ...current, [item.id]: { change, issue: result } }));
        if (result.kind !== "failed") setActionDialog(undefined);
        return;
      }
      clearIssue(item.id);
      if ("status" in change && change.status === "completed") {
        setBusy(`completed:${item.id}`);
        await waitForCheckmark();
      }
      setActionDialog(undefined);
      if (focusedItemId === item.id) closeItem();
      pendingFocus.current = { id: item.id, index };
      window.dispatchEvent(new Event("forge:work-items-changed"));
      const outcome = "title" in change ? "已保存" : "assignedTo" in change ? "已转交" : change.status === "completed" ? "已完成" : "已延后";
      setNotice(`${result.kind === "verified" ? "已核对，" : ""}“${displayWorkTitle(item.title)}”${outcome}。`);
      try {
        await refresh();
      } catch (cause) {
        setIssues(current => ({ ...current, [item.id]: { change, issue: {
          kind: "conflict", message: "操作已保存，列表未能更新。请刷新事项，不要重复提交。",
        } } }));
        setError(cause instanceof Error ? cause.message : "已保存，但列表刷新失败。");
      }
    } finally {
      setBusy("");
    }
  }

  function taskFeedback(item: InboxTask) {
    const { issue } = itemAccess(item);
    if (!issue) return null;
    return <InlineNotice className="ops-task-feedback" tone="error">
      <span>{issue.message}</span>
      {issue.kind === "unknown" ? <Button size="small" disabled={itemBusy}
        onClick={() => void submitTask(item, issues[item.id].change, true)}>核对状态</Button>
        : issue.kind !== "failed" && <Button size="small" disabled={loading || itemBusy}
          onClick={() => void refresh().then(() => clearIssue(item.id)).catch(cause => setError(cause.message))}>刷新事项</Button>}
    </InlineNotice>;
  }

  function canComplete(item: InboxTask) {
    const { edit, issue } = itemAccess(item);
    return edit && item.canCompleteHere !== 0 && (!issue || issue.kind === "failed");
  }

  async function deleteWorkItem(item: InboxTask) {
    const { id } = item;
    if (busyRef.current || !(await dialogs.confirm({
      title: `将“${displayWorkTitle(item.title)}”移入回收站？`,
      description: item.projectId ? "所属项目中的这项任务也会移除。可以从回收站恢复，历史版本会保留。" : "事项会从待办列表移除，可以从回收站恢复。",
      confirmLabel: "移入回收站",
      tone: "danger",
    })) || busyRef.current) return;
    invalidateDashboardReads();
    setBusy(`delete:${id}`);
    try {
      await parseResponse(await fetch(`/api/operations?kind=work-item&id=${encodeURIComponent(id)}`, { method: "DELETE" }));
      pendingFocus.current = { id, index: data.workItems.findIndex(row => row.id === id) };
      window.dispatchEvent(new Event("forge:work-items-changed"));
      setNotice("事项已移入回收站。");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败。");
    } finally { setBusy(""); }
  }

  async function deleteView(view: Row) {
    if (busyRef.current || !(await dialogs.confirm({
      title: "删除保存的筛选视图？",
      description: `将移除“${str(view.name)}”的筛选设置。待办事项会保留。`,
      confirmLabel: "删除视图",
      tone: "danger",
    })) || busyRef.current) return;
    const id = view.id;
    invalidateDashboardReads();
    setBusy(`view:${id}`);
    setError("");
    try {
      await parseResponse(await fetch(`/api/operations?kind=view&id=${encodeURIComponent(id)}`, { method: "DELETE" }));
      setNotice("保存视图已删除。");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "视图删除失败。"); }
    finally { setBusy(""); }
  }

  const savedViews = data.views.filter(view => str(view.scope) === "inbox");
  const focusedSource = focusedItem && sourceAction(focusedItem);
  const focusedProject = focusedItem && data.projects.find(project => project.id === focusedItem.projectId);
  const focusedMilestone = focusedProject?.milestones?.find(item => item.id === obj(focusedItem?.metadata).milestoneId);
  const activeTab = tabs.find((tab) => tab.id === initialTab) ?? tabs[0];
  const pageTitle = activeTab.label;

  return (
    <OperationsShell embedded={embedded}
      actions={returnToTrash ? <ButtonLink href={returnToTrash} variant="quiet">返回回收站</ButtonLink> :
        initialTab === "inbox" && activeAccess?.canCreate && data.session?.role !== "visitor" &&
          <CreateWorkItemButton onCreated={() => void refresh().catch(cause => setError(cause.message))} />}
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">{pageTitle}</span></>}
      className="ops-shell"
      loading={loading && initialTab !== "inbox" && !focusedItem ? (
        <div className="ops-loading">
          <div className="ops-loading-skeletons" aria-hidden="true">
            <CeramicSkeleton variant="card" />
            <CeramicSkeleton variant="card" />
            <CeramicSkeleton variant="card" />
          </div>
          <span role="status">正在汇总你的工作…</span>
        </div>
      ) : undefined}
      tabs={<Tabs className="ops-tabs ui-tabs--underline" label="运行中心功能" value={initialTab}>{tabs.map((tab) => { const Icon = tab.icon; return <TabLink href={tab.href} icon={<Icon />} key={tab.id} value={tab.id}><b>{tab.label}</b></TabLink>; })}</Tabs>}
      title={pageTitle}
    >
        <OperationsAccessBoundary access={activeAccess}>
        <section className="ops-content" data-motion-region="tab">
          <DialogPresence>{actionDialog?.action === "edit" && <WorkItemEditor
            editing={{
              item: { ...actionDialog.item, detail: str(actionDialog.item.detail) },
              busy: itemBusy,
              error: itemAccess(actionDialog.item).issue?.message,
              onConfirm: change => void submitTask(actionDialog.item, change),
            }}
            onClose={() => setActionDialog(undefined)}
          />}</DialogPresence>
          <DialogPresence>{actionDialog && actionDialog.action !== "edit" && <WorkItemActionDialog
            item={actionDialog.item} action={actionDialog.action} directory={data.directory}
            busy={itemBusy} error={itemAccess(actionDialog.item).issue?.message}
            onClose={() => setActionDialog(undefined)}
            onConfirm={change => void submitTask(actionDialog.item, change)}
          />}</DialogPresence>
          <DialogPresence>{focusedItem && (
            <Drawer size="wide" motion="smooth" open ariaLabel="事项详情" className="ops-work-detail"
              initialFocusRef={workDetailTitle} onClose={closeItem}>
              <OverlayHeader
                title="事项详情"
                deepLinkHref={itemHref(focusedItem.id)} onClose={closeItem}
              />
              <OverlayBody>
                <div className="ops-task-record" data-inbox-detail={focusedItem.id} aria-busy={itemBusy || loading}>
                  <h3 className="ops-task-heading" tabIndex={-1} ref={workDetailTitle}>{displayWorkTitle(str(focusedItem.title))}</h3>
                  <div className="ops-task-state">
                    <StatusPill value={focusedItem.status} />
                    {str(focusedItem.priority) && <span className={`ops-priority ${str(focusedItem.priority)}`}>{priorityLabel(focusedItem.priority)}</span>}
                  </div>
                  <dl className="ops-task-facts">
                    <div><dt><UserRound aria-hidden="true" />负责人</dt>
                      <dd>{str(data.directory.find(account => str(account.username).toLowerCase() === str(focusedItem.assignedTo).toLowerCase())?.displayName) || str(focusedItem.assignedTo) || "待分配"}</dd></div>
                    <div><dt><CalendarDays aria-hidden="true" />截止时间</dt><TaskDeadlineValue item={focusedItem} now={now} detail /></div>
                    <div><dt><Layers aria-hidden="true" />来源</dt><dd>{sourceLabel(focusedItem.sourceType)}</dd></div>
                    {focusedProject && <div><dt>所属项目</dt><dd>{str(focusedProject.name)}</dd></div>}
                    {focusedMilestone && <div><dt>里程碑</dt><dd>{focusedMilestone.title}</dd></div>}
                  </dl>
                  {str(focusedItem.detail) && <section className="ops-task-instructions">
                    <h3>处理说明</h3>
                    <ReadableText text={str(focusedItem.detail)} steps />
                  </section>}
                  {focusedSource && <ButtonLink href={focusedSource.href} onClick={event => rememberSource(focusedItem, event)} variant="secondary">{focusedSource.label}</ButtonLink>}
                  {focusedItem.projectId && <ButtonLink href={projectHref(focusedItem)} onClick={event => rememberSource(focusedItem, event)} variant="secondary">进入所属项目</ButtonLink>}
                  {taskFeedback(focusedItem)}
                </div>
              </OverlayBody>
              <OverlayFooter>
                {returnToTrash && <ButtonLink href={returnToTrash} variant="quiet">返回回收站</ButtonLink>}
                <Button disabled={loading || Boolean(busy)} onClick={() => { void refresh().catch(cause => setError(cause instanceof Error ? cause.message : "无法刷新事项。")); }} variant="secondary">刷新详情</Button>
                <Button onClick={closeItem} variant="quiet">关闭详情</Button>
                {initialTab === "inbox" && canComplete(focusedItem) && <CompleteButton item={focusedItem}
                  completed={busy === `completed:${focusedItem.id}`}
                  disabled={itemBusy || loading} loading={busy === `work:${focusedItem.id}`} submit={submitTask} />}
              </OverlayFooter>
            </Drawer>
          )}</DialogPresence>
          {focusedRecords && initialFocus && !loading && !focusedRecord && <p role="status">这条记录已移除或不在当前可见范围。</p>}
          {initialTab==="trash" && restoredLink && <ButtonLink href={restoredLink} variant="secondary">打开已恢复的{restored?.title}</ButtonLink>}
          {initialTab==="trash" && restored?.locationUnavailable && <p role="status">记录已恢复，查看入口暂时无法读取。</p>}
          {initialTab === "overview" && <Overview data={data} canWrite={canWrite} onOpenItem={openItem} />}

          {initialTab === "inbox" && <>
            {data.session?.userId && data.session.role !== "visitor" && data.access?.canView &&
              <Fragment key={JSON.stringify(dashboardBaseline(data))}>
                <ProbationWorkItems />
                <MySourcingTasks inbox />
              </Fragment>}
            {!loading && focusedItemId && !focusedItem && <div className="ops-focus-notice" role="status">目标事项已删除或不在当前访问范围内。<Button onClick={closeItem} variant="quiet">关闭定位</Button></div>}

            {Boolean(data.stakeholderAlerts?.length) && <section aria-label="干系人沟通提醒" className="ops-stakeholder-alerts">
              <h2>需要跟进的沟通</h2>
              {data.stakeholderAlerts?.map(alert=><article key={alert.id}><div><h3>{alert.name}</h3><p>{alert.projectName} · 已 {alert.days} 天未接触</p></div><ButtonLink href={alert.href} variant="secondary">记录接触</ButtonLink></article>)}
            </section>}
            <div className="ops-section-head ops-inbox-tools">
              <div>
                <div aria-label="待办范围" className="ops-inbox-filter" role="group">
                  {inboxOwners.map(({ value, label }) => (
                    <Button key={value} ref={inboxOwner === value ? activeScope : undefined} size="small" variant="quiet" aria-pressed={inboxOwner === value} onClick={() => applyInboxView(value, inboxScope, inboxPeriod)}>{label}</Button>
                  ))}
                </div>
                <div aria-label="待办状态" className="ops-inbox-filter" role="group">
                  <span className="sr-only">{inboxSortLabel(inboxScope)}</span>
                  {inboxStatuses.map(status => (
                    <Button key={status} size="small" variant="quiet" aria-pressed={inboxScope === status} onClick={() => applyInboxView(inboxOwner, status, status === inboxScope ? inboxPeriod : undefined)}>{inboxStatusLabels[status]}</Button>
                  ))}
                </div>
                {inboxScope === "completed" && <small className="ops-inbox-sort">最近更新优先</small>}
                {inboxPeriod && <Button className="ops-inbox-period" size="small" aria-label={periodLabel + "，清除时间筛选"}
                  onClick={() => {
                    applyInboxView(inboxOwner, inboxScope);
                    activeScope.current?.focus();
                  }}>{periodLabel}<X size={14} aria-hidden="true" /></Button>}
              </div>
            </div>
            {savedViews.length > 0 && (
              <div className="ops-saved-views">
                {savedViews.map(view => {
                  const query = obj(view.query);
                  return (
                    <span key={view.id}>
                      <Button variant="quiet" onClick={() => applyInboxView(str(query.owner) || "assigned", str(query.status) || "pending")}>{str(view.name)}</Button>
                      {canWrite && (hasOwnerPermissions(data.session?.role) || str(view.username).toLowerCase() === str(data.session?.username).toLowerCase()) && (
                        <Button aria-label={`删除视图 ${str(view.name)}`} disabled={Boolean(busy)} size="small" variant="danger" onClick={() => void deleteView(view)}>×</Button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
            <div className="ops-inbox-grid" data-motion-scope>
              {!loading && visibleInboxItems.length > 0 && <div className="ops-inbox-head" aria-hidden="true">
                <span>事项</span><span className="ops-head-project">所属项目</span><span>负责人</span>
                <span>{inboxScope === "completed" ? "截止日期" : "截止日期 ↑"}</span>
                <span>状态</span><span>操作</span>
              </div>}
              <div ref={listRef} className="ops-list ops-inbox-list" data-motion-region="page" aria-busy={loading}>
              {loading && !focusedItem ? <p role="status">正在汇总你的工作…</p> : visibleInboxItems.length ? visibleInboxItems.map(item => {
                const { project, edit, transfer, remove, issue } = itemAccess(item);
                const source = str(item.sourceType);
                const entry = sourceAction(item);
                const discussion = source === "knowledge-comment" && entry;
                const context = (source === DEPARTMENT_REVIEW_SOURCE && str(item.detail)) || sourceLabel(source);
                const assignee = data.directory.find(account => account.username.toLowerCase() === str(item.assignedTo).toLowerCase());
                const assigneeName = assignee?.displayName || item.assignedTo || "待分配";
                const showMore = (edit || transfer || remove) && (!issue || issue.kind === "failed");
                const completed = busy === `completed:${item.id}`;
                return <article className="ops-work-item" data-status={str(item.status)} data-confirmed={completed || undefined} key={item.id}>
                  <h3><Link className="ops-detail-trigger" data-work-item-id={item.id} href={itemHref(item.id)}
                    title={displayWorkTitle(item.title)} aria-label={`查看事项 ${displayWorkTitle(str(item.title))}`} onClick={event => openItem(event, item.id)}><span>{displayWorkTitle(str(item.title))}</span></Link></h3>
                  <div className="ops-row-meta">
                    {discussion ? <Link href={discussion.href} onClick={event => rememberSource(item, event)}>{discussion.label}</Link>
                      : <span className="ops-source-chip" title={context}>{context}</span>}
                    {str(item.priority) && <span className={`ops-priority ${str(item.priority)}`}>{priorityLabel(item.priority)}</span>}
                  </div>
                  <div className="ops-row-project">
                    {project ? <Link href={projectHref(item)} title={str(project.name)} onClick={event => rememberSource(item, event)}>
                      {str(project.name)}
                    </Link> : item.projectId ? "所属项目" : "个人待办"}
                  </div>
                  <span className="ops-row-owner" title={assigneeName}><span className="sr-only">负责人 </span>{assigneeName}</span>
                  <dl className="ops-row-date"><dt className="sr-only">{item.status === "snoozed" ? "延后至" : "截止"}</dt><TaskDeadlineValue item={item} now={now} /></dl>
                  <div className="ops-row-status">{!completed && <StatusPill value={item.status} />}</div>
                  <div className="ops-actions">
                    {entry && !discussion && <ButtonLink className="ops-workflow-entry" href={entry.href} size="small"
                      onClick={event => rememberSource(item, event)}
                      variant={isWorkflowWorkItem(source) && item.status !== "completed" ? "primary" : "quiet"}>
                      {entry.label}<ArrowRight size={14} aria-hidden="true" />
                    </ButtonLink>}
                    {canComplete(item) && <CompleteButton item={item} completed={completed} disabled={itemBusy || loading}
                      loading={busy === `work:${item.id}` && !actionDialog} submit={submitTask} />}
                    {showMore && <Menu side="top" portal actionId="work-item-actions" className="ops-action-menu" surfaceClassName="ops-work-menu-surface"
                      label="更多" triggerContent={<Ellipsis size={16} aria-hidden="true" />}>
                      {edit && <MenuItem disabled={Boolean(busy) || loading}
                        onSelect={() => setActionDialog({ item, action: "edit" })}>编辑事项</MenuItem>}
                      {edit && <MenuItem actionId="snooze-work-item" disabled={Boolean(busy) || loading}
                        onSelect={() => setActionDialog({ item, action: "delay" })}>延后 3 天</MenuItem>}
                      {transfer && <MenuItem disabled={Boolean(busy) || loading}
                        onSelect={() => setActionDialog({ item, action: "transfer" })}>转交事项</MenuItem>}
                      {remove && <MenuItem actionId="recycle-work-item" disabled={Boolean(busy) || loading} tone="danger" onSelect={() => void deleteWorkItem(item)}>移入回收站</MenuItem>}
                    </Menu>}
                  </div>
                  {!actionDialog && !focusedItem && taskFeedback(item)}
                </article>;
              }) : <Empty title="没有符合条件的待办" note="" />}</div>
              {data.workItemsPage?.hasMore && inboxPageLoading && <p role="status">正在读取下一页待办…</p>}
              {inboxPageCount > 1 && <CursorPagination
                disabled={Boolean(busy) || inboxPageLoading}
                label="待办分页"
                summary={`已加载 ${data.workItems.length} 条`}
                onPageChange={changeInboxPage}
                page={currentInboxPage}
                hasNext={currentInboxPage < loadedInboxPageCount || Boolean(data.workItemsPage?.hasMore)}
              />}
            </div>
          </>}

          {initialTab === "trash" && <div className="ops-recycle">
            <div className={visibleRecycleItems.length ? "ops-list ops-list-wide" : "ops-list"}>{visibleRecycleItems.length ? visibleRecycleItems.map((item) => {
              const type = str(item.recycleType);
              const project = data.projects.find((entry) => entry.id === item.projectId);
              return <article className="ops-item ops-recycle-item" key={`${type}:${item.id}`}>
                <header>
                  <span>{type === "work-item" ? "待办" : type === "cycle" ? "周期" : type === "project" ? "项目" : "模板"}</span>
                  {!embedded && <OperationsPreviewLink href={`/trash?focus=${encodeURIComponent(item.id)}`} tab="trash"
                    focus={item.id} title="回收记录" className="ui-button">查看记录</OperationsPreviewLink>}
                </header>
                <h3 tabIndex={initialFocus === item.id ? -1 : undefined} ref={initialFocus === item.id ? focusedHeading : undefined}>
                  {str(item.recycleTitle)}
                </h3>
                <p>{project ? `所属项目：${str(project.name)}` : type === "project" ? "项目及其关联工作" : type === "template" ? "模板资产" : "个人事项"}</p>
                <dl>
                  <div><dt>移入时间</dt><dd>{fmtDate(item.recycledAt)}</dd></div>
                  {type === "cycle" && <div><dt>恢复后</dt><dd>暂停</dd></div>}
                </dl>
                {(canWrite || project) && <div className="ops-actions">
                  {project && <ButtonLink variant="quiet" href={`/projects?id=${encodeURIComponent(project.id)}`}>打开项目</ButtonLink>}
                  {canWrite && <>
                    <Button disabled={Boolean(busy)} onClick={() => mutate("PATCH", { kind: "recycle", id: item.id, entityType: type },
                      type === "cycle" ? "周期已恢复为暂停状态。" : "对象已从回收站恢复。")}>
                      {busy === `PATCH:recycle:${item.id}` ? "恢复中…" : "恢复"}
                    </Button>
                    <Button className="is-danger" disabled={Boolean(busy)} onClick={() => void purgeRecycleItem(item, type)} variant="danger">
                      {busy === `DELETE:recycle:${item.id}` ? "删除中…" : "彻底删除"}
                    </Button>
                  </>}
                </div>}
              </article>;
            }) : <Empty title={data.recycleItems.length || data.historyPage?.hasMore ? "未找到回收记录" : "回收站是空的"} note="" />}</div>
            {(data.historyPage?.hasMore || (!embedded && canWrite)) && <div className="ops-recycle-footer">
              {data.historyPage?.hasMore && <Button disabled={Boolean(busy)} loading={busy === "history:more"} onClick={() => { void loadMoreHistory(); }} variant="secondary">继续加载回收记录</Button>}
              {!embedded && canWrite && <Button disabled={!visibleRecycleItems.length || Boolean(busy)}
                icon={<Trash2 size={16} />} onClick={() => void purgeAllRecycleItems()} variant="danger">
                {busy === "DELETE:recycle:all" ? "删除中…" : "清空回收站"}
              </Button>}
            </div>}
          </div>}
        </section>
        </OperationsAccessBoundary>
    </OperationsShell>
  );
}

function OperationsShell({ embedded, children, loading, ...props }: PageShellProps & { embedded: boolean }) {
  return embedded ? <div className="ops-shell ops-embedded">{loading || children}</div> : <PageShell {...props} loading={loading}>{children}</PageShell>;
}

function Overview({ data, canWrite, onOpenItem }: { data: Dashboard; canWrite: boolean; onOpenItem: (event: MouseEvent<HTMLAnchorElement>, id: string) => void }) {
  const pending = filterInboxItems(data, "assigned", "pending").length;
  const unread = data.notifications.filter(item => !str(item.readAt)).length;
  const metrics = [
    ["待我处理", pending, "/inbox?owner=assigned&status=pending", "查看待办"],
    ["未读通知", unread, "#ops-notifications", "查看通知"],
  ] as const;
  return <>
    <div className="ops-section-head"><div><h2>今天先处理什么</h2></div><ButtonLink variant="primary" href="/inbox">进入待办中心 →</ButtonLink></div>
    <div className="ops-metrics">{metrics.map(([label, value, href, note], index) => (
      <SpotlightCard key={label} className="ops-metric-card" staggerIndex={index}>
        <Link href={href}><span>{label}</span><b><OdometerNumber value={value} /></b><small>{note} →</small></Link>
      </SpotlightCard>
    ))}</div>
    <div className="ops-overview-grid">
      <section><div className="ops-panel-title"><h3>最近待办</h3><Link href="/inbox">全部</Link></div><HoverTrackList itemSelector="a.ops-compact-row">{data.workItems.slice(0, 5).map((item) => <Link className="ops-compact-row" href={`/inbox?focus=${encodeURIComponent(item.id)}`} key={item.id} onClick={event => onOpenItem(event, item.id)}><StatusPill value={item.status} /><b>{displayWorkTitle(str(item.title))}</b><small>{taskDeadline(str(item.dueAt), str(item.status)).label}</small></Link>)}</HoverTrackList>{!data.workItems.length && <Empty title="当前没有待办" note="" />}</section>
      <section id="ops-notifications"><div className="ops-panel-title"><h3>通知与更新</h3><span><OdometerNumber value={unread} /> 未读</span></div><HoverTrackList itemSelector="a.ops-compact-row">{data.notifications.slice(0, 5).map((item) => <Link className="ops-compact-row" href={str(item.href) || "/inbox"} key={item.id} onClick={canWrite ? () => { if (str(item.kind) === "project" && !str(item.readAt)) void fetch("/api/operations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "notification", id: item.id, projectId: item.projectId }) }); } : undefined}><StatusPill value={str(item.readAt) ? "completed" : "pending"} /><b>{displayWorkTitle(str(item.title))}</b><small>{fmtDate(item.createdAt)}</small></Link>)}</HoverTrackList>{!data.notifications.length && <Empty title="暂无新通知" note="" />}</section>
    </div>
  </>;
}
