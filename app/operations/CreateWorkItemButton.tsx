"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { ToneDatePicker } from "../../vendor/tone/ui/date-picker";
import { ToneTimePicker } from "../../vendor/tone/ui/time-picker";
import { Button, ButtonLink } from "../components/ui/Button";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { DialogPresence, FormDialog } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { useToast } from "../components/ui/Toast";
import type { WorkItemEdit } from "../../lib/client/workItemChange";
import { businessClock, taskDeadline } from "../projects/taskDeadline";
import { readWorkItemDirectory } from "./workItemDirectory";
import "../components/ui/date-input.css";
import "./work-item-action.css";
import "./create-work-item.css";

type Issue = { kind: "directory" | "denied" | "submit" | "unknown"; message: string };

export function CreateWorkItemButton({ iconOnly = false, onCreated }: { iconOnly?: boolean; onCreated?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="primary" iconOnly={iconOnly} icon={<Plus size={iconOnly ? 18 : 16} />} aria-label="新建待办" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {!iconOnly && "新建待办"}
    </Button>
    <DialogPresence>
      {open && <WorkItemEditor onCreated={onCreated} onClose={() => setOpen(false)} />}
    </DialogPresence>
  </>;
}

type Editing = {
  item: { id: string; title: string; detail: string; dueAt: string; version: number };
  busy: boolean;
  error?: string;
  onConfirm: (change: WorkItemEdit) => void;
};

export function WorkItemEditor({ editing, open = true, onClose, onExitComplete, onCreated }: {
  editing?: Editing;
  onCreated?: () => void;
  open?: boolean;
  onClose: () => void;
  onExitComplete?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const [options, setOptions] = useState<ChoiceOption[]>([]);
  const [attempt, setAttempt] = useState(0);
  const item = editing?.item;
  const [due] = useState(() => {
    const deadline = taskDeadline(item?.dueAt, "pending");
    const time = deadline.at !== null && item?.dueAt !== deadline.day ? businessClock(deadline.at) : "";
    return { day: deadline.day, time };
  });
  const [owner, setOwner] = useState("");
  const [day, setDay] = useState(due.day);
  const [time, setTime] = useState(due.time);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [invalid, setInvalid] = useState<"title" | "day">();
  const [issue, setIssue] = useState<Issue>();
  const [creating, setCreating] = useState(false);
  const saving = editing ? editing.busy : creating;
  const error = editing ? editing.error : issue?.message;

  useEffect(() => {
    if (!open || item) return;
    const controller = new AbortController();
    async function load() {
      const { directory, session, access } = await readWorkItemDirectory(controller.signal);
      if (controller.signal.aborted) return;
      if (!access.canCreate) {
        setIssue({ kind: "denied", message: "当前账号没有新建待办权限。" });
        return;
      }
      const people = directory.map(({ username, displayName }) => ({
        value: username, label: displayName || username, detail: "@" + username,
      }));
      if (!people.length) throw new Error("暂无可选经办人。");
      setOptions(people);
      setOwner(session.username);
    }
    void load().catch(error => {
      if (!controller.signal.aborted) setIssue({ kind: "directory", message: error instanceof TypeError || error instanceof SyntaxError
        ? "无法读取经办人名单。" : error.message });
    });
    return () => controller.abort();
  }, [attempt, open, item]);

  useEffect(() => {
    if (error) notice.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || submitting.current || (!editing && !owner) || issue?.kind === "unknown" || issue?.kind === "denied") return;
    const title = titleRef.current!.value.trim();
    const note = noteRef.current!.value.trim();
    if (!title) {
      setInvalid("title");
      titleRef.current?.focus();
      return;
    }
    if (time && !day) {
      setInvalid("day");
      dateRef.current?.focus();
      return;
    }
    const dueAt = time ? day + "T" + time + ":00+08:00" : day;
    if (editing) {
      const { item, onConfirm } = editing;
      onConfirm({
        id: item.id, expectedVersion: item.version, title, detail: note,
        dueAt: due.day === day && due.time === time ? item.dueAt : dueAt, changeNote: "更新待办内容",
      });
      return;
    }
    submitting.current = true;
    setCreating(true);
    setIssue(undefined);
    try {
      const response = await tenantFetch("/api/operations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "work-item", title, assignedTo: owner, detail: note, dueAt, priority: "medium" }),
      });
      if (!response.ok) {
        const { error } = await response.json() as { error: string };
        setIssue({ kind: response.status === 401 || response.status === 403 ? "denied" : "submit", message: error });
        return;
      }
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error;
      setIssue({ kind: "unknown", message: "未能确认是否创建成功，请先核对待办列表，避免重复创建。" });
      return;
    } finally {
      submitting.current = false;
      setCreating(false);
    }
    onClose();
    toast.show("已创建「" + title + "」", "success");
    window.dispatchEvent(new Event("forge:work-items-changed"));
    if (onCreated) onCreated();
    else router.refresh();
  }

  return <FormDialog open={open} onExitComplete={onExitComplete} title={editing ? "编辑事项" : "新建待办"} size="md"
    formId={formId} formClassName="work-create-form" initialFocusRef={titleRef} onClose={onClose}
    onSubmit={submit} busy={saving} submitLabel={editing ? "保存" : "创建"}
    submitDisabled={(!editing && !owner) || issue?.kind === "denied" || issue?.kind === "unknown"}>
    <Field label="事项名称" required error={invalid === "title" ? "请填写事项名称" : undefined}>
      <input ref={titleRef} defaultValue={item?.title} maxLength={180} placeholder="填写需要跟进的事项" readOnly={saving}
        onChange={() => { if (invalid === "title") setInvalid(undefined); }} />
    </Field>
    {!editing && <Field label="经办人">
      <ChoiceSelect searchable options={options} disabled={saving} value={owner}
        onValueChange={value => { setOwner(value); if (issue?.kind === "submit") setIssue(undefined); }}
        placeholder={options.length || issue ? "请选择经办人" : "正在读取经办人…"} searchPlaceholder="搜索姓名或账号" />
    </Field>}
    <div className="work-create-deadline">
      <Field className="ui-date-input" label="截止日期" error={invalid === "day" ? "请先选择截止日期" : undefined}>
        <ToneDatePicker ref={dateRef} value={day} clearable disabled={saving} mobileTitle="截止日期"
          onChange={value => { setDay(value); if (invalid === "day") setInvalid(undefined); }} />
      </Field>
      <Field className="ui-date-input" label="时间">
        <ToneTimePicker value={time} minuteStep={5} clearable disabled={saving} mobileTitle="时间"
          placeholder="不限时间" onChange={value => { setTime(value); if (invalid === "day") setInvalid(undefined); }} />
      </Field>
    </div>
    <Field label="补充说明">
      <textarea ref={noteRef} defaultValue={item?.detail} rows={3} maxLength={2000} placeholder="补充背景或交付要求（选填）"
        readOnly={saving} />
    </Field>
    {error && <div ref={notice} className="work-create-notice"><InlineNotice tone="error">
      {error}
      {issue?.kind === "directory" && <Button size="small" onClick={() => { setIssue(undefined); setAttempt(i => i + 1); }}>重新读取</Button>}
      {issue?.kind === "unknown" && <ButtonLink size="small" href="/inbox?owner=all&status=pending">核对待办</ButtonLink>}
    </InlineNotice></div>}
  </FormDialog>;
}
