"use client";

import { CheckCircle2, ChevronDown, Download, FileCheck2, FileUp, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { loadDeliverablesSnapshot } from "../../features/projects/deliverablesClient.mjs";
import { createLatestRequestCoordinator } from "../../lib/client/latestRequest.mjs";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { useDialogs } from "../components/DialogProvider";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Disclosure } from "../components/ui/Disclosure";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { ReadableText } from "../components/ui/ReadableText";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { useTransientToast } from "../components/ui/useTransientToast";
import { extractDeliverableMaterial, supportedDeliverableMaterialExtensions } from "../workbench/materialReader";
import { BUSINESS_TIME_ZONE } from "./taskDeadline";
import type { ProjectAccountOption, ProjectHub } from "./projectHubTypes";
import { projectMemberLabel } from "./ProjectAccountSelect";
import type { DeliverableGroupsResponse } from "../../lib/projects/diff/contracts";
import { DeliverableLensEntry } from "./diff/DeliverableLens";

type Review = {
  summary: string;
  readiness: "ready" | "revise" | "blocked";
  checks: Array<{ label: string; status: "pass" | "risk" | "missing"; evidence: string }>;
  gaps: string[];
  suggestions: string[];
};
type Deliverable = {
  id: string; projectId: string; taskId: string; uploaderUsername: string;
  note: string; sourceName: string; sourceType: string; sourceSize: number;
  visibility: "project" | "managers"; version: number;
  aiStatus: "idle" | "reviewed" | "unavailable"; aiReview: Review | null;
  acceptanceStatus: "pending" | "accepted" | "returned";
  acceptanceNote: string; decidedBy: string; decidedAt: string;
  createdAt: string; updatedAt: string;
};
type ProjectNotification = {
  id: string; projectId: string; recipientUsername: string; actorUsername: string;
  notificationType: "deliverable_accepted" | "deliverable_returned" | "automation_reminder" | "project_comment" | "project_event";
  title: string; message: string; deliverableId: string;
  readAt: string; createdAt: string;
};

const submissionTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const readiness = { ready: "可进入验收", revise: "建议修改", blocked: "存在关键阻断" };
const acceptanceLabels = {
  pending: "待验收",
  accepted: "已接收",
  returned: "已退回",
};

