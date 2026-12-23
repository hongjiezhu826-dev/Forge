"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Ellipsis, Settings, RefreshCw, FileText, Download, History, Pencil, Save, X, Check } from "lucide-react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { useAiRunDock } from "../ai/AiRunDockProvider";
import type { UserRole } from "../auth/roles";
import { useDialogs } from "../components/DialogProvider";
import {ActionBar} from "../components/ui/ActionBar";
import {DialogPresence, Drawer, FormDialog, ModalShell, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { SectionHeader } from "../components/ui/SectionHeader";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { InlineNotice } from "../components/ui/InlineNotice";
import { Menu, MenuItem } from "../components/ui/Menu";
import { Pagination } from "../components/ui/Pagination";
import { Checkbox } from "../components/ui/SelectionControls";
import { StatusTag } from "../components/ui/StatusTag";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { Tab, Tabs } from "../components/ui/Tabs";
import { extractProjectMaterial } from "../workbench/materialReader";
import type { RecruitmentLibraryRecord } from "./specialistTypes";
import { ResumeInboxFilters, ResumeInboxRows } from "./ResumeInboxIndex";
import { useResumeInboxDetail } from "./useResumeInboxDetail";
import { MailAnalysisHistory } from './MailAnalysisHistory';
import {
  duplicateIds, EMPTY_INBOX_FILTERS, filterInboxRows, historicalPositionStatus, INBOX_PAGE_SIZE, inboxStatusTone, isScreeningPosition, jobLabel, jobOption,
  matchesQueue, receivedLabel, resumeName, statusCopy, type InboxFilters, type InboxQueue, type MailInboxItem,
} from "./resumeInboxView";
import "./resume-inbox-workspace.css";

type MailConnection = {
  id: string;
  provider: string;
  authMethod: "imap_password" | "legacy_oauth";
  appIdMasked: string;
  accountMasked: string;
  mailboxId: string;
  folderId: string;
  status: string;
  connected: boolean;
  syncing?: boolean;
  lastSyncAt: string;
  lastError: string;
  updatedAt: string;
};

type MailRun = {
  id: string;
  triggerType: string;
  status: string;
  scannedCount: number;
  importedCount: number;
  skippedCount: number;
  errorMessage: string;
  actorUsername: string;
  startedAt: string;
  finishedAt: string;
};

type Workspace = {
  connection: MailConnection | null;
  inbox: MailInboxItem[];
  runs: MailRun[];
  canManage: boolean;
  readScope?: "enterprise" | "own";
  error?: string;
};

type Draft = {
  baseUpdatedAt: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  jobId: string;
  reviewNote: string;
  targetTalentId: string;
};

const EMPTY: Workspace = { connection: null, inbox: [], runs: [], canManage: false };
const rowRevision = (item: MailInboxItem) => item.id + "/" + item.updatedAt;

type Promotion = {
  item?: MailInboxItem;
  talent?: RecruitmentLibraryRecord;
  operatingSystem?: { candidate?: { id: string }; application?: { id: string } | null };
  run?: { runKey?: string };
  warning?: string;
  error?: string;
};

function mergeOptions(item: MailInboxItem, talents: RecruitmentLibraryRecord[]) {
  const matches = item.duplicateMatches ?? [];
  const seen = new Set(matches.map(match => match.id));
  return [...matches, ...talents.filter(talent => !seen.has(talent.id)).map(talent => ({ id: talent.id, name: talent.title, reasons: [] as string[] }))];
}

function soleMatch(item: MailInboxItem) {
  const ids = duplicateIds(item);
  return ids.length === 1 ? item.duplicateMatches?.find(match => match.id === ids[0] && match.reasons.length > 0) : undefined;
}

function ResumeActionMenu({ children }: { children: ReactNode }) {
  return <Menu portal side="top" actionId="resume-actions" className="resume-action-menu" label="更多操作" triggerContent={<><Ellipsis aria-hidden="true" size={16} strokeWidth={1.8} /><span>更多</span></>}>{children}</Menu>;
}

function ScreeningPositionForm({ item, positions, reason, busy, error, open = true, onExitComplete, onCancel, onConfirm }: {
  item: MailInboxItem;
  positions: RecruitmentLibraryRecord[];
  reason: string;
  busy: boolean;
  error: string;
  open?: boolean;
  onExitComplete?: () => void;
  onCancel: () => void;
  onConfirm: (jobId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const formId = useId();
  const selected = positions.find(job => job.id === selectedId);
  const duplicateCount = duplicateIds(item).length;
  return <FormDialog open={open} onExitComplete={onExitComplete} title="选择筛选岗位" description={resumeName(item)} className="resume-screening-dialog ui-form-scope"
    formId={formId} busy={busy} submitDisabled={!selected} submitLabel={duplicateCount ? "确认为不同人并进入筛选" : "确认入库并进入筛选"}
    onClose={onCancel} onSubmit={event => {event.preventDefault(); if (selected && !busy) onConfirm(selected.id);}}>
    {error && <InlineNotice title="入库未完成" tone="warning">{error}</InlineNotice>}
    <div className="resume-screening-source">
      {item.subject && <div><span>邮件主题</span><strong>{item.subject}</strong></div>}
      {item.fileName && <div><span>简历原件</span><strong>{item.fileName}</strong></div>}
      <p>{reason}</p>
    </div>
    {positions.length ? <label><span>在招岗位</span>
      <ChoiceSelect aria-label="在招岗位" value={selectedId} onValueChange={setSelectedId} disabled={busy}
        options={positions.map(jobOption)} placeholder="请选择岗位" searchable searchPlaceholder="搜索岗位或部门" />
    </label> : <p role="status">当前没有可选择的在招岗位。可返回简历详情，选择“仅入人才库”。</p>}
    {duplicateCount > 0 && <p>已发现 {duplicateCount} 份可能重复的人才档案。确认后将为这份简历建立独立档案。</p>}
  </FormDialog>;
}

function ResumeProcessing({ busy }: { busy: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);
  if (!busy) return null;
  return <aside className="resume-processing" aria-busy="true"><div role="status"><b>{busy === "sync" ? "正在同步招聘邮箱" : busy === "settings" ? "正在验证邮箱连接" : "正在处理候选人材料"}</b></div><span className="resume-processing-time">已用时 {seconds} 秒</span></aside>;
}

function fmtDate(value: string) {
  if (!value) return "尚未运行";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-CN", { hour12: false }) : value;
}

function fmtBytes(value: number) {
  if (!value) return "大小未知";
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function runCopy(status: string) {
  return ({ running: "运行中", succeeded: "完成", partial: "部分完成", failed: "失败" } as Record<string, string>)[status] || status;
}

export function FeishuResumeInbox({
  role,
  heading,
  layout = "drawer",
  records,
  onTalentCreated,
  onOpenApplication,
  onOpenTalent,
}: {
  role: UserRole;
  heading?: string;
  layout?: "drawer" | "workspace";
  records: RecruitmentLibraryRecord[];
  onTalentCreated: (talent: RecruitmentLibraryRecord) => void;
  onOpenApplication?: (id: string) => void;
  onOpenTalent?: (id: string) => void;
}) {
  const split = layout === "workspace";
  const mailboxReadUrl = split ? "/api/recruitment-mail?view=workspace" : "/api/recruitment-mail";
  const dialogs = useDialogs();
  const { registerRun: registerAiRun } = useAiRunDock();
  const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
  const workspaceRevision = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusyState] = useState("");
  const busyRef = useRef("");
  function setBusy(value: string) { busyRef.current = value; setBusyState(value); }
  const [notice, setNotice] = useState("");
  const autoAttempted = useRef(new Set<string>());
  const [autoDeferred, setAutoDeferred] = useState<Record<string, string>>({});

  const syncRunning=busy==="sync"||Boolean(workspace.connection?.syncing);
  useEffect(()=>{
    if(!syncRunning)return;
    let stopped=false, polling=false;
    const poll=async()=>{
      if(polling || (busyRef.current && busyRef.current !== "sync"))return;
      polling=true;
      const revision = workspaceRevision.current;
      try{
        const {response,data}=await fetchForgeJson<Workspace>(mailboxReadUrl);
        if(stopped || !response.ok || revision !== workspaceRevision.current || (busyRef.current && busyRef.current !== "sync"))return;
        setWorkspace(data);
        if(!data.connection?.syncing){
          const latest=[...data.runs].sort((a,b)=>b.startedAt.localeCompare(a.startedAt))[0];
          setNotice(latest?.status === "failed" ? `同步未完成：${latest.errorMessage || "请查看同步记录。"}`
            : latest && ["succeeded","partial"].includes(latest.status) ? `${latest.status === "partial" ? "部分同步完成" : "同步完成"}：新增 ${latest.importedCount || 0} 份，跳过 ${latest.skippedCount || 0} 份。${latest.errorMessage ? `原因：${latest.errorMessage}` : ""}`
              : "同步已结束，请查看运行记录核对结果。");
          if(busyRef.current === "sync")setBusy("");
        }
      }catch{/* Keep showing the last known state; the next poll retries. */}
      finally{polling=false;}
    };
    const timer=window.setInterval(()=>void poll(),4000);
    return ()=>{stopped=true;window.clearInterval(timer);};
  },[syncRunning,mailboxReadUrl]);
  const [filter, setFilter] = useState<InboxQueue>("open");
  const [filters, setFilters] = useState<InboxFilters>(EMPTY_INBOX_FILTERS);
  const [ownOnly, setOwnOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [sideBySide, setSideBySide] = useState(false);
  const shellRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const detailTitleId = useId();
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const pane = detailRef.current;
    if (!split || !shell || !pane) return;
    const measure = () => setSideBySide(window.getComputedStyle(pane).getPropertyValue("--resume-single-pane").trim() !== "1");
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(shell);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [split, loading, loadError, workspace.canManage, role]);
  const [history, setHistory] = useState<MailInboxItem[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [historyResult, setHistoryResult] = useState<{ version: number; error: string } | null>(null);
  const historyLoading = filter === "unlinked" && historyResult?.version !== historyVersion;
  const historyError = !historyLoading && historyResult?.error;
  const [lastResult, setLastResult] = useState<{ inboxId: string; name: string; message: string; index: number; candidateId?: string; applicationId?: string } | null>(null);
  useEffect(() => {
    if (filter !== "unlinked") return;
    const controller = new AbortController();
    const url = split ? "/api/recruitment-mail?view=workspace-unlinked" : "/api/recruitment-mail?view=unlinked";
    void fetchForgeJson<Workspace>(url, { signal: controller.signal })
      .then(({ response, data }) => {
        if (!response.ok) throw new Error(data.error || "待补关联清单读取失败。");
        if (!controller.signal.aborted) {
          setHistory(data.inbox);
          setHistoryResult({ version: historyVersion, error: "" });
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) setHistoryResult({ version: historyVersion, error: error instanceof Error ? error.message : "待补关联清单读取失败。" });
      });
    return () => controller.abort();
  }, [filter, historyVersion, split]);
  const readScopeInitialized = useRef(false);
  const [settings, setSettings] = useState({ email: "", appPassword: "", folderId: "INBOX" });
  const settingsDirty = useRef(false);
  async function closeSettings() {
    if (["settings", "disconnect"].includes(busyRef.current)) return;
    if (settingsDirty.current && !(await dialogs.confirm({ title: "放弃未保存的邮箱设置？", description: "未保存的修改将清除。", confirmLabel: "放弃修改" }))) return;
    settingsDirty.current = false;
    setSettings((current) => ({ ...current, email: "", appPassword: "" }));
    setSettingsOpen(false);
  }
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [editingProcessed, setEditingProcessed] = useState<Record<string, boolean>>({});
  const [selectedId, setActiveId] = useState("");
  const [mergeId, setMergeId] = useState("");
  const [screeningRevision, setScreeningRevision] = useState("");
  const reviewTrigger = useRef<HTMLButtonElement | null>(null);
  function closeReview() {
    if (busyRef.current) return;
    if (split) {
      setMobileDetailOpen(false);
      setLastResult(null);
      setNotice("");
      if (!selectedRow) setActiveId("");
      window.requestAnimationFrame(() => {
        const trigger = reviewTrigger.current;
        const selected = shellRef.current?.querySelector<HTMLButtonElement>('.resume-workspace-row[aria-pressed="true"]') ?? shellRef.current?.querySelector<HTMLButtonElement>(".resume-workspace-row");
        (trigger?.isConnected ? trigger : selected || shellRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus();
      });
      return;
    }
    setActiveId("");
    window.requestAnimationFrame(() => { if (!reviewTrigger.current?.isConnected) document.querySelector<HTMLElement>(".resume-mail-row button, .resume-inbox-filters button")?.focus(); });
  }
  const [runsOpen, setRunsOpen] = useState(false);
  const talents = records.filter((item) => item.kind === "talent" && item.status !== "archived");
  const jobs = useMemo(() => records.filter(item => item.kind === "job" && item.status === "active"), [records]);
  const screeningPositions = useMemo(() => jobs.filter(isScreeningPosition), [jobs]);
  const jobsById = useMemo(() => new Map(records.filter(record => record.kind === "job").map(job => [job.id, job])), [records]);
  const displayPosition = useCallback((item: MailInboxItem) => {
    const reason = item.jobDecision === "pending" && autoDeferred[rowRevision(item)];
    return reason ? {...item, jobReason:reason, automaticPositionAvailable:false} : item;
  }, [autoDeferred]);
  const inboxRows = useMemo(() => workspace.inbox.map(displayPosition), [workspace.inbox,displayPosition]);
  const archiveRows = useMemo(() => history.map(displayPosition), [history,displayPosition]);
  const rows = filter === "unlinked" ? archiveRows : inboxRows;
  const canManageItem = useCallback((item: MailInboxItem) => workspace.canManage && role !== "visitor" && role !== "department_manager"
    && (item.canManage ?? workspace.readScope !== "enterprise"), [workspace.canManage, workspace.readScope, role]);
  const totalsRows = useMemo(() => ownOnly ? inboxRows.filter(canManageItem) : inboxRows, [inboxRows, ownOnly, canManageItem]);
  const historyRows = useMemo(() => ownOnly ? archiveRows.filter(canManageItem) : archiveRows, [archiveRows, ownOnly, canManageItem]);
  const scopedRows = filter === "unlinked" ? historyRows : totalsRows;
  const counts = useMemo(() => ({
    open: totalsRows.filter(item => matchesQueue(item, "open")).length,
    processed: totalsRows.filter(item => matchesQueue(item, "processed")).length,
    duplicate: totalsRows.filter(item => matchesQueue(item, "duplicate")).length,
    all: totalsRows.length,
  }), [totalsRows]);
  const visible = useMemo(() => {
    const queueRows = scopedRows.filter(item => matchesQueue(item, filter));
    return split ? filterInboxRows(queueRows, filters, jobsById) : queueRows;
  }, [scopedRows, filter, filters, jobsById, split]);
  const historyUnavailable = filter === "unlinked" && (historyLoading || Boolean(historyError));
  const pageCount = Math.max(1, Math.ceil(visible.length / INBOX_PAGE_SIZE));
  const selectedIndex = split && selectedId ? visible.findIndex(item => item.id === selectedId) : -1;
  const currentPage = selectedIndex >= 0 ? Math.floor(selectedIndex / INBOX_PAGE_SIZE) + 1 : Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * INBOX_PAGE_SIZE;
  const pageRows = historyUnavailable ? [] : visible.slice(pageStart, pageStart + INBOX_PAGE_SIZE);
  const selectedRow = selectedId ? pageRows.find(item => item.id === selectedId) : pageRows[0];
  const firstPageId = pageRows[0]?.id;
  if (split && firstPageId && !selectedId && !lastResult) setActiveId(firstPageId);
  const activeId = split ? lastResult?.inboxId || rows.find(item => item.id === busy)?.id || selectedRow?.id || "" : selectedId;
  const resultId = lastResult?.inboxId;
  useLayoutEffect(() => {
    if (split && sideBySide && detailRef.current) detailRef.current.scrollTop = 0;
  }, [split, sideBySide, activeId, resultId]);
  const activeRow = rows.find(item => item.id === activeId);
  const detail = useResumeInboxDetail(activeRow, filter === "unlinked",
    split && !lastResult && workspace.canManage && role !== "visitor" && role !== "department_manager" && (sideBySide || mobileDetailOpen));
  const activeItem = activeRow?.detailDeferred
    ? detail.item && { ...displayPosition(detail.item), canManage: canManageItem(activeRow) && canManageItem(detail.item) }
    : activeRow;

  const reload = useCallback(async (showLoader = false) => {
    const revision = ++workspaceRevision.current;
    if (showLoader) setLoading(true);
    try {
      const { response, data } = await fetchForgeJson<Workspace>(mailboxReadUrl);
      if (revision !== workspaceRevision.current) return;
      if (!response.ok) throw new Error(data.error || "无法读取招聘邮箱。");
      setWorkspace(data);
      if (!readScopeInitialized.current) {
        const queue = new URLSearchParams(window.location.search).get("queue");
        const mine = split && queue === "mine";
        setOwnOnly(mine);
        setFilter(queue === "open" || mine ? "open" : data.readScope === "enterprise" ? "all" : "open");
        readScopeInitialized.current = true;
      }
      setLoadError("");
      if (data.connection) {
        setSettings((current) => ({ ...current, folderId: data.connection!.folderId || "INBOX" }));
      }
      return data;
    } catch (error) {
      if (revision === workspaceRevision.current) setLoadError(error instanceof Error ? error.message : "无法读取招聘邮箱。");
    } finally {
      if (revision === workspaceRevision.current) setLoading(false);
    }
  }, [mailboxReadUrl, split]);

  useEffect(() => {
    if (!split || !workspace.canManage || busy) return;
    const key = (item: MailInboxItem) => rowRevision(item) + "/" + item.suggestedJobIds.join(",");
    const seenIds = new Set<string>();
    const combined = [...workspace.inbox, ...history].filter(item => {
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    });
    const candidates = combined.filter(item => item.automaticPositionAvailable && item.canManage === true && !autoAttempted.current.has(key(item)));
    if (!candidates.length) return;
    const controller = new AbortController();
    async function reconcile() {
      let completed = false;
      const deferred: Record<string, string> = {};
      for (let offset = 0; offset < candidates.length && !controller.signal.aborted; offset += 6) {
        const batch = candidates.slice(offset, offset + 6);
        for (const item of batch) autoAttempted.current.add(key(item));
        try {
          const { response, data } = await fetchForgeJson<{ linked:number; deferred:{id:string;reason:string}[]; error?:string }>("/api/recruitment-mail", {
            method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
            body:JSON.stringify({action:"reconcile_positions",ids:batch.map(item => item.id)}),
          });
          if (!response.ok) throw new Error(data.error || "自动关联暂未完成，请刷新收件箱。");
          completed = true;
          for (const item of data.deferred) {
            const row = batch.find(value => value.id === item.id);
            if (row) deferred[rowRevision(row)] = item.reason;
          }
        } catch (error) {
          for (const item of batch) autoAttempted.current.delete(key(item));
          if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : "自动关联暂未完成。");
          break;
        }
      }
      if (controller.signal.aborted) return;
      if (Object.keys(deferred).length) setAutoDeferred(current => ({...current,...deferred}));
      if (completed) {
        setHistoryVersion(current => current + 1);
        await reload();
      }
    }
    void reconcile();
    return () => controller.abort();
  }, [split, busy, workspace.canManage, workspace.inbox, history, reload]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mail_connected") === "1") setNotice("飞书邮箱授权已完成。");
      const callbackError = params.get("mail_error");
      if (callbackError) setNotice(callbackError);
      void reload(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reload]);

  function initialJobId(item: MailInboxItem) {
    const [id] = item.linkedJobIds;
    const job = jobsById.get(id);
    return item.linkedJobIds.length === 1 && (job?.status === "active" || job?.status === "archived") ? id : "";
  }

  function draftFor(item: MailInboxItem): Draft {
    const duplicates = duplicateIds(item);
    const baseUpdatedAt = item.updatedAt || "";
    const existing = drafts[item.id];
    if (existing?.baseUpdatedAt === baseUpdatedAt) return existing;
    return {
      baseUpdatedAt,
      candidateName: item.candidateName,
      candidateEmail: item.candidateEmail,
      candidatePhone: item.candidatePhone,
      jobId: initialJobId(item),
      reviewNote: item.reviewNote,
      targetTalentId: duplicates.length === 1 ? duplicates[0] : "",
    };
  }

  function updateDraft(id: string, next: Partial<Draft>) {
    const item = activeItem?.id === id ? activeItem : rows.find(entry => entry.id === id);
    if (!item || item.detailDeferred || !canManageItem(item)) return;
    setDrafts((current) => ({ ...current, [id]: { ...draftFor(item), ...next } }));
  }

  async function post<T extends { error?: string }>(action: string, body: Record<string, unknown> = {}) {
    const { response, data } = await fetchForgeJson<T>("/api/recruitment-mail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...body }),
    });
    if (!response.ok) {
      if (response.status === 409) {
        await reload();
        setHistoryVersion(current => current + 1);
        setDrafts(current => {
          const next = { ...current };
          if (typeof body.id === "string") delete next[body.id];
          return next;
        });
      }
      throw new Error(typeof data.error === "string" ? data.error : "记录已变化，请核对最新信息后重试。");
    }
    workspaceRevision.current++;
    return data;
  }

  async function saveSettings() {
    if (busyRef.current) return;
    setBusy("settings");
    setNotice("");
    try {
      await post("save_settings", settings);
      settingsDirty.current = false;
      setSettings((current) => ({ ...current, appPassword: "" }));
      setNotice("邮箱连接成功，现在可以开始同步。");
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "应用配置保存失败。");
    } finally {
      setBusy("");
    }
  }

  async function syncNow() {
    if (busyRef.current) return;
    setBusy("sync");
    setNotice("");
    try {
      const data = await post<{ result?: { status?: string; importedCount?: number; skippedCount?: number; errors?: string[] }; error?: string }>("sync");
      const result = data.result;
      if(result?.status==="accepted"||result?.status==="running"){
        setWorkspace(current=>({...current,connection:current.connection?{...current.connection,syncing:true}:null}));
        return;
      }
      const errors = result?.errors?.filter(Boolean).join("；") || "";
      setNotice(!result
        ? "同步没有返回结果，请查看同步记录确认本次是否完成。"
        : result.status === "failed"
          ? `同步未完成：${errors || "请查看同步记录。"}`
          : `${result.status === "partial" ? "部分同步完成" : "同步完成"}：新增 ${result.importedCount || 0} 份，跳过 ${result.skippedCount || 0} 份。${result.status === "partial" ? `部分附件未能导入，请查看同步记录。${errors ? `原因：${errors}` : ""}` : ""}`);
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "邮箱同步失败。");
      await reload();
    } finally {
      setBusy("");
    }
  }

  function replaceItem(item: MailInboxItem) {
    const update = (entry: MailInboxItem) => {
      if (entry.id !== item.id) return entry;
      const merged = { ...entry, ...item };
      return entry.detailDeferred ? { ...merged, detailDeferred: true, resumeExcerpt: "", reviewNote: "", errorMessage: "" } : merged;
    };
    setWorkspace(current => ({ ...current, inbox: current.inbox.map(update) }));
    setHistory(current => current.map(update));
    if (activeRow?.detailDeferred && activeRow.id === item.id && activeRow.updatedAt === item.updatedAt) detail.retry();
  }

  async function saveItem(item: MailInboxItem) {
    if (!canManageItem(item)) throw new Error("该邮箱记录仅供查看。");
    const draft = draftFor(item);
    const { candidateName, candidateEmail, candidatePhone, reviewNote } = draft;
    const pending = ["needs_review", "duplicate", "error"].includes(item.status);
    const selectionChanged = pending && draft.jobId !== initialJobId(item);
    const value = { candidateName, candidateEmail, candidatePhone, reviewNote, expectedUpdatedAt: item.updatedAt,
      ...(selectionChanged ? { linkedJobIds: draft.jobId ? [draft.jobId] : [] } : {}) };
    const data = await post<Promotion>("update", { id: item.id, value });
    if (data.item) {
      replaceItem(data.item);
      setDrafts(current => { const copy = { ...current }; delete copy[item.id]; return copy; });
    }
    if (data.talent) onTalentCreated(data.talent);
    setNotice(data.talent ? "修正已保存，并同步更新到对应人才档案。" : "候选人信息已保存。");
    return data;
  }

  async function saveCorrection(item: MailInboxItem) {
    if (!canManageItem(item) || busyRef.current) return;
    setBusy(item.id);
    setNotice("");
    try {
      await saveItem(item);
      setEditingProcessed((current) => ({ ...current, [item.id]: false }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "信息保存失败。");
    } finally {
      setBusy("");
    }
  }

  async function extractAttachmentText(item: MailInboxItem) {
    if (!item.downloadHref) throw new Error("这条邮件没有可读取的简历附件。");
    const response = await fetch(item.downloadHref, { credentials: "same-origin" });
    if (!response.ok) throw new Error("简历附件下载失败，请稍后重试。");
    const blob = await response.blob();
    const file = new File([blob], item.fileName, { type: item.contentType || blob.type });
    return (await extractProjectMaterial(file)).content;
  }

  async function reextract(item: MailInboxItem) {
    if (!canManageItem(item) || busyRef.current) return;
    setBusy(item.id);
    setNotice("正在重新读取简历附件…");
    try {
      const extractedText = await extractAttachmentText(item);
      const data = await post<{ item?: MailInboxItem; extracted?: boolean; pendingTalentSync?: boolean; error?: string }>("reextract", { id: item.id, extractedText, expectedUpdatedAt: item.updatedAt });
      if (data.item) {
        replaceItem(data.item);
        setDrafts((current) => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
      }
      setNotice(data.extracted
        ? `附件已重新提取，请核对${data.pendingTalentSync ? "并点击“保存修正”同步人才档案" : "后保存"}。`
        : "未提取到可读文字，请下载原件后手动填写。");
      setEditingProcessed((current) => ({ ...current, [item.id]: true }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "附件重新提取失败。");
    } finally {
      setBusy("");
    }
  }

  async function deleteItem(item: MailInboxItem) {
    if (!canManageItem(item) || item.canRemoveOriginal===false || busyRef.current || !(await dialogs.confirm({
      title: item.talentRecordId ? "从简历收件箱移除这条记录？" : "永久删除这条收件箱记录？",
      description: item.talentRecordId
        ? "仅移除收件箱记录，不影响已有的人才档案。"
        : `“${resumeName(item)}”的独立附件也将删除，此操作不能撤销。`,
      confirmLabel: item.talentRecordId ? "移除记录" : "永久删除",
      tone: "danger",
    }))) return;
    if (busyRef.current) return;
    setBusy(item.id);
    setNotice("");
    try {
      const data = await post<{ deleted?: boolean; preservedTalentSource?: boolean; error?: string }>("delete", { id: item.id });
      setWorkspace((current) => ({ ...current, inbox: current.inbox.filter((entry) => entry.id !== item.id) }));
      setHistory(current => current.filter(entry => entry.id !== item.id));
      const message = data.preservedTalentSource ? "收件箱记录已移除。" : "收件箱记录及独立附件已永久删除。";
      if (split) rememberResult(item, message);
      setNotice(message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "记录删除失败。");
    } finally {
      setBusy("");
    }
  }

  async function prepareReview(item: MailInboxItem) {
    let source = item;
    let warning = "";
    if (!item.resumeExcerpt?.trim() && item.downloadHref) {
      let extractedText = "";
      try { extractedText = await extractAttachmentText(item); }
      catch { warning = "附件未读出文字，可在人才档案中查看原件。"; }
      if (extractedText.trim()) {
        const extracted = await post<Promotion>("reextract", { id: item.id, extractedText, expectedUpdatedAt: item.updatedAt });
        source = extracted.item || item;
        replaceItem(source);
      }
    }
    const draft = draftFor(item);
    const value = {
      candidateName: draft.candidateName !== item.candidateName ? draft.candidateName : source.candidateName,
      candidateEmail: draft.candidateEmail !== item.candidateEmail ? draft.candidateEmail : source.candidateEmail,
      candidatePhone: draft.candidatePhone !== item.candidatePhone ? draft.candidatePhone : source.candidatePhone,
      reviewNote: draft.reviewNote,
    };
    if (value.candidateName !== source.candidateName || value.candidateEmail !== source.candidateEmail ||
        value.candidatePhone !== source.candidatePhone || value.reviewNote !== source.reviewNote) {
      const saved = await post<Promotion>("update", { id: item.id, value: { ...value, expectedUpdatedAt: source.updatedAt } });
      source = saved.item || source;
      replaceItem(source);
    }
    setDrafts(current => ({ ...current, [item.id]: { ...draft, ...value, baseUpdatedAt: source.updatedAt || "" } }));
    return { source, warning };
  }

  function rememberResult(item: MailInboxItem, message: string, data: Promotion = {}) {
    setLastResult({
      inboxId: item.id, name: data.item?.candidateName || draftFor(item).candidateName || resumeName(item),
      message, index: Math.max(0, visible.findIndex(row => row.id === item.id)),
      candidateId: data.operatingSystem?.candidate?.id || data.item?.candidateId,
      applicationId: data.operatingSystem?.application?.id || data.item?.applicationId,
    });
  }

  async function finishReview(item: MailInboxItem, data: Promotion, noticeText: string) {
    if (data.item) replaceItem(data.item);
    if (data.run?.runKey) registerAiRun(data.run.runKey);
    if (data.talent) onTalentCreated(data.talent);
    const message = [noticeText, data.warning].filter(Boolean).join(" ");
    rememberResult(item, message, data);
    setDrafts(current => { const next = { ...current }; delete next[item.id]; return next; });
    setNotice(message);
    await reload();
    if (filter === "unlinked") {
      if (!split) setActiveId("");
      setHistoryVersion(current => current + 1);
    }
  }

  async function approve(item: MailInboxItem, jobId: string | null, confirmedDistinct = false) {
    if (!canManageItem(item) || busyRef.current) return;
    setBusy(item.id);
    setNotice("");
    try {
      const { source, warning } = await prepareReview(item);
      const ids = duplicateIds(source);
      const reviewedIds = duplicateIds(item);
      if (ids.some(id => !reviewedIds.includes(id))) {
        setNotice("新提取的联系方式命中了已有档案。请先核对重复项。");
        return;
      }
      if (ids.length && !confirmedDistinct && !(await dialogs.confirm({
        title: "确认是另一位候选人？",
        description: "这份简历与已有档案有相同信息。确认后会建立独立人才档案。",
        confirmLabel: "作为新人才入库",
      }))) return;
      const data = await post<Promotion>("approve", { id: item.id, jobId, expectedUpdatedAt: source.updatedAt,
        ...(ids.length ? { confirmNew: true, confirmedDuplicateIds: ids } : {}) });
      await finishReview(item, data, [jobId ? "简历已入库，岗位申请已关联。" : "简历已作为人才储备入库。", warning].filter(Boolean).join(" "));
      setScreeningRevision("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "人才入库失败。");
    } finally {
      setBusy("");
    }
  }

  async function resolvePosition(item: MailInboxItem, jobId: string | null) {
    if (!canManageItem(item) || busyRef.current) return;
    setBusy(item.id);
    setNotice("");
    try {
      const data = await post<Promotion>("resolve_position", { id: item.id, jobId, expectedUpdatedAt: item.updatedAt });
      await finishReview(item, data, jobId ? "已为这份简历补关联岗位。" : "已标记为人才储备。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "岗位关联未完成。");
    } finally { setBusy(""); }
  }

  async function rejectResume(item: MailInboxItem) {
    if (!canManageItem(item) || busyRef.current || !(await dialogs.confirm({
      title: "不将这份简历加入人才库？",
      description: `确认忽略“${resumeName(item)}”？`,
      confirmLabel: "不加入人才库",
      tone: "danger",
    }))) return;
    if (busyRef.current) return;
    setBusy(item.id);
    try {
      await post("reject", { id: item.id });
      const message = "已标记为不加入人才库。";
      if (split) rememberResult(item, message);
      setNotice(message);
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "处理失败。");
    } finally {
      setBusy("");
    }
  }

  async function merge(item: MailInboxItem, reviewedMatch?: NonNullable<MailInboxItem['duplicateMatches']>[number]) {
    const draft = draftFor(item);
    const jobId = jobs.find(job => job.id === draft.jobId)?.id ?? null;
    const targetId = reviewedMatch?.id || draft.targetTalentId;
    if (!canManageItem(item) || !targetId || busyRef.current || activeId !== item.id) return;
    setBusy(item.id);
    setNotice("");
    try {
      const target = mergeOptions(item, talents).find(talent => talent.id === targetId);
      if (!target || (!reviewedMatch && mergeId !== item.id)) return;
      if (!reviewedMatch && !(await dialogs.confirm({title:"确认合并到此人才档案？",description:`将“${resumeName(item)}”的简历合并到“${target.name}”。请确认是同一位候选人。`,confirmLabel:"确认合并"}))) return;
      const { source } = await prepareReview(item);
      if (reviewedMatch) {
        const latest = soleMatch(source);
        if (latest?.id !== reviewedMatch.id || latest.name !== reviewedMatch.name || latest.reasons.join('、') !== reviewedMatch.reasons.join('、')) {
          setNotice("匹配依据已变化，请核对当前档案。");
          return;
        }
      }
      const data = await post<Promotion>("merge", { id: item.id, targetTalentId: targetId,
        jobId, expectedUpdatedAt: source.updatedAt });
      await finishReview(item, data, jobId ? "简历已合并到现有人才档案，岗位申请已关联。" : "简历已合并到现有人才档案。");
      setMergeId("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "简历合并失败。");
    } finally {
      setBusy("");
    }
  }

  async function setStatus(item: MailInboxItem, action: "ignore" | "retry") {
    if (!canManageItem(item) || busyRef.current) return;
    setBusy(item.id);
    try {
      await post(action, { id: item.id });
      const message = action === "ignore" ? "已忽略该附件。" : "记录已恢复到待人工确认。";
      if (split) rememberResult(item, message);
      setNotice(message);
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "状态更新失败。");
    } finally {
      setBusy("");
    }
  }

  async function disconnect() {
    if (busyRef.current || !(await dialogs.confirm({
      title: "断开飞书邮箱？",
      description: "断开后将停止同步并清除专用密码。",
      confirmLabel: "断开并清除密码",
      tone: "danger",
    }))) return;
    if (busyRef.current) return;
    setBusy("disconnect");
    try {
      await post("disconnect");
      setNotice("飞书邮箱已断开并清除专用密码。");
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "断开失败。");
    } finally {
      setBusy("");
    }
  }

  async function retryDetail() {
    if (detail.refreshIndex && activeRow) {
      if (filter === "unlinked") {
        setHistoryVersion(version => version + 1);
      } else {
        const refreshed = await reload();
        if (!refreshed || refreshed.inbox.find(row => row.id === activeRow.id)?.updatedAt !== activeRow.updatedAt) return;
      }
    }
    detail.retry();
  }
  const mergeOpen = Boolean(mergeId && activeId === mergeId && (busy === mergeId ||
    (activeItem && canManageItem(activeItem) && ["needs_review", "duplicate", "error"].includes(activeItem.status))));
  const mergePosition = mergeOpen && activeItem ? jobsById.get(draftFor(activeItem).jobId) : undefined;
  if (mergeId && !mergeOpen && !busy) setMergeId("");
  const screeningItem = activeItem && screeningRevision === rowRevision(activeItem) && !lastResult
    && canManageItem(activeItem) && ["needs_review", "duplicate", "error"].includes(activeItem.status) ? activeItem : null;
  if (screeningRevision && !screeningItem) setScreeningRevision("");
  const focusedResult = useRef<typeof lastResult>(null);
  useEffect(() => {
    if (!split || !lastResult || busy || mergeId || focusedResult.current === lastResult) return;
    const frame = window.requestAnimationFrame(() => {
      const title = detailRef.current?.querySelector<HTMLElement>("h3");
      if (title) { title.focus({ preventScroll: true }); focusedResult.current = lastResult; }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [split, lastResult, busy, mergeId]);
  const reviewTitle = activeItem && !canManageItem(activeItem) ? "查看简历邮件" : "处理简历邮件";
  const needsOwnConnection = workspace.readScope !== "enterprise" && !workspace.connection?.connected;
  function canReviewNext(item: MailInboxItem) {
    return item.id !== activeId && canManageItem(item) && (filter === "unlinked" || ["needs_review", "duplicate", "error"].includes(item.status));
  }
  const nextStart = selectedIndex >= 0 ? selectedIndex + 1 : lastResult?.index || 0;
  const nextItem = !historyUnavailable && lastResult && (visible.find((item, index) => index >= nextStart && canReviewNext(item)) || visible.find(canReviewNext));

  function resetIndex(nextPage = 1) {
    setPage(nextPage);
    setActiveId("");
    setMobileDetailOpen(false);
    setLastResult(null);
    setNotice("");
  }

  function changeQueue(next: InboxQueue) {
    if (busyRef.current || next === filter) return;
    if (next === "unlinked") setHistoryVersion(version => version + 1);
    resetIndex();
    setFilter(next);
  }

  function openItem(item: MailInboxItem, trigger?: HTMLButtonElement) {
    if (busyRef.current) return;
    reviewTrigger.current = trigger ?? null;
    setNotice("");
    setLastResult(null);
    setActiveId(item.id);
    if (split) {
      setPage(Math.floor(Math.max(0, visible.findIndex(row => row.id === item.id)) / INBOX_PAGE_SIZE) + 1);
      setMobileDetailOpen(true);
      window.requestAnimationFrame(() => detailRef.current?.focus({preventScroll:sideBySide}));
    }
  }

  function applicationLinks(candidateId?: string, applicationId?: string) {
    return <>
      {applicationId && onOpenApplication && <Button onClick={() => onOpenApplication(applicationId)}>查看岗位申请</Button>}
      {candidateId && onOpenTalent && <Button onClick={() => onOpenTalent(candidateId)}>查看人才档案</Button>}
    </>;
  }

  function historicalOption(id: string) {
    const job = jobsById.get(id);
    const status = job && historicalPositionStatus(job);
    if (job && status) return { ...jobOption(job), group: `当前已关联（${status}）`, disabled: true };
  }

  function positionPicker(item: MailInboxItem) {
    const draft = draftFor(item);
    const suggested = screeningPositions.filter(job => item.suggestedJobIds.includes(job.id)).map(job => ({ ...jobOption(job), group: "有投递线索的在招岗位" }));
    const others = screeningPositions.filter(job => !item.suggestedJobIds.includes(job.id)).map(job => ({ ...jobOption(job), group: "其他在招岗位" }));
    const historical = historicalOption(draft.jobId);
    return <label className="resume-position-choice"><span>应聘岗位</span>
      <ChoiceSelect aria-label="应聘岗位" value={draft.jobId} disabled={Boolean(busy) || !canManageItem(item)} placeholder="请选择岗位"
        searchable searchPlaceholder="搜索岗位或部门" options={[...suggested, ...others, ...(historical ? [historical] : [])]}
        onValueChange={jobId => updateDraft(item.id, { jobId })} />
      {item.jobReason && <small>{item.jobReason}</small>}
    </label>;
  }

  function rowPosition(item: MailInboxItem) {
    const selectedId = draftFor(item).jobId;
    const selected = jobsById.get(selectedId);
    const suggested = screeningPositions.filter(job => item.suggestedJobIds.includes(job.id) || job.id === selectedId);
    const historical = historicalOption(selectedId);
    const options = [...suggested.map(jobOption), ...(historical ? [historical] : [])];
    const canPick = canManageItem(item) && (filter === "unlinked" || ["needs_review", "duplicate", "error"].includes(item.status));
    if (canPick && options.length) return <>
      <ChoiceSelect compact aria-label={`为${item.candidateName || item.fileName}选择应聘岗位`} value={selected?.id || ""}
        placeholder="待确认岗位" disabled={Boolean(busy)} options={options} searchable searchPlaceholder="搜索岗位或部门"
        onValueChange={jobId => updateDraft(item.id, { jobId })} />
      {item.jobReason && <small>{item.jobReason}</small>}
    </>;
    if (selected) return <strong className="resume-mail-job">{jobLabel(selected)}</strong>;
    if (item.jobDecision === "reserve") return <small>人才储备</small>;
    return <>{suggested.length > 0 && <small>{suggested.map(jobLabel).join("、")}</small>}
      {item.jobReason && <small>{item.jobReason}</small>}</>;
  }

  let reviewContent: ReactNode = null, reviewActions: ReactNode = null;
  if (activeItem && (!split || !lastResult)) {
    const item = activeItem;
    const draft = draftFor(item);
    const screeningPositionSelected = screeningPositions.some(job => job.id === draft.jobId);
    const done = ["approved", "merged", "ignored", "rejected"].includes(item.status);
    const manageable = canManageItem(item);
    const previous = drafts[item.id];
    const previousPosition = previous?.jobId ? jobsById.get(previous.jobId) : undefined;
    const editable = manageable && (!done || Boolean(editingProcessed[item.id]));
    const repairable = manageable && ["approved", "merged"].includes(item.status) && (filter === "unlinked" || !item.applicationId);
    const duplicates = done ? [] : duplicateIds(item);
    const directMatch = !done && soleMatch(item);
    const attachment = <div className="resume-file-chip"><FileText size={18} aria-hidden="true"/><b>{item.fileName}</b><small>{fmtBytes(item.fileSize)}</small>{item.downloadHref && <a href={item.downloadHref}><Download size={16} aria-hidden="true"/>下载原件</a>}</div>;
    const emailField = <label className="resume-review-email">
      <span>联系邮箱</span>
      <input type="email" autoComplete="off" disabled={!editable || Boolean(busy)} value={draft.candidateEmail}
        onChange={(event) => updateDraft(item.id, { candidateEmail: event.target.value })} />
    </label>;
    reviewContent = <article key={item.id} className="resume-mail-detail">
      {split ? <header className="resume-workspace-identity">
        <PersonAvatar name={resumeName(item)} size="lg" />
        <div><h3 id={detailTitleId}>{resumeName(item)}</h3><p>{item.subject || "无主题邮件"}</p></div>
        <StatusTag status={inboxStatusTone(item.status)}>{statusCopy(item.status)}</StatusTag>
      </header> : <header><b>{item.subject}</b><p>{item.senderName} · {item.senderEmail} · {fmtDate(item.receivedAt)}</p>{workspace.readScope === "enterprise" && item.mailboxOwnerUsername && <p>来源账号：{item.mailboxOwnerUsername}</p>}{attachment}</header>}
      {split && <dl className="resume-workspace-mailmeta">
        <div className="resume-workspace-sender"><dt>发件人</dt><dd>{[item.senderName, item.senderEmail].filter(Boolean).join(" · ") || "未记录"}</dd></div>
        <div><dt>邮件时间</dt><dd className="resume-workspace-mailtime">{receivedLabel(item.receivedAt) || "未记录"}</dd></div>
        {item.createdAt && <div><dt>同步到收件箱</dt><dd className="resume-workspace-mailtime">{receivedLabel(item.createdAt)}</dd></div>}
        {workspace.readScope === "enterprise" && item.mailboxOwnerUsername && <div><dt>来源账号</dt><dd>{item.mailboxOwnerUsername}{!manageable && " · 只读"}</dd></div>}
      </dl>}
        {item.errorMessage && <InlineNotice className="resume-review-alert" title={item.status === "blocked" ? "风险提醒" : "处理提醒"} tone="warning">{item.errorMessage}</InlineNotice>}
        {duplicates.length > 0 && <InlineNotice className="resume-review-alert" title="重复项提醒" tone="warning">发现 {duplicates.length} 个可能重复的人才档案，请先核对。</InlineNotice>}
        {!done && !!item.duplicateMatches?.length && <ul className="resume-duplicate-matches">{item.duplicateMatches.map(({ id, name, reasons, candidateId }) =>
          <li key={id}>{name}{reasons.length ? ` · ${reasons.join("、")}` : ""}
            {split && candidateId && onOpenTalent && <Button size="small" variant="quiet" disabled={Boolean(busy)} onClick={() => onOpenTalent(candidateId)}>查看匹配档案</Button>}
          </li>)}</ul>}
        {manageable && previous && previous.baseUpdatedAt !== draft.baseUpdatedAt && <InlineNotice title="这份简历已有更新" tone="warning">
          当前表单已载入最新资料。<details><summary>查看上次未保存的草稿</summary>
            <p>{[previous.candidateName, previous.candidateEmail, previous.candidatePhone, previousPosition?.title, previous.reviewNote].filter(Boolean).join(" · ") || "草稿未填写内容"}</p>
          </details>
        </InlineNotice>}
        <div className="resume-review-columns"><div className="resume-review-evidence"><h3 className="resume-review-section-title">简历原件</h3>
          {split && attachment}
          <details className="resume-excerpt"><summary>查看原件文本</summary><p>{item.resumeExcerpt || "尚无可读文字"}</p></details>
          <MailAnalysisHistory versions={item.analysisHistory} />
        </div><div className="resume-review-correction"><h3 className="resume-review-section-title">资料核对</h3>
        <div className="resume-review-grid">
          {(!done || repairable) && positionPicker(item)}
          <label><span>候选人姓名 / 代号</span><input disabled={!editable || Boolean(busy)} onChange={(event) => updateDraft(item.id, { candidateName: event.target.value })} value={draft.candidateName} /></label>
          {!split && emailField}
          <label><span>联系电话</span><input type="tel" autoComplete="off" disabled={!editable || Boolean(busy)} onChange={(event) => updateDraft(item.id, { candidatePhone: event.target.value })} value={draft.candidatePhone} /></label>
          {split && emailField}
          <label className="resume-review-note"><span>人工复核备注</span><textarea disabled={!editable || Boolean(busy)} onChange={(event) => updateDraft(item.id, { reviewNote: event.target.value })} placeholder={editable ? "记录来源核验、重复项判断或后续安排" : "暂无备注"} rows={2} value={draft.reviewNote} /></label>
        </div>

        </div></div>
      </article>;
    const screeningBlocked = Boolean(busy) || item.status === "blocked";
    if (!manageable) {
      reviewActions = <div className="resume-processed"><div className="resume-processed__summary"><b>{statusCopy(item.status)}</b><span>此记录仅供查看，处理操作由来源账号完成。</span>{item.reviewedBy && <span>{item.reviewedBy} · {fmtDate(item.reviewedAt)}</span>}</div></div>;
    } else if (!done) {
      const reviewMenu = <ResumeActionMenu>
        {directMatch ? <MenuItem disabled={screeningBlocked} onSelect={() => void merge(item, directMatch)}>合并到{directMatch.name}</MenuItem>
          : mergeOptions(item, talents).length > 0 && <MenuItem disabled={screeningBlocked} onSelect={() => setMergeId(item.id)}>合并到现有人才</MenuItem>}
        <MenuItem disabled={screeningBlocked} onSelect={() => void approve(item, null, Boolean(duplicates.length))}>{duplicates.length ? "作为不同人仅入人才库" : "仅入人才库"}</MenuItem>
        {item.downloadHref && <MenuItem actionId="reextract-resume-attachment" disabled={Boolean(busy)} onSelect={() => void reextract(item)}>重新提取附件</MenuItem>}
        {item.status === "blocked" || item.status === "error"
          ? <MenuItem actionId="retry-resume-review" disabled={Boolean(busy)} onSelect={() => void setStatus(item, "retry")}>人工核验后重试</MenuItem>
          : <MenuItem actionId="ignore-resume" disabled={Boolean(busy)} onSelect={() => void setStatus(item, "ignore")}>忽略本条</MenuItem>}
        <MenuItem tone="danger" disabled={Boolean(busy)} onSelect={() => void rejectResume(item)}>不加入人才库</MenuItem>
        {item.canRemoveOriginal !== false && <MenuItem actionId="delete-resume-record" disabled={Boolean(busy)} onSelect={() => void deleteItem(item)} tone="danger">删除记录</MenuItem>}
      </ResumeActionMenu>;
      reviewActions = <ActionBar className="resume-action-bar" surface="footer" label="简历处理操作"
        {...(split ? { leading: reviewMenu } : { overflow: reviewMenu })}
        secondary={<Button icon={<Save size={16}/>} disabled={Boolean(busy)} onClick={() => void saveCorrection(item)}>保存信息</Button>}
        primary={<Button variant="primary" icon={<Check size={16}/>} disabled={screeningBlocked} loading={busy === item.id} onClick={() => {
          if (screeningPositionSelected) void approve(item, draft.jobId, Boolean(duplicates.length));
          else {setNotice(""); setScreeningRevision(rowRevision(item));}
        }}>{duplicates.length ? "保留为不同人并进入筛选" : "入库并进入简历筛选"}</Button>}/>;
    } else {
      reviewActions = <div className="resume-processed">
          <div className="resume-processed__summary"><b>{statusCopy(item.status)}</b>
          {item.reviewedBy && <span>{`${item.reviewedBy} · ${fmtDate(item.reviewedAt)}`}</span>}
          {item.talentRecordId && <span>人才档案：{talents.find((talent) => talent.id === item.talentRecordId)?.title || item.talentRecordId}</span>}</div>
          <div className="resume-processed__actions">
            {repairable && <><Button disabled={Boolean(busy) || !screeningPositionSelected} onClick={() => void resolvePosition(item, draft.jobId)}>补关联岗位</Button>
              {item.jobDecision !== "reserve" && <Button disabled={Boolean(busy)} onClick={() => void resolvePosition(item, null)}>标记为人才储备</Button>}</>}
            {applicationLinks(item.candidateId, item.applicationId)}
          {editingProcessed[item.id]
            ? <><Button icon={<Save size={16}/>} loading={busy === item.id} disabled={Boolean(busy)} onClick={() => void saveCorrection(item)} type="button">保存修正</Button><Button icon={<X size={16}/>} disabled={Boolean(busy)} onClick={() => { setDrafts(current => { const next = {...current}; delete next[item.id]; return next; }); setEditingProcessed((current) => ({ ...current, [item.id]: false })); }} type="button">取消编辑</Button></>
            : <Button icon={<Pencil size={16}/>} disabled={Boolean(busy)} onClick={() => setEditingProcessed((current) => ({ ...current, [item.id]: true }))} type="button">修正信息</Button>}
          <ResumeActionMenu>{item.downloadHref && <MenuItem actionId="reextract-resume-attachment" disabled={Boolean(busy)} onSelect={() => void reextract(item)}>重新提取附件</MenuItem>}{item.canRemoveOriginal !== false && <MenuItem actionId="delete-resume-record" disabled={Boolean(busy)} onSelect={() => void deleteItem(item)} tone="danger">删除记录</MenuItem>}</ResumeActionMenu>
          </div>
        </div>;
    }
  }

  function emptyContent() {
    if (historyUnavailable) return <div className="resume-inbox-empty" role="status">{historyLoading ? "正在查找待补关联的简历…" : <>{historyError} <Button onClick={() => setHistoryVersion(value => value + 1)}>重试</Button></>}</div>;
    if (split && (filters.query.trim() || filters.position || filters.source)) return <div className="resume-inbox-empty" role="status"><b>没有匹配的简历</b></div>;
    let title = "当前没有待处理的简历";
    let description = "";
    if (filter === "unlinked") {
      title = "没有待补关联的历史简历";
    } else if (needsOwnConnection) {
      title = "连接邮箱后，这里会出现简历附件";
      description = "打开“邮箱设置”连接招聘邮箱。";
    } else if (syncRunning) {
      title = "正在检查新简历";
    } else if (filter === "duplicate") {
      title = "当前没有疑似重复的简历";
    } else if (filter === "processed") {
      title = "还没有已处理的简历";
    } else if (filter === "all") {
      title = "收件箱暂无简历";
    }
    return <div className="resume-inbox-empty" role="status"><b>{title}</b>{description && <p>{description}</p>}</div>;
  }

  if (loading) return <section className="resume-inbox-shell ui-form-scope"><div className="resume-inbox-loading" role="status" aria-busy="true"><i aria-hidden="true"><span /><span /><span /></i><b>正在读取招聘邮箱</b></div></section>;
  if (loadError) return <section className="resume-inbox-shell"><InlineNotice title="暂时无法读取招聘邮箱" tone="warning">{loadError}</InlineNotice><Button onClick={() => void reload(true)}>重新加载</Button></section>;
  if (!workspace.canManage || role === "visitor" || role === "department_manager") {
    return <section className="resume-inbox-shell ui-form-scope"><div className="resume-inbox-access"><h2>当前账号无法使用简历收件箱</h2><p>请联系管理员检查账号权限。</p></div></section>;
  }

  const connectionLabel = workspace.connection?.connected ? workspace.connection.accountMasked || "招聘邮箱已连接" : "个人邮箱尚未连接";
  const mailMetadata = workspace.connection?.connected || workspace.connection?.lastSyncAt
    ? `${connectionLabel} · 最近同步 ${fmtDate(workspace.connection.lastSyncAt || "")}` : connectionLabel;
  const mailActions = <>
    <Button icon={<History size={16}/>} onClick={() => setRunsOpen(true)}>运行记录</Button>
    <Button icon={<Settings size={16}/>} onClick={() => setSettingsOpen(true)}>邮箱设置</Button>
    {workspace.connection?.connected && <Button variant={split ? "primary" : "secondary"} icon={<RefreshCw size={16} />} loading={syncRunning}
      disabled={Boolean(busy) || syncRunning} onClick={() => void syncNow()}>{syncRunning ? "同步中…" : "立即同步"}</Button>}
  </>;
  return (
    <section ref={shellRef} className={`resume-inbox-shell ui-form-scope${split ? " resume-inbox-workspace" : ""}`} data-detail-open={mobileDetailOpen}
      data-motion-scope="resume-inbox" data-processing={busy ? "true" : undefined}>
      {heading ? <SectionHeader className="ros-page-title" title={heading}
        description={split ? <span className="rw-inbox-metadata"><span>{mailMetadata}</span>
          {workspace.readScope === "enterprise" && <span>{ownOnly ? "个人可办理的简历" : "全部已接入邮箱的简历"}</span>}</span> : undefined} actions={<div className="resume-mail-actions">{mailActions}</div>} />
        : <div className="resume-mail-actions"><span className="resume-mail-metadata">{mailMetadata}</span>{mailActions}</div>}
      {heading && !split && <p className="resume-mail-metadata">{mailMetadata}</p>}
      <ModalShell title="招聘邮箱设置" open={settingsOpen} busy={['settings','disconnect'].includes(busy)} onClose={() => void closeSettings()} className="resume-mail-dialog"
        danger={workspace.connection?.connected && <Button disabled={Boolean(busy) || syncRunning} onClick={() => void disconnect()} variant="danger">断开并清除密码</Button>}
        secondary={<Button disabled={['settings','disconnect'].includes(busy)} onClick={() => void closeSettings()}>取消</Button>}
        primary={<Button variant="primary" loading={busy === "settings"} disabled={Boolean(busy) || syncRunning} onClick={() => void saveSettings()}>保存并测试连接</Button>}>
      <section className="resume-connection-card">
        <div className="resume-connection-status">
          <StatusTag status={inboxStatusTone(workspace.connection?.connected ? "connected" : "configured")}>{workspace.connection?.connected ? "已连接" : workspace.connection ? "需重连" : "未配置"}</StatusTag>
          <div><b>飞书招聘邮箱</b><small>{workspace.connection ? workspace.connection.accountMasked : "尚未连接邮箱"}</small></div>
          <div><b>{syncRunning ? "本次同步" : "最近同步"}</b><small>{syncRunning ? "正在读取邮件与附件" : fmtDate(workspace.connection?.lastSyncAt || "")}</small></div>

        </div>
        {workspace.connection?.lastError && <InlineNotice className="resume-connection-error" title="最近一次同步未完成" tone="warning">{workspace.connection.lastError}</InlineNotice>}
        <details className="resume-setup" open={!workspace.connection?.connected || workspace.connection?.authMethod === "legacy_oauth"}>
          <summary>{workspace.connection?.authMethod === "imap_password" ? "查看或更换邮箱连接" : "用专用密码连接（推荐）"}</summary>
          <div className="resume-setup-grid" onChangeCapture={() => { settingsDirty.current = true; }}>
            <label><span>飞书邮箱地址</span><input autoComplete="email" inputMode="email" onChange={(event) => setSettings((current) => ({ ...current, email: event.target.value }))} placeholder={workspace.connection?.authMethod === "imap_password" ? workspace.connection.accountMasked : "例如：name@company.com"} value={settings.email} /></label>
            <label><span>第三方客户端专用密码</span><input autoComplete="new-password" onChange={(event) => setSettings((current) => ({ ...current, appPassword: event.target.value }))} placeholder={workspace.connection?.authMethod === "imap_password" ? "留空表示继续使用现有专用密码" : "不是飞书登录密码"} type="password" value={settings.appPassword} /></label>
          </div>
          <p className="resume-setup-help"><a href="https://www.feishu.cn/hc/zh-CN/articles/902478147400-%E5%9C%A8%E7%AC%AC%E4%B8%89%E6%96%B9%E9%82%AE%E7%AE%B1%E5%AE%A2%E6%88%B7%E7%AB%AF%E7%99%BB%E5%BD%95%E9%A3%9E%E4%B9%A6%E9%82%AE%E7%AE%B1" rel="noreferrer" target="_blank">查看飞书官方图文说明</a></p>
        </details>
      </section>
      </ModalShell>

      <ResumeProcessing key={syncRunning?"sync":busy} busy={syncRunning?"sync":busy} />
      {!syncRunning&&workspace.runs[0]&&<p className="resume-sync-summary">最近一次：{runCopy(workspace.runs[0].status)} · 扫描 {workspace.runs[0].scannedCount} 封 · 新增 {workspace.runs[0].importedCount} 份 · 跳过 {workspace.runs[0].skippedCount} 份</p>}
      {notice && !busy && !(split && lastResult?.message === notice) && <InlineNotice className="resume-inbox-notice" title="邮箱处理结果" tone={/未完成|失败|部分|没有返回/.test(notice) ? "warning" : "info"}>{notice}{!activeId && lastResult && <div className="resume-result-links">{applicationLinks(lastResult.candidateId, lastResult.applicationId)}</div>}</InlineNotice>}

      <div className="resume-inbox-controls">
        <Tabs className={split ? "resume-workspace-queues ui-tabs--underline" : "resume-inbox-filters ui-tabs--underline"}
          label="简历处理状态" onValueChange={next => changeQueue(next as InboxQueue)} value={filter}>
          {(split ? ["open", "unlinked", "processed", "duplicate", "all"] as const : ["open", "processed", "unlinked", "all"] as const).map(queue => {
            const label = { open: "待处理", unlinked: "待补关联", processed: "已处理", duplicate: "疑似重复", all: "全部" }[queue];
            const count = queue === "unlinked" ? (split && filter === "unlinked" && !historyUnavailable ? scopedRows.length : undefined)
              : counts[queue];
            return <Tab key={queue} value={queue} disabled={Boolean(busy)}>
              {label}{split ? (
                <span className="ui-tab__count" aria-hidden={count === undefined} title={count === undefined ? "打开后统计" : undefined}>{count ?? "—"}</span>
              ) : count !== undefined && <> <b>{count}</b></>}
            </Tab>;
          })}
        </Tabs>
        {workspace.readScope === "enterprise" && !split && <p className="resume-mail-metadata">全部已接入邮箱的简历</p>}
        {split && <ResumeInboxFilters rows={scopedRows} jobs={jobsById} busy={Boolean(busy)} filters={filters}
          scopeControl={workspace.readScope === "enterprise" ? <Checkbox label="只看我可办理的" checked={ownOnly} disabled={Boolean(busy)} onCheckedChange={checked => {resetIndex();setOwnOnly(checked);}}/> : undefined}
          onChange={next => { resetIndex(); setFilters(next); }} />}
      </div>
      {split ? <div className="resume-workspace-grid" data-motion-region="tab">
        <section aria-label="简历列表" className="resume-workspace-index">
          {pageRows.length ? <>
            <ResumeInboxRows key={JSON.stringify([currentPage, filter, filters, ownOnly])} items={pageRows} activeId={activeId} count={visible.length}
              busy={Boolean(busy)} enterprise={workspace.readScope === "enterprise"} jobs={jobsById} onOpen={openItem} />
            <Pagination label="简历列表分页" disabled={Boolean(busy)} page={currentPage} pageCount={pageCount}
              summary={`第 ${pageStart + 1} 至 ${pageStart + pageRows.length} 份，共 ${visible.length} 份`} onPageChange={next => resetIndex(next)} />
          </> : emptyContent()}
        </section>
        <aside aria-label="简历核对" aria-describedby={activeRow || lastResult ? detailTitleId : undefined} className="resume-workspace-detail" ref={detailRef} tabIndex={sideBySide && (activeRow || lastResult) ? 0 : -1}>
          <Button className="resume-workspace-back" variant="quiet" icon={<ArrowLeft size={16} />} disabled={Boolean(busy)} onClick={closeReview}>返回列表</Button>
          {lastResult ? <div className="resume-workspace-result">
            <h3 id={detailTitleId} tabIndex={-1}>{lastResult.name}</h3>
            <InlineNotice title="处理结果" tone="info">{lastResult.message}</InlineNotice>
            <div className="resume-result-links">
              {applicationLinks(lastResult.candidateId, lastResult.applicationId)}
              {nextItem && <Button variant="primary" disabled={Boolean(busy)} onClick={() => openItem(nextItem)}>处理下一份</Button>}
            </div>
          </div> : activeItem ? <>{reviewContent}{reviewActions}</> : activeRow?.detailDeferred ? <div className="resume-workspace-result">
            <h3 id={detailTitleId}>{resumeName(activeRow)}</h3>
            {detail.error ? <><InlineNotice title="暂时无法读取简历详情" tone="warning">{detail.error}</InlineNotice>
              <Button onClick={() => void retryDetail()}>重新读取详情</Button></> : <p role="status" aria-busy="true">正在读取简历详情…</p>}
          </div> : <div className="resume-workspace-placeholder"><FileText size={30} aria-hidden="true" /><p>{selectedId && !historyUnavailable ? "这份简历已移出当前清单" : "选择一份简历核对资料"}</p></div>}
        </aside>
      </div> : <div data-motion-region="tab">{historyUnavailable || !visible.length ? emptyContent() : (
        <div className="resume-inbox-list">
          {visible.map(item => <article className="resume-mail-row" key={item.id}>
            <div><b>{item.candidateName || item.senderName || "待确认候选人"}</b><small>{item.fileName}</small>
              {rowPosition(item)}
            </div>
            <div className="resume-mail-source"><span>{item.subject || "无主题邮件"}</span><small>{item.senderEmail} · {fmtDate(item.receivedAt)}</small>{workspace.readScope === "enterprise" && item.mailboxOwnerUsername && <small>来源账号：{item.mailboxOwnerUsername}</small>}</div>
            <StatusTag status={inboxStatusTone(item.status)}>{statusCopy(item.status)}</StatusTag>
            <Button disabled={Boolean(busy)} onClick={event => openItem(item, event.currentTarget)}>{canManageItem(item) ? "处理" : "查看"}</Button>
          </article>)}
        </div>
      )}
      </div>}
      <DialogPresence>{!split && Boolean(activeId) && <Drawer motion="smooth" ariaLabel={reviewTitle} open onClose={closeReview} closeOnBackdrop={!busy} closeOnEscape={!busy} className="resume-mail-drawer ui-form-scope">
        <OverlayHeader title={reviewTitle} onClose={closeReview} closeDisabled={Boolean(busy)}/>
        <OverlayBody>
        <ResumeProcessing busy={busy === activeId ? busy : ""} />
        {notice && <InlineNotice title="处理结果" tone={/失败|无法|未完成/.test(notice) ? "warning" : "info"}>{notice}</InlineNotice>}
        {reviewContent}
        {!activeItem && lastResult?.inboxId !== activeId && <p>此记录已移除。</p>}
        {lastResult?.inboxId === activeId && <div className="resume-result-links">
          {applicationLinks(activeItem?.candidateId === lastResult.candidateId ? undefined : lastResult.candidateId,
            activeItem?.applicationId === lastResult.applicationId ? undefined : lastResult.applicationId)}
          {nextItem && <Button onClick={() => { setLastResult(null); setNotice(""); setActiveId(nextItem.id); }}>处理下一份</Button>}
        </div>}
        </OverlayBody>
        {reviewActions && <OverlayFooter>{reviewActions}</OverlayFooter>}
      </Drawer>}</DialogPresence>

      <DialogPresence>{screeningItem && <ScreeningPositionForm open key={screeningRevision} busy={Boolean(busy)} error={notice} item={screeningItem} positions={screeningPositions}
          reason={draftFor(screeningItem).jobId ? "原选岗位当前不可用于筛选，请重新选择在招岗位。" : screeningItem.jobReason || "这份简历尚未关联岗位，请选择要进入筛选的在招岗位。"}
        onCancel={() => setScreeningRevision("")} onConfirm={jobId => {
          void approve(screeningItem, jobId, duplicateIds(screeningItem).length > 0);
        }}/>}</DialogPresence>

      <DialogPresence>{mergeOpen && <ModalShell title="合并到现有人才" open busy={Boolean(busy)} onClose={() => setMergeId("")} className="resume-merge-dialog ui-form-scope"
        secondary={<Button disabled={Boolean(busy)} onClick={() => setMergeId("")}>取消</Button>}
        primary={activeItem && <Button variant="primary" loading={Boolean(busy)} disabled={!draftFor(activeItem).targetTalentId} onClick={() => void merge(activeItem)}>确认合并</Button>}>
        {activeItem ? <div key={activeItem.id}>
          <p>来源：{resumeName(activeItem)} · {activeItem.subject}</p>
          <label><span>选择合并人才</span><ChoiceSelect aria-label="选择合并人才" disabled={Boolean(busy)} value={draftFor(activeItem).targetTalentId}
            placeholder="请选择人才档案" options={mergeOptions(activeItem, talents).map(talent => ({ value: talent.id, label: talent.name, detail: talent.reasons.join("、") }))}
            onValueChange={targetTalentId => updateDraft(activeItem.id, { targetTalentId })} /></label>
          {mergePosition?.status === "active" && <p>投递岗位 · {jobLabel(mergePosition)}</p>}
          {notice && <InlineNotice title="合并结果" tone="warning">{notice}</InlineNotice>}
        </div> : <p role="status">正在处理这份简历…</p>}
      </ModalShell>}</DialogPresence>

      <ModalShell title="同步运行记录" open={runsOpen} onClose={() => setRunsOpen(false)} className="resume-run-log">
        {!workspace.runs.length ? <p>尚未运行同步。</p> : <div>{workspace.runs.map((run) => <article key={run.id}><StatusTag status={inboxStatusTone(run.status)}>{runCopy(run.status)}</StatusTag><b>{run.triggerType === "scheduled" ? "定时同步" : "手动同步"}</b><p>扫描 {run.scannedCount} 封 · 新增 {run.importedCount} 份 · 跳过 {run.skippedCount} 份</p><small>{fmtDate(run.startedAt)} · {run.actorUsername}</small>{run.errorMessage && <em>{run.errorMessage}</em>}</article>)}</div>}
      </ModalShell>
    </section>
  );
}
