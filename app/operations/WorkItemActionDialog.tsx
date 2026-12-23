"use client";

import { displayWorkTitle } from "../../lib/recordTitle";
import { useEffect, useState } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import type { WorkItemChange } from "../../lib/client/workItemChange";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { ModalShell } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import "./work-item-action.css";
import { businessDate, taskDeadline } from "../projects/taskDeadline";

export type InboxTask = Record<string, unknown> & {
  id: string; title: string; projectId: string; version: number; dueAt: string;
  assignedTo: string; createdBy: string; status: string; sourceType: string; itemType: string;
};

type Person = { username: string; displayName: string };
type Action = "transfer" | "delay";

export function workItemDelay(dueAt: string, now: Date) {
  const current = taskDeadline(dueAt, "pending", now);
  if (dueAt && current.at === null) return null;
  const dateOnly = !dueAt || dueAt === current.day;
  const base = current.at ?? Date.parse(`${businessDate(now)}T23:59:59.999+08:00`);
  const target = new Date(base + 3 * 86400000);
  const due = dateOnly ? businessDate(target) : target.toISOString();
  return { current: current.label, target: taskDeadline(due, "snoozed", now).label, dueAt: due, snoozedUntil: target.toISOString() };
}

export function WorkItemActionDialog({ item, action, directory, busy, error, onClose, onConfirm, open = true, onExitComplete }: {
  item: Pick<InboxTask, "id" | "title" | "assignedTo" | "projectId" | "dueAt" | "version">;
  action: Action; directory: Person[] | null; busy: boolean; error?: string;
  onClose: () => void; onConfirm: (change: WorkItemChange) => void;
  open?: boolean; onExitComplete?: () => void;
}) {
  const [selected, setSelected] = useState("");
  const [members, setMembers] = useState<Set<string>>();
  const [memberError, setMemberError] = useState("");
  const [delay] = useState(() => workItemDelay(item.dueAt, new Date()));
  const transfer = action === "transfer";
  const owner = directory?.find(person => person.username.toLowerCase() === item.assignedTo.toLowerCase());
  const ownerLabel = owner?.displayName || item.assignedTo || "待分配";

  useEffect(() => {
    if (!open || !transfer || !item.projectId) return;
    const controller = new AbortController();
    async function loadMembers() {
      const url = "/api/project-hubs/members?" + new URLSearchParams({ projectId: item.projectId });
      const response = await tenantFetch(url, { cache: "no-store", signal: controller.signal });
      const result: { members: { username: string; status: string }[]; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "无法读取项目成员。");
      setMembers(new Set(result.members.filter(member => member.status === "active").map(member => member.username.toLowerCase())));
    }
    void loadMembers().catch(cause => {
      if (!controller.signal.aborted) setMemberError(cause instanceof Error ? cause.message : "项目成员读取失败。");
    });
    return () => controller.abort();
  }, [item.projectId, open, transfer]);

  const options = directory?.filter(person => person.username.toLowerCase() !== item.assignedTo.toLowerCase() &&
    (!item.projectId || members?.has(person.username.toLowerCase()))).map(person => ({
      value: person.username, label: person.displayName || person.username, detail: person.username,
    }));
  const next = options?.find(option => option.value === selected);

  function confirm() {
    const base = { id: item.id, expectedVersion: item.version };
    if (transfer && next) onConfirm({ ...base, assignedTo: next.value, changeNote: `转交给 ${next.value}` });
    if (!transfer && delay) onConfirm({ ...base, status: "snoozed", dueAt: delay.dueAt,
      snoozedUntil: delay.snoozedUntil, changeNote: `截止时间顺延至${delay.target}` });
  }

  return <ModalShell open={open} size="sm" className="ops-task-action-dialog" busy={busy}
    title={transfer ? "转交事项" : "延后 3 天"} onClose={onClose} onExitComplete={onExitComplete}
    secondary={<Button disabled={busy} onClick={onClose}>取消</Button>}
    primary={<Button variant="primary" loading={busy} disabled={transfer ? !next : !delay} onClick={confirm}>
      {transfer ? "确认转交" : "确认延后"}
    </Button>}>
    <p>{displayWorkTitle(item.title)}</p>
    {transfer ? <>
      <p>当前负责人　<strong>{ownerLabel}</strong></p>
      {memberError ? <InlineNotice tone="error">{memberError}</InlineNotice> :
        !options ? !error && <p role="status">正在读取经办人名单…</p> :
        item.projectId && !members ? <p role="status">正在读取项目成员…</p> :
        options.length ? <Field label="新负责人">
          <ChoiceSelect searchable disabled={busy} options={options} value={selected} onValueChange={setSelected}
            placeholder="选择接手人" searchPlaceholder="搜索姓名或账号" />
        </Field> : <p>暂无其他可接手的成员。</p>}
      {next && <p>确认后由 <strong>{next.label}（{next.value}）</strong> 接手，对方会收到站内通知。{item.projectId && "项目任务的负责人也会更新。"}截止时间和进度保持不变。</p>}
    </> : delay ? <>
      <dl>
        <div><dt>原截止时间</dt><dd>{delay.current}</dd></div>
        <div><dt>延后至</dt><dd>{delay.target}</dd></div>
      </dl>
      <p>{!item.dueAt && "这项任务原本没有截止日期，将从今天起算 3 天。"}确认后可在“已延后”中查看。{item.projectId && "项目排期也会更新。"}</p>
    </> : <InlineNotice tone="warning">原截止日期无法识别，请先核对来源记录。</InlineNotice>}
    {error && <InlineNotice tone="error">{error}</InlineNotice>}
  </ModalShell>;
}