export function ProjectDeliverables({
  accountOptions = [],
  canManage,
  canDecide,
  currentDisplayName,
  currentUsername,
  embedded = false,
  project,
  readOnly,
}: {
  accountOptions?: ProjectAccountOption[];
  canManage: boolean;
  canDecide: boolean;
  currentDisplayName: string;
  currentUsername: string;
  embedded?: boolean;
  project: ProjectHub;
  readOnly: boolean;
}) {
  const dialogs = useDialogs();
  const [items, setItems] = useState<Deliverable[]>([]);
  const [notifications, setNotifications] = useState<ProjectNotification[]>([]);
  const [taskId, setTaskId] = useState(project.actions[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [foldOverrides, setFoldOverrides] = useState<Record<string, boolean>>({});
  const [visibility, setVisibility] = useState<"project" | "managers">("project");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [groupChoice, setGroupChoice] = useState("new");
  const [groupTitle, setGroupTitle] = useState("");
  const [groupData, setGroupData] = useState<DeliverableGroupsResponse | null>(null);
  const [groupError, setGroupError] = useState("");
  const [composeExpanded, setComposeExpanded] = useState<boolean | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(project.hasDirectAccess !== false);
  const [actionError, setActionError] = useState("");
  const [highlightedId, setHighlightedId] = useState("");
  const mutation = useRef(false);
  useTransientToast(notice, "info", { key: `project-deliverables-${project.id}-notice` });
  const [stateProjectId, setStateProjectId] = useState(project.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [requestCoordinator] = useState(createLatestRequestCoordinator);
  const currentProjectIdRef = useRef(project.id);
  currentProjectIdRef.current = project.id; // eslint-disable-line react-hooks/refs -- stale completions must see a project change before effects run.
  if (stateProjectId !== project.id) {
    setStateProjectId(project.id);
    setItems([]);
    setNotifications([]);
    setTaskId(project.actions[0]?.id ?? "");
    setNote("");
    setDecisionNotes({});
    setFoldOverrides({});
    setVisibility("project");
    setBusy("");
    setNotice("");
    setGroupChoice("new");
    setGroupTitle("");
    setGroupData(null);
    setGroupError("");
    setComposeExpanded(null);
    setPendingFile(null);
    setLoading(project.hasDirectAccess !== false);
    setActionError("");
    setHighlightedId("");
  }

  useEffect(() => {
    const controller = new AbortController();
    const requestedProjectId = project.id;
    if (project.hasDirectAccess === false) return () => controller.abort();
    void fetchForgeJson<DeliverableGroupsResponse>(`/api/project-hubs/deliverable-groups?projectId=${encodeURIComponent(project.id)}`, { cache: "no-store", signal: controller.signal })
      .then(({ response, data }) => {
        if (controller.signal.aborted || currentProjectIdRef.current !== requestedProjectId) return;
        if (!response.ok) throw new Error("版本关系暂时无法加载，请刷新后重试。");
        setGroupData(data); setGroupError("");
      }).catch(() => { if (!controller.signal.aborted && currentProjectIdRef.current === requestedProjectId) setGroupError("版本关系暂时无法加载，请刷新后重试。"); });
    return () => controller.abort();
  }, [project.id, project.hasDirectAccess, items.length]);

  useEffect(() => {
    const projectId = project.id;
    const requestKey = `deliverables:${projectId}`;
    if (inputRef.current) inputRef.current.value = "";
    if (project.hasDirectAccess === false) {
      requestCoordinator.invalidate(requestKey);
      return;
    }
    const lease = requestCoordinator.begin(requestKey);
    void loadDeliverablesSnapshot(projectId, lease.signal, fetchForgeJson)
      .then((snapshot: { projectId: string; deliverables: Deliverable[]; notifications: ProjectNotification[] }) => {
        if (snapshot.projectId !== projectId || currentProjectIdRef.current !== projectId
          || !requestCoordinator.isCurrent(lease, `deliverables:${currentProjectIdRef.current}`)) return;
        setItems(snapshot.deliverables);
        setNotifications(snapshot.notifications);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        if (requestCoordinator.isCurrent(lease) && currentProjectIdRef.current === projectId) {
          setNotice(error instanceof Error ? error.message : "交付物加载失败，请稍后重试。");
          setLoading(false);
        }
      });
    return () => requestCoordinator.invalidate(requestKey);
  }, [project.hasDirectAccess, project.id, requestCoordinator]);
  useEffect(() => () => requestCoordinator.dispose(), [requestCoordinator]);
  const isCurrentProject = (projectId: string) => currentProjectIdRef.current === projectId;
  const assignees = [currentUsername, currentDisplayName]
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const availableTasks = readOnly
    ? []
    : canManage
    ? project.actions
    : project.actions.filter((task) =>
        assignees.includes(task.owner.trim().toLowerCase()),
      );
  const selectedTaskId = availableTasks.some((task) => task.id === taskId)
    ? taskId
    : availableTasks[0]?.id ?? "";

  async function upload(file: File) {
    if (!selectedTaskId || busy || mutation.current) return;
    if (groupChoice === "new" && !groupTitle.trim()) { setNotice("请填写本项交付的名称。"); return; }
    const projectId = project.id;
    const capturedTaskId = selectedTaskId;
    const capturedNote = note;
    const capturedVisibility = visibility;
    const capturedGroup = groupChoice;
    const capturedTitle = groupTitle.trim();
    mutation.current = true;
    requestCoordinator.invalidate(`deliverables:${projectId}`);
    setBusy("upload");
    setActionError("");
    setNotice("正在读取并提交文件…");
    try {
      const material = await extractDeliverableMaterial(file);
      const form = new FormData();
      form.append("projectId", projectId);
      form.append("taskId", capturedTaskId);
      form.append("note", capturedNote);
      form.append("visibility", capturedVisibility);
      form.append("file", file);
      if (capturedGroup === "new") form.append("groupTitle", capturedTitle);
      else form.append("groupId", capturedGroup);
      form.append("material", JSON.stringify(material));
      const { response, data } = await fetchForgeJson<{
        deliverable?: Deliverable; error?: string;
      }>("/api/project-hubs/deliverables", { method: "POST", body: form });
      if (!response.ok || !data.deliverable) throw new Error(data.error || "交付物上传失败。");
      const savedDeliverable = data.deliverable;
      if (isCurrentProject(projectId)) {
        setItems((current) => [savedDeliverable, ...current]);
        setNote("");
        setPendingFile(null);
        setComposeExpanded(false);
        setHighlightedId(savedDeliverable.id);
        if (inputRef.current) inputRef.current.value = "";
        setBusy(`review:${savedDeliverable.id}`);
        setNotice("文件已提交，正在进行 AI 检查…");
      }
      try {
        const reviewResult = await fetchForgeJson<{
          deliverable?: Deliverable; error?: string;
        }>("/api/project-hubs/deliverables", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: savedDeliverable.id, action: "review" }),
        });
        if (!reviewResult.response.ok || !reviewResult.data.deliverable) {
          throw new Error(reviewResult.data.error || "FORGE检查暂时未完成。");
        }
        if (isCurrentProject(projectId)) {
          setItems((current) => current.map((item) =>
            item.id === savedDeliverable.id ? reviewResult.data.deliverable! : item,
          ));
          setNotice("文件已提交，AI 检查已完成，等待项目负责人验收。");
        }
      } catch (reviewError) {
        const reason = reviewError instanceof Error ? reviewError.message : "FORGE检查暂时未完成。";
        if (isCurrentProject(projectId)) {
          setItems(current => current.map(item => item.id === savedDeliverable.id ? { ...item, aiStatus: "unavailable" } : item));
          setActionError(`文件已提交，AI 检查未完成：${reason} 请在该版本重新发起检查。`);
        }
      }
    } catch (caught) {
      if (isCurrentProject(projectId)) setActionError(caught instanceof Error ? caught.message : "文件提交失败，请重试。");
    } finally {
      mutation.current = false;
      if (isCurrentProject(projectId)) {
        setBusy("");
      }
    }
  }

  async function act(id: string, action: "review" | "case") {
    if (busy || mutation.current) return;
    mutation.current = true;
    const projectId = project.id;
    requestCoordinator.invalidate(`deliverables:${projectId}`);
    setBusy(`${action}:${id}`);
    setActionError("");
    setNotice(action === "review" ? "正在进行 AI 检查…" : "正在保存个人案例…");
    try {
      const { response, data } = await fetchForgeJson<{
        deliverable?: Deliverable; message?: string; error?: string;
      }>("/api/project-hubs/deliverables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) throw new Error(data.error || "操作失败。");
      if (!isCurrentProject(projectId)) return;
      if (data.deliverable) {
        setItems((current) =>
          current.map((item) => item.id === id ? data.deliverable! : item),
        );
      }
      setNotice(data.message || "FORGE检查已完成。请由项目成员决定是否验收。");
    } catch (caught) {
      if (isCurrentProject(projectId)) setActionError(caught instanceof Error ? caught.message : "操作失败，请重试。");
    } finally { mutation.current = false; if (isCurrentProject(projectId)) setBusy(""); }
  }

  async function decide(id: string, decision: "accepted" | "returned") {
    if (busy || mutation.current || !canDecide) return;
    const decisionNote = decisionNotes[id]?.trim() ?? "";
    if (decision === "returned" && !decisionNote) {
      setNotice("退回时请填写具体原因和修改要求。");
      return;
    }
    const projectId = project.id;
    mutation.current = true;
    requestCoordinator.invalidate(`deliverables:${projectId}`);
    setBusy(`decision:${decision}:${id}`);
    setActionError("");
    setNotice(decision === "accepted" ? "正在记录人工验收结论…" : "正在退回并通知提交人…");
    try {
      const { response, data } = await fetchForgeJson<{
        deliverable?: Deliverable; message?: string; error?: string;
      }>("/api/project-hubs/deliverables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action: "decision",
          decision,
          note: decisionNote,
        }),
      });
      if (!response.ok || !data.deliverable) {
        throw new Error(data.error || "验收状态保存失败。");
      }
      if (!isCurrentProject(projectId)) return;
      setItems((current) =>
        current.map((item) => item.id === id ? data.deliverable! : item),
      );
      setDecisionNotes((current) => ({ ...current, [id]: "" }));
      setNotice(data.message || (decision === "accepted" ? "交付物已接收。" : "交付物已退回修改，提交人会收到通知。"));
    } catch (caught) {
      if (isCurrentProject(projectId)) setActionError(caught instanceof Error ? caught.message : "验收状态保存失败，请重试。");
    } finally {
      mutation.current = false;
      if (isCurrentProject(projectId)) setBusy("");
    }
  }

  async function markNotificationsRead(id?: string) {
    const projectId = project.id;
    requestCoordinator.invalidate(`deliverables:${projectId}`);
    const { response } = await fetchForgeJson<{ ok?: boolean }>(
      "/api/project-hubs/notifications",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, id }),
      },
    );
    if (!response.ok || !isCurrentProject(projectId)) return;
    setNotifications((current) =>
      current.map((item) =>
        !id || item.id === id
          ? { ...item, readAt: item.readAt || new Date().toISOString() }
          : item,
      ),
    );
  }

  async function remove({ id, sourceName }: Deliverable) {
    if (busy || mutation.current) return;
    if (!(await dialogs.confirm({
      title: "删除交付物？",
      description: `将从项目移除《${sourceName}》及其交付记录。`,
      confirmLabel: "删除交付物",
      tone: "danger",
    })) || mutation.current) return;
    mutation.current = true;
    const projectId = project.id;
    requestCoordinator.invalidate(`deliverables:${projectId}`);
    setBusy(`delete:${id}`);
    setActionError("");
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        `/api/project-hubs/deliverables?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error(data.error || "交付物删除失败，请重试。");
      if (!isCurrentProject(projectId)) return;
      setItems((current) => current.filter((item) => item.id !== id));
      setNotifications((current) => current.filter((item) => item.deliverableId !== id));
      setNotice("交付物已删除。");
    } catch (caught) {
      if (isCurrentProject(projectId)) setActionError(caught instanceof Error ? caught.message : "交付物删除失败，请重试。");
    } finally {
      mutation.current = false;
      if (isCurrentProject(projectId)) setBusy("");
    }
  }

  const lensEntry = <DeliverableLensEntry key={project.id} projectId={project.id} tasks={project.actions} readOnly={readOnly} />;
  const composeOpen = composeExpanded ?? (!loading && items.length === 0);

  useEffect(() => {
    if (!highlightedId) return;
    const record = document.getElementById(`deliverable-${highlightedId}`);
    record?.scrollIntoView?.({ block: "nearest" });
    record?.focus({ preventScroll: true });
  }, [highlightedId]);

  const content = (
      <div className="project-deliverables-body">
      {actionError && <InlineNotice tone="error">{actionError}</InlineNotice>}
      {loading && <p role="status">正在读取交付记录…</p>}


      {availableTasks.length ? (
        <section className="deliverable-compose">
          <SectionHeader actions={<Button aria-expanded={composeOpen} disabled={Boolean(busy)} onClick={() => setComposeExpanded(!composeOpen)}>{composeOpen ? "收起提交表单" : "提交新版本"}</Button>} headingLevel={3} title={composeOpen ? "提交新版本" : "交付记录"} />
          <div hidden={!composeOpen}>
          <div className="deliverable-compose-grid">
            <Field className="deliverable-field deliverable-task-field" label="关联任务">
              <ChoiceSelect aria-label="关联任务" disabled={Boolean(busy)} onValueChange={(next) => { setTaskId(next); setGroupChoice("new"); }} value={selectedTaskId} options={availableTasks.map((task) => ({ value: task.id, label: task.task || "未命名任务" }))} />
            </Field>
            <Field label="版本关系"><ChoiceSelect aria-label="版本关系" value={groupChoice} disabled={Boolean(busy)} onValueChange={setGroupChoice} options={[{ value: "new", label: "建立新交付" }, ...(groupData?.groups?.filter(group => group.taskId === selectedTaskId).map(group => ({ value: group.id, label: `追加版本 · ${group.title}` })) ?? [])]} /></Field>
            {groupChoice === "new" && <Field className="deliverable-name-field" label="本项交付的名称" required><input value={groupTitle} maxLength={120} disabled={Boolean(busy)} onChange={event => setGroupTitle(event.target.value)} placeholder="为这份交付命名" /></Field>}
            <Field className="deliverable-field deliverable-note-field" label="提交说明">
              <input disabled={Boolean(busy)} onChange={(event) => setNote(event.target.value)} placeholder="完成了什么，希望重点检查什么（可选）" value={note} />
            </Field>
            {canManage ? (
              <Field className="deliverable-field deliverable-visibility-field" label="可见范围">
                <ChoiceSelect aria-label="可见范围" disabled={Boolean(busy)} onValueChange={(next) => setVisibility(next as "project" | "managers")} value={visibility} options={[{ value: "project", label: "项目成员可见" }, { value: "managers", label: "仅项目管理者可见" }]} />
              </Field>
            ) : <div className="deliverable-field deliverable-visibility-static"><span>可见范围</span><StatusTag status="neutral">项目成员可见</StatusTag></div>}
          </div>
          <div className="deliverable-submit-row">
            <small>支持 PDF、Office 文档、HTML 与文本（单文件 ≤ 100MB）</small>
            <input accept={supportedDeliverableMaterialExtensions} hidden onChange={(event) => { setPendingFile(event.target.files?.[0] ?? null); setActionError(""); }} ref={inputRef} type="file" />
            <Button actionId="project-deliverable-choose-file" disabled={Boolean(busy)} icon={<FileUp size={16} strokeWidth={1.8} />} onClick={() => inputRef.current?.click()} variant="secondary">{pendingFile ? "更换文件" : "选择文件"}</Button>
            <Button actionId="project-deliverable-upload" disabled={Boolean(busy) || !pendingFile || (groupChoice === "new" && !groupTitle.trim())} loading={busy === "upload"} onClick={() => { if (pendingFile) void upload(pendingFile); }} variant="primary">{busy === "upload" ? "正在提交…" : "提交文件"}</Button>
          </div>
          {groupError && <InlineNotice className="deliverable-system-notice" title="版本关系状态">{groupError}</InlineNotice>}
          {pendingFile && <p className="deliverable-pending-file">待提交：{pendingFile.name}</p>}
          </div>
        </section>
      ) : !readOnly ? (
        <InlineNotice className="deliverable-empty" title="当前没有可提交任务">
          {project.actions.length
            ? "目前没有分配给你账号的任务。请让PM把责任人设置为你的用户名或当前昵称。"
            : "暂无可上传交付物的任务。"}
        </InlineNotice>
      ) : null}

      {notifications.length > 0 && (
        <section className="project-notifications">
          <SectionHeader
            actions={notifications.some((item) => !item.readAt) ? (
              <Button actionId="project-notifications-mark-all-read" onClick={() => void markNotificationsRead()} variant="secondary">
                全部已读
              </Button>
            ) : undefined}
            description={`${notifications.filter((item) => !item.readAt).length} 条未读`}
            headingLevel={3}
            title="项目通知"
          />
          <div>
            {notifications.map((item) => (
              <article className={item.readAt ? "" : "unread"} key={item.id}>
                <div>
                  <b>{item.title}</b>
                  <p>{item.message}</p>
                  <small>{submissionTime.format(new Date(item.createdAt))}</small>
                </div>
                {!item.readAt && (
                  <Button actionId={`project-notification-${item.id}-mark-read`} onClick={() => void markNotificationsRead(item.id)} variant="secondary">
                    标为已读
                  </Button>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="deliverable-list">
        {items.map((item, itemIndex) => {
          const task = project.actions.find((value) => value.id === item.taskId);
          const own = item.uploaderUsername.toLowerCase() === currentUsername.toLowerCase();
          const uploader = own ? currentDisplayName || currentUsername : projectMemberLabel(accountOptions, item.uploaderUsername);
          const folded = foldOverrides[item.id] ?? item.acceptanceStatus !== "pending";
          return (
            <article className={`deliverable-record status-${item.acceptanceStatus}${folded ? " is-folded" : ""}`} id={`deliverable-${item.id}`} tabIndex={-1} data-new={item.id === highlightedId || undefined} key={item.id}>
              <header className="deliverable-record-head">
                <span className="deliverable-record-index">{String(itemIndex + 1).padStart(2, "0")}</span>
                <div className="deliverable-record-title">
                <div className="deliverable-record-kicker">
                  <span>{task?.task || "历史任务"}</span>
                    <StatusTag status={item.acceptanceStatus === "returned" ? "danger" : item.acceptanceStatus === "accepted" ? "success" : "neutral"}>{acceptanceLabels[item.acceptanceStatus]}</StatusTag>
                  </div>
                  <h3>{item.sourceName}</h3>
                  {item.note && <p>{item.note}</p>}
                </div>
                <dl className="deliverable-record-meta">
                  <div><dt>提交人</dt><dd className="project-person"><PersonAvatar name={uploader} size="xs" />{uploader}</dd></div>
                  <div><dt>提交时间</dt><dd><time dateTime={item.createdAt}>{submissionTime.format(new Date(item.createdAt))}</time></dd></div>
                </dl>
                <IconButton
                  actionId={`project-deliverable-${item.id}-fold`}
                  className="deliverable-fold-toggle"
                  label={folded ? `展开交付物 ${item.sourceName} 的详情` : `折叠交付物 ${item.sourceName} 的详情`}
                  onClick={() => setFoldOverrides((current) => ({ ...current, [item.id]: !folded }))}
                  tooltip={false}
                ><ChevronDown className="deliverable-fold-icon" size={16} strokeWidth={1.8} /></IconButton>
              </header>
              <div className="deliverable-record-detail" hidden={folded}>
              <div className="deliverable-stagebar" aria-label="交付物处理进度">
                <span className="is-complete"><i>01</i><b>文件已提交</b></span>
                <span className={item.aiReview ? "is-complete" : item.aiStatus === "unavailable" ? "is-risk" : "is-current"}>
                  <i>02</i><b>{busy === `review:${item.id}` ? "正在检查…" : item.aiReview ? "AI 已检查" : item.aiStatus === "unavailable" ? "检查待重试" : "等待 AI 检查"}</b>
                </span>
                <span className={item.acceptanceStatus === "accepted" ? "is-complete" : item.acceptanceStatus === "returned" ? "is-risk" : item.aiReview ? "is-current" : ""}>
                  <i>03</i><b>{acceptanceLabels[item.acceptanceStatus]}</b>
                </span>
              </div>
              <ActionBar className="deliverable-actions" label={`${item.sourceName} 操作`}>
                <ButtonLink actionId={`project-deliverable-${item.id}-download`} href={`/api/project-hubs/deliverables?id=${encodeURIComponent(item.id)}`} icon={<Download size={15} strokeWidth={1.8} />} variant="secondary">下载原件</ButtonLink>
                {!readOnly && <Button actionId={`project-deliverable-${item.id}-review`} disabled={Boolean(busy)} icon={<FileCheck2 size={15} strokeWidth={1.8} />} loading={busy === `review:${item.id}`} onClick={() => void act(item.id, "review")}>让FORGE检查
                </Button>}
                {!readOnly && own && item.acceptanceStatus === "accepted" && (
                  <Button actionId={`project-deliverable-${item.id}-archive-case`} disabled={Boolean(busy)} icon={<CheckCircle2 size={15} strokeWidth={1.8} />} loading={busy === `case:${item.id}`} onClick={() => void act(item.id, "case")}>
                    沉淀到个人案例库
                  </Button>
                )}
                {!readOnly && (own || canManage) && (
                  <IconButton
                    actionId={`project-deliverable-${item.id}-delete`}
                    className="danger"
                    disabled={Boolean(busy)}
                    label={`删除交付物 ${item.sourceName}`}
                    onClick={() => void remove(item)}
                    tone="danger"
                    tooltip={false}
                  ><Trash2 size={16} strokeWidth={1.8} /></IconButton>
                )}
              </ActionBar>
              {item.aiReview && (
                <section className={`deliverable-review is-${item.aiReview.readiness}`}>
                  <SectionHeader actions={<StatusTag status={item.aiReview.readiness === "blocked" ? "danger" : item.aiReview.readiness === "ready" ? "success" : "warning"}>{readiness[item.aiReview.readiness]}</StatusTag>} headingLevel={4} title="AI验收检查" />
                  <ReadableText text={item.aiReview.summary} />
                  <div className="deliverable-review-checks">
                    {item.aiReview.checks.map((check, index) => (
                      <article key={`${check.label}-${index}`}>
                        <StatusTag status={check.status === "pass" ? "success" : check.status === "missing" ? "neutral" : "warning"}>{check.status === "pass" ? "通过" : check.status === "missing" ? "缺失" : "风险"}</StatusTag>
                        <b>{check.label}</b>
                        <ReadableText text={check.evidence} />
                      </article>
                    ))}
                  </div>
                  {item.aiReview.suggestions.length > 0 && (
                    <aside className="deliverable-suggestions">
                      <span>建议调整</span>
                      <ul>{item.aiReview.suggestions.map((value) => <li key={value}><ReadableText text={value} /></li>)}</ul>
                    </aside>
                  )}
                </section>
              )}
              {item.aiReview && canDecide && item.acceptanceStatus === "pending" && (
                <section className="deliverable-acceptance">
                  <SectionHeader headingLevel={4} title="人工验收" />
                  <Field label="验收备注">
                    <textarea
                    onChange={(event) =>
                      setDecisionNotes((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                    placeholder="退回时请写明原因、修改要求和再次提交的标准。"
                    value={decisionNotes[item.id] ?? ""}
                  /></Field>
                  <ActionBar label="人工验收操作">
                    <Button
                      actionId={`project-deliverable-${item.id}-accept`}
                      disabled={Boolean(busy)}
                      loading={busy === `decision:accepted:${item.id}`}
                      icon={<CheckCircle2 size={15} strokeWidth={1.8} />}
                      onClick={() => void decide(item.id, "accepted")}
                      variant="primary"
                    >
                      接收交付物
                    </Button>
                    <Button
                      actionId={`project-deliverable-${item.id}-return`}
                      disabled={Boolean(busy) || !(decisionNotes[item.id]?.trim())}
                      loading={busy === `decision:returned:${item.id}`}
                      icon={<RotateCcw size={15} strokeWidth={1.8} />}
                      onClick={() => void decide(item.id, "returned")}
                      variant="danger"
                    >
                      退回修改
                    </Button>
                  </ActionBar>
                </section>
              )}
              {item.acceptanceStatus !== "pending" && (
                <section className={`deliverable-decision is-${item.acceptanceStatus}`}>
                  <span>验收结论</span>
                  <div>
                    <b>{acceptanceLabels[item.acceptanceStatus]} · {projectMemberLabel(accountOptions, item.decidedBy)}</b>
                    <small>{item.decidedAt ? submissionTime.format(new Date(item.decidedAt)) : ""}</small>
                    <ReadableText text={item.acceptanceNote || (item.acceptanceStatus === "accepted" ? "PM已确认接收。" : "请按退回要求修改后提交新版本。")} />
                  </div>
                </section>
              )}
              </div>
            </article>
          );
        })}
        {!items.length && <InlineNotice className="deliverable-empty" title="暂无交付物" />}
      </div>
      </div>
  );

  if (embedded) {
    return (
      <section className="project-deliverables project-embedded-panel">
        <SectionHeader
          actions={<><span className="deliverables-summary-count"><small>记录</small><b>{items.length}</b></span>{lensEntry}</>}
          className="project-execution-heading"
          title="交付与验收"
        />
        {content}
      </section>
    );
  }

  return (
    <Disclosure
      actionId="project-deliverables-toggle"
      actions={lensEntry}
      className="project-deliverables"
      defaultExpanded
      marker={<ChevronDown />}
      label={<>
        <div className="deliverables-summary-copy">
          <div>
            <h2>交付与验收</h2>

          </div>
        </div>
        <div className="deliverables-summary-count">
          <small>记录</small>
          <b>{items.length}</b>
        </div>
      </>}
    >
      {content}
    </Disclosure>
  );
}
