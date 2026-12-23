"use client";

import { displayWorkTitle } from "../../lib/recordTitle";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Clock3, Ellipsis, Pencil, Send, Trash2 } from "lucide-react";
import { ToneCheckbox } from "../../vendor/tone/ui/checkbox";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { checkWorkItemChange, submitWorkItemChange, type WorkItemChange, type WorkItemEdit, type WorkItemIssue } from "../../lib/client/workItemChange";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useCompletionFeedback } from "../components/useCompletionFeedback";
import { Button } from "../components/ui/Button";
import { DialogPresence } from "../components/ui/Dialog";
import { Menu, MenuItem } from "../components/ui/Menu";
import { useToast } from "../components/ui/Toast";
import { WorkItemEditor } from "../operations/CreateWorkItemButton";
import { WorkItemActionDialog } from "../operations/WorkItemActionDialog";
import { readWorkItemDirectory } from "../operations/workItemDirectory";
import { TaskFocusContext } from "./TodayQueue";

type Task = {
  id: string; version: number; title: string; detail: string; dueAt: string; projectId: string; assignedTo: string;
};
type Action = "edit" | "transfer" | "delay" | "remove";
type Change = WorkItemChange | WorkItemEdit;
type Directory = Awaited<ReturnType<typeof readWorkItemDirectory>>["directory"];

type ItemProps = { item: Task; canTransfer: boolean; canRemove: boolean };
export type TaskControls = {
  checkbox: ReactNode;
  menu: ReactNode;
  notice: ReactNode;
  busy: boolean;
  blocked: boolean;
  done: boolean;
  complete: () => Promise<void>;
  edit: () => void;
};

export const TaskControlsContext = createContext<TaskControls | null>(null);

function WorkItemRow({ children }: { children: ReactNode }) {
  const { checkbox, menu, notice, done, busy } = useContext(TaskControlsContext)!;
  return <li className="today-task" data-completed={done || undefined} aria-busy={busy}>
    {checkbox}
    {children}
    {menu}
    {notice}
  </li>;
}

export function CompleteWorkItem({ children, ...props }: ItemProps & { children: ReactNode }) {
  return <WorkItemControls {...props}><WorkItemRow>{children}</WorkItemRow></WorkItemControls>;
}

