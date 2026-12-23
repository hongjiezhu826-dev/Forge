"use client";

import { displayWorkTitle } from "../../../lib/recordTitle";
import { CalendarDays, CheckCircle2, ChevronRight, RefreshCw, Send, UserRound } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { InboxFilter } from "../../../db/operationInbox";
import { useOverlayQueryParam } from "../../../lib/client/useOverlayQueryParam";
import { viewportTarget } from "../../../lib/mobile/edgeRouting";
import { dashboardBaseline, inboxView, matchesDashboardBaseline, type InboxIdentity } from "../../operations/inboxFilters";
import { CreateWorkItemButton } from "../../operations/CreateWorkItemButton";
import { canAdminEditProject } from "../../auth/roles";
import { WorkItemControls } from "../../today/CompleteWorkItem";
import { MobileInboxTask, WorkDeadline, type WorkItemRow } from "./MobileInboxTask";
import { MobileTaskFilters } from "./MobileTaskFilters";
import type { PrivateMessage } from "../../../db/messages";
import { ReadableText } from "../../components/ui/ReadableText";
import { CandidateMessageCard } from "../../messages/CandidateMessageCard";
import { useMobileDraft } from "../MobileDrafts";
import { mobileRecruitmentHref } from "../recruitment/recruitmentRoute";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import { isWorkflowWorkItem } from "../../../lib/operations/workItemPolicy";
import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { useMobileLivePill } from "../../components/ui/mobile/MobileLivePill";
import { MobileButton, MobileIconButton, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { MobileSubpageFrame } from "../../components/ui/mobile/MobileSubpageFrame";
import { SegmentedControl } from "../../components/ui/mobile/SegmentedControl";

export type MobileInboxSection = "tasks" | "approvals" | "messages";

type TaskPage = InboxIdentity & {
  workItems: WorkItemRow[];
  cursor: string;
  focusedWorkItem: WorkItemRow | null;
  projects: { id: string; name: string; accessRole: string }[];
  directory: { username: string; displayName: string }[];
};
const emptyTasks: TaskPage = {
  workItems: [], cursor: "", focusedWorkItem: null, projects: [], directory: [],
  access: { state: "read-only", canView: false, canEdit: false, canDelete: false, canCreate: false },
  session: { userId: "", username: "", role: "" },
};

function taskParams({ owner, status, period }: InboxFilter, params: URLSearchParams) {
  params.set("owner", owner);
  params.set("status", status);
  if (period) params.set("period", period);
  else params.delete("period");
}

function tasksUrl(filter: InboxFilter, cursor = "") {
  const params = new URLSearchParams({ tab: "inbox" });
  taskParams(filter, params);
  const focus = new URLSearchParams(window.location.search).get("focus");
  if (focus && !cursor) params.set("focus", focus);
  if (cursor) params.set("cursor", cursor);
  return "/api/operations?" + params;
}

async function readTaskPage(response: Response): Promise<TaskPage> {
  if (!response.ok) throw new Error("待办读取失败，请重试。");
  const { workItems, workItemsPage, focusedWorkItem, access, projects, directory, session } = await response.json() as Omit<TaskPage, "cursor"> & {
    workItemsPage: { nextCursor: string };
  };
  return { workItems, cursor: workItemsPage.nextCursor, focusedWorkItem, access, projects, directory, session };
}

function appendTasks(current: TaskPage, next: TaskPage) {
  const known = new Set(current.workItems.map(item => item.id));
  return {
    ...next, focusedWorkItem: current.focusedWorkItem,
    workItems: [...current.workItems, ...next.workItems.filter(item => !known.has(item.id))],
  };
}

type ProbationTaskRow = {
  key: string;
  title: string;
  employeeName?: string;
  dueOn?: string;
};

type ApprovalRow = {
  id: string;
  title: string;
  status: string;
  entityType?: string;
  requesterUsername?: string;
  approverUsername?: string;
  evidence?: string;
  dueAt?: string;
  version?: number;
};

type ThreadRow = {
  partnerUsername: string;
  partnerDisplayName?: string;
  unreadCount: number;
  lastMessage: string;
  lastMessageAt: string;
};


function formatShortTime(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export type MobileInboxClientProps = {
  currentUsername: string;
  isVisitor: boolean;
  canEditOperations: boolean;
  isOwner: boolean;
  canViewProbation: boolean;
  initialSection: MobileInboxSection;
  initialTaskFilter: InboxFilter;
  initialPartner: string;
};

export function MobileInboxClient({
  currentUsername,
  isVisitor,
  canEditOperations,
  isOwner,
  canViewProbation,
  initialSection,
  initialTaskFilter,
  initialPartner,
}: MobileInboxClientProps) {
  const { showPill } = useMobileLivePill();
  const [section, setSection] = useState<MobileInboxSection>(initialSection);
  const [taskFilter, setTaskFilter] = useState(initialTaskFilter);
  const [taskPage, setTaskPage] = useState(emptyTasks);
  const { workItems, cursor, focusedWorkItem, access, projects, directory, session } = taskPage;
  const taskRequest = useRef<AbortController | null>(null);
  const [taskLoading, setTaskLoading] = useState(!isVisitor);
  const [taskError, setTaskError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const keepRows = useRef(0);

  useEffect(() => {
    if (isVisitor) return;
    const controller = new AbortController();
    taskRequest.current = controller;
    const { signal } = controller;
    async function readTasks() {
      const page = await readTaskPage(await tenantFetch(tasksUrl(taskFilter), { cache: "no-store", signal }));
      let current = page;
      while (current.cursor && current.workItems.length < keepRows.current) {
        const response = await tenantFetch(tasksUrl(taskFilter, current.cursor), { cache: "no-store", signal });
        if (response.status === 409) {
          showPill({ label: "分页位置已变更，已返回第一页", tone: "warning" });
          return page;
        }
        const next = await readTaskPage(response);
        if (!matchesDashboardBaseline(next, dashboardBaseline(page))) throw new Error("账号或权限已变化，请重新读取待办。");
        if (current.cursor === next.cursor) throw new Error("分页位置重复，请刷新后重试。");
        current = appendTasks(current, next);
      }
      return current;
    }
    void readTasks()
      .then(page => {
        if (!signal.aborted) {
          keepRows.current = 0;
          setTaskPage(page);
        }
      })
      .catch(error => {
        if (!signal.aborted) setTaskError(error instanceof TypeError || error instanceof SyntaxError
          ? "待办读取失败，请检查网络后重试。" : error.message);
      })
      .finally(() => {
        if (!signal.aborted) setTaskLoading(false);
      });
    return () => controller.abort();
  }, [taskFilter, revision, isVisitor, showPill]);

  const refreshTasks = useCallback(() => {
    if (isVisitor) return;
    taskRequest.current?.abort();
    setLoadingMore(false);
    setTaskLoading(true);
    setTaskError("");
    setTaskPage(emptyTasks);
    setRevision(revision => revision + 1);
  }, [isVisitor]);

  const { value: openTaskId, open: setTaskFocus, close: closeTask } = useOverlayQueryParam("focus");
  const openTask = section === "tasks" && openTaskId
    ? workItems.find(item => item.id === openTaskId) ?? (focusedWorkItem?.id === openTaskId ? focusedWorkItem : null)
    : null;

  function openDetail(id: string) {
    window.history.pushState(window.history.state, "", window.location.href);
    setTaskFocus(id);
  }

  function chooseTaskFilter(filter: InboxFilter) {
    if (filter.owner === taskFilter.owner && filter.status === taskFilter.status && filter.period === taskFilter.period) return;
    const url = new URL(window.location.href);
    url.searchParams.set("section", "tasks");
    taskParams(filter, url.searchParams);
    url.searchParams.delete("focus");
    window.history.replaceState(window.history.state, "", url);
    if (openTaskId) closeTask();
    keepRows.current = 0;
    setTaskFilter(filter);
    refreshTasks();
  }

  function chooseSection(next: MobileInboxSection) {
    if (next === section) return;
    const url = new URL(window.location.href);
    url.search = new URLSearchParams({ section: next }).toString();
    if (next === "tasks") taskParams(taskFilter, url.searchParams);
    const target = viewportTarget(url, window.matchMedia("(width < 768px)").matches);
    if (target) {
      window.location.replace(target);
      return;
    }
    window.history.replaceState(window.history.state, "", url);
    if (openTaskId) closeTask();
    setSection(next);
  }

  useEffect(() => {
    if (isVisitor) return;
    function restore() {
      const params = new URLSearchParams(window.location.search);
      const section = params.get("section");
      setSection(section === "messages" || section === "approvals" ? section : "tasks");
      if (section === "messages" || section === "approvals") return;
      const next = inboxView(params.get("owner"), params.get("status"), params.get("period"), "open");
      if (next.owner !== taskFilter.owner || next.status !== taskFilter.status || next.period !== taskFilter.period) {
        keepRows.current = 0;
        setTaskFilter(next);
        refreshTasks();
      }
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [isVisitor, refreshTasks, taskFilter]);

  const [probationTasks, setProbationTasks] = useState<ProbationTaskRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [loading, setLoading] = useState(true);

  const approvalInput = useRef<HTMLTextAreaElement>(null);
  const submittingApproval = useRef(false);
  const [approvalSaving, setApprovalSaving] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const [reviewNeeded, setReviewNeeded] = useState("");
  const [approvalWritable, setApprovalWritable] = useState(canEditOperations);
  const [activeApproval, setActiveApproval] = useState<ApprovalRow | null>(null);
  const [approvalComment, setApprovalComment, clearApproval] = useMobileDraft(
    JSON.stringify(["approval", activeApproval?.id, activeApproval?.version]),
  );
  const requester = directory.find(person =>
    person.username.toLowerCase() === activeApproval?.requesterUsername?.toLowerCase());
  const isAssignedApprover = activeApproval?.approverUsername?.toLowerCase() === currentUsername.toLowerCase();
  const canDecide = canEditOperations && approvalWritable && (activeApproval?.entityType === "recruitment-offer"
    ? isAssignedApprover && activeApproval.requesterUsername?.toLowerCase() !== currentUsername.toLowerCase()
    : isAssignedApprover || isOwner);

  const [activePartner, setActivePartner] = useState<string>(initialPartner);
  const openPartner = useRef(initialPartner);
  const [chatMessages, setChatMessages] = useState<PrivateMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(Boolean(initialPartner));
  const [chatError, setChatError] = useState("");
  const [chatInput, setChatInput, clearMessage] = useMobileDraft("message:" + activePartner.toLowerCase());
  const [sendError, setSendError] = useState("");
  const [chatSending, setChatSending] = useState(false);

  const fetchInboxData = useCallback(async () => {
    const [appRes, probRes, msgRes] = await Promise.all([
      !isVisitor ? tenantFetch("/api/operations?tab=approvals", { cache: "no-store" }) : Promise.resolve(null),
      canViewProbation ? tenantFetch("/api/probation/tasks?page=1&pageSize=20", { cache: "no-store" }) : Promise.resolve(null),
      tenantFetch("/api/messages", { cache: "no-store" }),
    ]);

    const nextApprovals = appRes?.ok
      ? ((await appRes.json()) as { approvals: ApprovalRow[] }).approvals.filter(item => item.status === "pending")
      : null;
    const nextProbation = probRes && probRes.ok
      ? ((await probRes.json()) as { tasks?: ProbationTaskRow[] }).tasks ?? []
      : null;
    const nextThreads = msgRes.ok
      ? ((await msgRes.json()) as { threads?: ThreadRow[] }).threads ?? []
      : null;
    return { nextApprovals, nextProbation, nextThreads };
  }, [canViewProbation, isVisitor]);

  const updateApprovals = useCallback((items: ApprovalRow[] | null) => {
    if (isVisitor) return;
    if (items) setApprovals(items);
    setApprovalError(items ? "" : "审批列表未能加载，请刷新后重试。");
  }, [isVisitor]);

  const loadInbox = useCallback(async () => {
    refreshTasks();
    setLoading(true);
    try {
      const next = await fetchInboxData();
      updateApprovals(next.nextApprovals);
      if (next.nextProbation) setProbationTasks(next.nextProbation);
      if (next.nextThreads) setThreads(next.nextThreads);
    } catch {
      updateApprovals(null);
      showPill({ label: "未能刷新审批与私信，请重试。", tone: "danger" });
    } finally {
      setLoading(false);
    }
  }, [fetchInboxData, refreshTasks, showPill, updateApprovals]);

  useEffect(() => {
    let cancelled = false;
    void fetchInboxData()
      .then((next) => {
        if (cancelled) return;
        updateApprovals(next.nextApprovals);
        if (next.nextProbation) setProbationTasks(next.nextProbation);
        if (next.nextThreads) setThreads(next.nextThreads);
      })
      .catch(() => {
        if (cancelled) return;
        updateApprovals(null);
        showPill({ label: "未能读取审批与私信，请重试。", tone: "danger" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [fetchInboxData, showPill, updateApprovals]);

  async function loadNextTasks() {
    const { signal } = taskRequest.current!;
    setLoadingMore(true);
    try {
      const response = await tenantFetch(tasksUrl(taskFilter, cursor), { cache: "no-store", signal });
      if (signal.aborted) return;
      if (response.status === 409) {
        showPill({ label: "待办已变更，正在刷新", tone: "warning" });
        refreshTasks();
        return;
      }
      if (response.status === 401 || response.status === 403) {
        setTaskPage(emptyTasks);
        setTaskError(response.status === 401 ? "登录已失效，请重新登录。" : "当前账号无权查看这些待办。");
        return;
      }
      const next = await readTaskPage(response);
      if (signal.aborted) return;
      if (!matchesDashboardBaseline(next, dashboardBaseline(taskPage))) {
        setTaskPage(emptyTasks);
        setTaskError("账号或权限已变化，请重新读取待办。");
        return;
      }
      if (next.cursor === cursor) {
        showPill({ label: "分页位置重复，请刷新后重试。", tone: "warning" });
        return;
      }
      setTaskPage(appendTasks(taskPage, next));
    } catch {
      if (!signal.aborted) showPill({ label: "读取更多待办失败，请重试", tone: "danger" });
    } finally {
      if (!signal.aborted) setLoadingMore(false);
    }
  }

  function selectThread(partner: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("section", "messages");
    if (partner) url.searchParams.set("with", partner);
    else url.searchParams.delete("with");
    window.history.replaceState(window.history.state, "", url);
    openPartner.current = partner;
    setActivePartner(partner);
    setChatMessages([]);
    setSendError("");
    setChatError("");
    setChatLoading(Boolean(partner));
  }

  useEffect(() => {
    if (!activePartner) return;
    const controller = new AbortController();
    async function loadThread() {
      const response = await tenantFetch(`/api/messages?with=${encodeURIComponent(activePartner)}`, {
        cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw new Error("暂时无法读取这段对话。");
      const data = await response.json() as { messages: PrivateMessage[]; threads: ThreadRow[]; degraded: boolean };
      if (!controller.signal.aborted) {
        setChatMessages(data.messages);
        if (!data.degraded) setThreads(data.threads);
        else setChatError("私信数据暂未完整更新。");
      }
    }
    void loadThread().catch(error => {
      if (!controller.signal.aborted) setChatError(error instanceof Error ? error.message : "暂时无法读取这段对话。");
    }).finally(() => {
      if (!controller.signal.aborted) setChatLoading(false);
    });
    return () => controller.abort();
  }, [activePartner]);

  const focusAfterEdit = useRef<{ id: string; index: number } | null>(null);
  useLayoutEffect(() => {
    const focus = focusAfterEdit.current;
    if (!focus || taskLoading || taskError || loading) return;
    focusAfterEdit.current = null;
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(".m-inbox-list [data-task-id]")];
    const retained = buttons.find(node => node.dataset.taskId === focus.id);
    (retained ?? buttons[Math.min(focus.index, buttons.length - 1)] ?? document.querySelector<HTMLButtonElement>(".m-inbox-filter-button"))?.focus();
  }, [workItems, taskLoading, taskError, loading]);

  function afterTaskChange(id: string) {
    const index = workItems.findIndex(item => item.id === id);
    focusAfterEdit.current = { id, index: Math.max(index, 0) };
    keepRows.current = workItems.length;
    if (openTaskId === id) closeTask();
    refreshTasks();
  }

  function taskRow(item: WorkItemRow, detailOnly = false) {
    const me = currentUsername.toLowerCase();
    const creator = item.createdBy.toLowerCase() === me;
    const related = isOwner || creator || item.assignedTo.toLowerCase() === me;
    const available = canEditOperations && access.canEdit && related && item.canCompleteHere === 1
      && (item.status === "pending" || item.status === "snoozed") && !isWorkflowWorkItem(item.sourceType);
    const project = projects.find(row => row.id === item.projectId);
    const manager = isOwner || Boolean(project && ["sponsor", "pm", "pmo"].includes(project.accessRole) &&
      canAdminEditProject(session.role, project.accessRole));
    const assignee = directory.find(account => account.username.toLowerCase() === item.assignedTo.toLowerCase());
    const content = <MobileInboxTask key={item.id} item={item} assignee={assignee?.displayName || item.assignedTo || "待分配"}
      project={project?.name} showSnoozed={taskFilter.status === "open"} selected={openTaskId === item.id}
      detailOnly={detailOnly} onOpen={() => openDetail(item.id)} onClose={closeTask} />;
    return available ? <WorkItemControls key={item.id + ":" + item.version} item={item}
      canTransfer={!item.projectId || manager} canRemove={access.canDelete && (creator || isOwner || Boolean(item.projectId && manager))}
      onRefresh={afterTaskChange} mobileFeedback={label => showPill({ label, tone: "positive" })}>
      {content}
    </WorkItemControls> : content;
  }

  async function decideApproval(approval: ApprovalRow, status: "approved" | "rejected") {
    if (submittingApproval.current) throw new Error("正在提交审批，请稍候。");
    const comment = approvalComment.trim();
    if (approval.entityType === "recruitment-offer" && status === "rejected" && !comment) {
      approvalInput.current?.focus();
      throw new Error("请填写驳回原因。");
    }
    submittingApproval.current = true;
    setApprovalSaving(true);
    try {
      const body: Record<string, unknown> = { kind: "approval", id: approval.id, status, comment };
      if (approval.entityType === "recruitment-offer") {
        body.expectedVersion = approval.version;
        body.requestKey = crypto.randomUUID();
      }
      const response = await tenantFetch("/api/operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        if ([401, 403, 409].includes(response.status) || response.status >= 500) setReviewNeeded(approval.id);
        const payload = await response.json() as { error?: string };
        throw new Error(payload.error || "审批提交失败");
      }
      setApprovals(current => current.filter(entry => entry.id !== approval.id));
      clearApproval();
      setActiveApproval(null);
      refreshTasks();
      window.dispatchEvent(new Event("forge:work-items-changed"));
      showPill({ label: status === "approved" ? "审批已通过" : "审批已驳回", tone: status === "approved" ? "positive" : "warning" });
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) {
        setReviewNeeded(approval.id);
        throw new Error("未能确认审批结果，请刷新后核对。");
      }
      throw error;
    } finally {
      submittingApproval.current = false;
      setApprovalSaving(false);
    }
  }

  async function checkApproval(id: string) {
    setApprovalSaving(true);
    try {
      const response = await tenantFetch("/api/operations?tab=approvals", { cache: "no-store" });
      if (!response.ok) throw new Error("暂时无法查询审批结果，请稍后重试。");
      const { approvals, access } = await response.json() as { approvals: ApprovalRow[]; access: { canEdit: boolean } };
      const pending = approvals.filter(item => item.status === "pending");
      const current = pending.find(item => item.id === id);
      setApprovals(pending);
      setApprovalWritable(access.canEdit);
      setActiveApproval(current ?? null);
      setReviewNeeded("");
      refreshTasks();
      window.dispatchEvent(new Event("forge:work-items-changed"));
      if (!current) showPill({ label: "该单据已不在待审批列表", tone: "warning" });
    } catch (error) {
      reportApprovalError(error);
    } finally {
      setApprovalSaving(false);
    }
  }

  function reportApprovalError(error: unknown) {
    showPill({
      label: error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError)
        ? error.message : "审批提交失败，请稍后重试。",
      tone: "danger",
    });
  }

  async function sendChatMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = chatInput.trim();
    if (!activePartner || !content || chatSending) return;
    function reportFailure(label: string) {
      if (openPartner.current === activePartner) setSendError(label);
      else showPill({ label, tone: "danger" });
    }
    setSendError("");
    setChatSending(true);
    try {
      const response = await tenantFetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: activePartner, content }),
      });
      const { message, error } = await response.json() as { message?: PrivateMessage; error?: string };
      if (!response.ok || !message) {
        reportFailure(error || "发送私信失败");
        return;
      }
      clearMessage();
      if (openPartner.current === activePartner) setChatMessages(current => [...current, message]);
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error;
      reportFailure("未能确认发送结果，请核对对话。");
    } finally {
      setChatSending(false);
    }
  }

  const unreadTotal = threads.reduce((sum, item) => sum + item.unreadCount, 0);
  const segments: { value: MobileInboxSection; label: string; count?: number }[] = [
    ...(!isVisitor ? [
      { value: "tasks" as const, label: "待办", count: !taskLoading && !taskError && !cursor ? workItems.length : undefined },
      { value: "approvals" as const, label: "审批", count: loading || approvalError ? undefined : approvals.length },
    ] : []),
    { value: "messages", label: "私信", count: unreadTotal > 0 ? unreadTotal : undefined },
  ];

  const activeThread = threads.find((t) => t.partnerUsername.toLowerCase() === activePartner.toLowerCase());

  return (
    <>
      <MobileScrollShell
        headerRight={(
          <div className="m-inbox-tools">
          {section === "tasks" && access.canCreate && <CreateWorkItemButton iconOnly onCreated={refreshTasks} />}
          <MobileIconButton aria-label="刷新待办与私信" disabled={loading || taskLoading || loadingMore} onClick={() => void loadInbox()}>
            <RefreshCw size={18} />
          </MobileIconButton>
          </div>
        )}
        title="待办中心"
      >
        {segments.length > 1 && (
          <SegmentedControl
            ariaLabel="待办分类切换"
            onChange={chooseSection}
            options={segments}
            value={section}
          />
        )}

        {loading ? (
          <section className="m-card m-inbox-empty"><p>正在加载…</p></section>
        ) : null}

        {!loading && section === "tasks" && !isVisitor && (
          <>
            <section className="m-card m-stagger-item m-inbox-tasks">
              <MobileTaskFilters filter={taskFilter} disabled={loadingMore} onApply={chooseTaskFilter} />
              {!taskLoading && !taskError && openTaskId && !openTask && (
                <div className="m-inbox-missing" role="status">
                  目标事项已删除或不在当前访问范围内。
                  <MobileButton onClick={closeTask} size="sm" variant="quiet">关闭定位</MobileButton>
                </div>
              )}

              {taskLoading ? <p className="m-inbox-empty" role="status">正在读取待办…</p> : taskError ? (
                <div className="m-inbox-empty" role="alert">{taskError}<MobileButton onClick={refreshTasks}>重新读取</MobileButton></div>
              ) : workItems.length === 0 ? (
                <div className="m-inbox-empty">
                  <CheckCircle2 size={22} />
                  <span>当前筛选下没有待办</span>
                </div>
              ) : (
                <div className="m-inbox-list">
                  {workItems.map(item => taskRow(item))}
                </div>
              )}
              {cursor && (
                <MobileButton className="m-inbox-more" fullWidth loading={loadingMore} onClick={() => void loadNextTasks()}>
                  加载更多待办
                </MobileButton>
              )}
            </section>

            {probationTasks.length > 0 && (
              <section className="m-card m-stagger-item">
                <header className="m-inbox-head">
                  <h2 className="m-section-title">试用期跟进任务</h2>
                  <span className="m-badge m-badge--warning m-num">{probationTasks.length}</span>
                </header>
                <div className="m-inbox-list">
                  {probationTasks.map((task) => (
                    <div className="m-tile m-inbox-row" key={task.key}>
                      <div className="m-inbox-row__main">
                        <strong className="m-inbox-row__title">{displayWorkTitle(task.title)}</strong>
                        <p className="m-inbox-row__sub">{task.employeeName || "试用期事项"}</p>
                      </div>
                      {task.dueOn ? <span className="m-badge m-badge--neutral m-num">{task.dueOn}</span> : null}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {!loading && section === "approvals" && !isVisitor && (
          <section className="m-card m-stagger-item">
            <header className="m-inbox-head">
              <h2 className="m-section-title">待审批单据</h2>
            </header>
            {approvalError ? <div className="m-inbox-empty" role="alert">
              {approvalError}<MobileButton onClick={() => void loadInbox()}>重新读取</MobileButton>
            </div> : approvals.length === 0 ? (
              <div className="m-inbox-empty">
                <CheckCircle2 size={22} />
                <span>暂无待审批单据</span>
              </div>
            ) : (
              <div className="m-inbox-list">
                {approvals.map((item) => (
                  <MobileRowButton
                    className="m-tile m-inbox-row"
                    key={item.id}
                    aria-haspopup="dialog"
                    onClick={() => setActiveApproval(item)}
                  >
                    <div className="m-inbox-row__main">
                      <strong className="m-inbox-row__title">{displayWorkTitle(item.title)}</strong>
                      <p className="m-inbox-row__sub">发起人 {item.requesterUsername || "—"}</p>
                      {item.dueAt && <WorkDeadline item={item} />}
                    </div>
                    <ChevronRight size={18} />
                  </MobileRowButton>
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && section === "messages" && (
          <section className="m-card m-stagger-item">
            <header className="m-inbox-head">
              <h2 className="m-section-title">站内私信</h2>
              {unreadTotal > 0 && <span className="m-badge m-badge--danger m-num">{unreadTotal} 未读</span>}
            </header>
            {threads.length === 0 ? (
              <div className="m-inbox-empty"><span>暂无站内私信会话</span></div>
            ) : (
              <div className="m-inbox-list">
                {threads.map((thread) => (
                  <MobileRowButton
                    className="m-tile m-inbox-row"
                    key={thread.partnerUsername}
                    onClick={() => selectThread(thread.partnerUsername)}
                  >
                    <span aria-hidden="true" className="m-inbox-avatar">
                      {(thread.partnerDisplayName || thread.partnerUsername).slice(0, 1)}
                    </span>
                    <div className="m-inbox-row__main">
                      <div className="m-inbox-row__top">
                        <strong className="m-inbox-row__title">
                          {thread.partnerDisplayName || thread.partnerUsername}
                        </strong>
                        <span className="m-inbox-row__time m-num">{formatShortTime(thread.lastMessageAt)}</span>
                      </div>
                      <p className="m-inbox-row__sub">{thread.lastMessage || "点击查看消息"}</p>
                    </div>
                    {thread.unreadCount > 0 ? (
                      <span className="m-badge m-badge--danger m-num">{thread.unreadCount}</span>
                    ) : (
                      <ChevronRight size={18} />
                    )}
                  </MobileRowButton>
                ))}
              </div>
            )}
          </section>
        )}
      </MobileScrollShell>

      {openTask && !workItems.includes(openTask) && taskRow(openTask, true)}

      <MobileSheet
        footer={
          activeApproval && reviewNeeded === activeApproval.id ? (
            <MobileButton fullWidth loading={approvalSaving} onClick={() => void checkApproval(activeApproval.id)}>刷新审批状态</MobileButton>
          ) : activeApproval && canDecide ? (
            <div className="m-inbox-approval-actions">
              <HoldConfirmButton
                disabled={approvalSaving}
                chargingLabel="按住确认"
                confirmedLabel="已通过"
                label="长按通过"
                onError={reportApprovalError}
                onConfirm={() => decideApproval(activeApproval, "approved")}
                tone="positive"
              />
              <HoldConfirmButton
                disabled={approvalSaving}
                chargingLabel="按住确认"
                confirmedLabel="已驳回"
                label="长按驳回"
                onError={reportApprovalError}
                onConfirm={() => decideApproval(activeApproval, "rejected")}
                tone="danger"
              />
            </div>
          ) : undefined
        }
        onClose={() => { if (!approvalSaving) setActiveApproval(null); }}
        open={Boolean(activeApproval)}
        title="审批详情"
      >
        {activeApproval && (
          <div className="m-inbox-detail" aria-busy={approvalSaving}>
            <div className="m-inbox-approval-summary">
              <div className="m-inbox-record-title"><h3>{displayWorkTitle(activeApproval.title)}</h3></div>
              <dl className="m-inbox-facts">
                <div><dt><UserRound aria-hidden="true" />发起人</dt><dd>{requester?.displayName || activeApproval.requesterUsername || "—"}</dd></div>
                {activeApproval.dueAt && <div><dt><CalendarDays aria-hidden="true" />截止时间</dt><dd><WorkDeadline item={activeApproval} /></dd></div>}
              </dl>
            </div>
            {reviewNeeded === activeApproval.id && <p role="status">请先核对这张单据的最新状态。</p>}
            {activeApproval.evidence ? (
              <div className="m-tile m-inbox-evidence"><ReadableText text={activeApproval.evidence} /></div>
            ) : null}
            {canDecide ? <textarea
              ref={approvalInput} disabled={approvalSaving}
              aria-label="审批意见"
              className="m-inbox-textarea"
              onChange={(event) => setApprovalComment(event.target.value)}
              placeholder={activeApproval.entityType === "recruitment-offer" ? "驳回 Offer 时请填写原因" : "填写审批意见（选填）"}
              rows={3}
              value={approvalComment}
            /> : <p>等待 {activeApproval.approverUsername || "审批人"} 处理。</p>}
          </div>
        )}
      </MobileSheet>

      <MobileSubpageFrame
        onBack={() => selectThread("")}
        open={Boolean(activePartner)}
        subtitle={activeThread?.partnerDisplayName && activeThread.partnerDisplayName !== activePartner ? `@${activePartner}` : undefined}
        title={activeThread?.partnerDisplayName || activePartner || "私信对话"}
      >
        <div className="m-inbox-chat">
          <div className="m-inbox-chat__log">
            {chatError && <p role="status" className="m-inbox-chat__muted">{chatError}</p>}
            {chatLoading ? (
              <p className="m-inbox-chat__muted">正在加载消息…</p>
            ) : chatMessages.length === 0 ? (
              !chatError && !sendError && <p className="m-inbox-chat__muted">暂无历史消息</p>
            ) : (
              chatMessages.map((msg) => {
                const mine = msg.senderUsername.toLowerCase() === currentUsername.toLowerCase();
                return (
                  <div className="m-inbox-bubble" data-mine={mine || undefined} key={msg.id}>
                    {msg.messageType === "recruitment_card" && msg.metadata.referenceKind === "candidate" && msg.referenceId ? (
                      <CandidateMessageCard
                        className="m-inbox-candidate"
                        href={mobileRecruitmentHref({ tab: "candidates", candidateId: msg.referenceId })}
                        title={msg.metadata.title || msg.content}
                        subtitle={msg.metadata.subtitle}
                      />
                    ) : <p>{msg.content}</p>}
                    <time className="m-num">{formatShortTime(msg.createdAt)}</time>
                  </div>
                );
              })
            )}
          </div>
          <form className="m-inbox-chat__form" onSubmit={(event) => void sendChatMessage(event)}>
            {sendError && <p role="alert" className="m-inbox-chat__error">{sendError}</p>}
            <input
              aria-label="输入私信内容"
              className="m-inbox-chat__input"
              disabled={chatSending}
              onChange={(event) => {
                setSendError("");
                setChatInput(event.target.value);
              }}
              placeholder="输入消息…"
              type="text"
              value={chatInput}
            />
            <MobileButton
              disabled={chatSending || !chatInput.trim()}
              icon={<Send size={15} />}
              loading={chatSending}
              size="sm"
              type="submit"
              variant="brand"
            >
              发送
            </MobileButton>
          </form>
        </div>
      </MobileSubpageFrame>
    </>
  );
}