export function WorkItemControls({ item, canTransfer, canRemove, children, mobileFeedback, onRefresh }: ItemProps & {
  children: ReactNode;
  mobileFeedback?: (message: string) => void;
  onRefresh?: (id: string) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const waitForCheckmark = useCompletionFeedback();
  const pending = useRef(false);
  const rememberTask = useContext(TaskFocusContext)!;
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [action, setAction] = useState<Action>();
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [issue, setIssue] = useState<WorkItemIssue>();
  const [unconfirmed, setUnconfirmed] = useState<Change>();

  useEffect(() => {
    if (action !== "transfer") return;
    const controller = new AbortController();
    void readWorkItemDirectory(controller.signal).then(({ access, directory }) => {
      if (controller.signal.aborted) return;
      if (!access.canEdit) {
        setAction(undefined);
        setIssue({ kind: "denied", message: "当前没有办理权限，请刷新事项。" });
        return;
      }
      setDirectory(directory);
    }).catch(() => {
      if (!controller.signal.aborted) setIssue({ kind: "failed", message: "无法读取经办人名单，请关闭后重试。" });
    });
    return () => controller.abort();
  }, [action]);

  function openAction(next: Action) {
    setIssue(undefined);
    setAction(next);
  }

  function close() {
    setAction(undefined);
    setDirectory(null);
    setIssue(undefined);
  }

  function refreshed(message: string) {
    setSaved(true);
    if (mobileFeedback) mobileFeedback(message);
    else toast.show(message, "success");
    window.dispatchEvent(new Event("forge:work-items-changed"));
    if (onRefresh) onRefresh(item.id);
    else {
      rememberTask(item.id);
      router.refresh();
    }
  }

  async function save(change: Change, verify = false) {
    if (pending.current || saved) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = verify ? await checkWorkItemChange(change) : await submitWorkItemChange(change);
      if ("message" in result) {
        if (result.kind !== "failed") setAction(undefined);
        setIssue(result);
        setUnconfirmed(result.kind === "unknown" ? change : undefined);
        return;
      }
      close();
      setUnconfirmed(undefined);
      const completed = "status" in change && change.status === "completed";
      if (completed) {
        setDone(true);
        await waitForCheckmark();
      }
      const label = completed ? "已完成" : "title" in change ? "已保存" : "assignedTo" in change ? "已转交" : "已延后";
      refreshed(mobileFeedback ? label + "待办" : label + "「" + ("title" in change ? change.title : displayWorkTitle(item.title)) + "」");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function recycle() {
    if (pending.current || saved) return;
    pending.current = true;
    setBusy(true);
    try {
      const query = new URLSearchParams({ kind: "work-item", id: item.id });
      const response = await tenantFetch("/api/operations?" + query, { method: "DELETE" });
      if (!response.ok) {
        const { error } = await response.json() as { error: string };
        setIssue({ kind: "conflict", message: error });
        setAction(undefined);
        return;
      }
      close();
      refreshed("已移入回收站");
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error;
      setAction(undefined);
      setIssue({ kind: "conflict", message: "未能确认移入结果，请刷新后核对。" });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const blocked = busy || saved || Boolean(issue && issue.kind !== "failed");
  const complete = () => save({ id: item.id, expectedVersion: item.version, status: "completed" });
  const edit = () => openAction("edit");
  const checkbox = <ToneCheckbox className="tone-touch-target today-task-check" checked={done} disabled={blocked}
      ariaLabel={"完成事项 " + displayWorkTitle(item.title)} onCheckedChange={() => void complete()} />;
  const menu = done ? <span role="status" className="today-complete-done">已完成</span> :
      <Menu disabled={blocked} label={displayWorkTitle(item.title) + "的更多操作"} mobileTitle="待办操作" triggerContent={<Ellipsis size={17} aria-hidden="true" />}
        className="today-task-menu" surfaceClassName="today-task-options" portal>
        <MenuItem onSelect={edit}><Pencil size={15} />编辑事项</MenuItem>
        <MenuItem onSelect={() => openAction("delay")}><Clock3 size={15} />延后 3 天</MenuItem>
        {canTransfer && <MenuItem onSelect={() => openAction("transfer")}><Send size={15} />转交事项</MenuItem>}
        {canRemove && <MenuItem tone="danger" onSelect={() => openAction("remove")}><Trash2 size={15} />移入回收站</MenuItem>}
      </Menu>;
  const notice = !action && issue && <div className="today-task-issue" role="alert">
      {issue.message}
      {unconfirmed ? <Button size="small" loading={busy} onClick={() => void save(unconfirmed, true)}>核对状态</Button> :
        issue.kind !== "failed" && <Button size="small" onClick={() => onRefresh ? onRefresh(item.id) : router.refresh()}>刷新事项</Button>}
    </div>;

  return <>
    <TaskControlsContext.Provider value={{ checkbox, menu, notice, busy, blocked, done, complete, edit }}>
      {children}
    </TaskControlsContext.Provider>
    <DialogPresence>
      {action === "edit" && <WorkItemEditor editing={{ item, busy, error: issue?.message, onConfirm: save }} onClose={close} />}
    </DialogPresence>
    <DialogPresence>
      {(action === "transfer" || action === "delay") && <WorkItemActionDialog item={item} action={action}
        directory={directory} busy={busy} error={issue?.message} onClose={close} onConfirm={save} />}
    </DialogPresence>
    <DialogPresence>
      {action === "remove" && <ConfirmDialog open busy={busy} title="将待办移入回收站？"
        description={item.projectId ? `“${displayWorkTitle(item.title)}”也会从所属项目移除。可以从回收站恢复，历史版本会保留。` : `“${displayWorkTitle(item.title)}”将从待办列表移除，可以从回收站恢复。`}
        confirmLabel="移入回收站" onCancel={close} onConfirm={() => void recycle()} />}
    </DialogPresence>
  </>;
}
