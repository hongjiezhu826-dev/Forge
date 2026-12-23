"use client";

import { DateInput } from "../components/ui/DateInput";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Checkbox } from "../components/ui/SelectionControls";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { Disclosure } from "../components/ui/Disclosure";
import { Field } from "../components/ui/Field";
import { ReadableText } from "../components/ui/ReadableText";
import { SectionHeader } from "../components/ui/SectionHeader";
import { InlineNotice } from "../components/ui/InlineNotice";
import { useTransientToast } from "../components/ui/useTransientToast";
import type { ProjectHub, ProjectMilestone } from "./projectHubTypes";
import { projectMemberLabel } from "./ProjectAccountSelect";
import { MeetingActionsImport } from './MeetingActionsImport';

function MeetingMinutes({ minutes }: { minutes: string }) {
  const [expanded, setExpanded] = useState(false);
  if (minutes.length <= 140) return <ReadableText text={minutes} />;
  return <>
    {!expanded && <p className="project-review-meeting__minutes">{minutes.slice(0, 140)}…</p>}
    <Disclosure label={expanded ? "收起纪要" : "查看完整纪要"} expanded={expanded} onExpandedChange={setExpanded}>
      {expanded && <ReadableText text={minutes} />}
    </Disclosure>
  </>;
}

type ReviewMeetingTodo = {
  id: string;
  text: string;
  owner: string;
  dueDate: string;
  done: boolean;
};
type ReviewMeetingFile = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
};
type ReviewMeeting = {
  id: string;
  meetingNo: number;
  title: string;
  startsAt: string;
  durationMinutes: number;
  milestoneId: string;
  attendees: string[];
  todos: ReviewMeetingTodo[];
  minutes: string;
  revision: number;
  feishuEventId: string;
  feishuSyncedAt: string;
  feishuError: string;
  updatedAt: string;
  files: ReviewMeetingFile[];
};

type Member = { username: string; status: "invited" | "active" | "declined" };

type Draft = {
  id: string;
  meetingNo: number;
  title: string;
  startsAt: string;
  durationMinutes: number;
  milestoneId: string;
  attendees: string[];
  todos: ReviewMeetingTodo[];
  minutes: string;
  revision: number;
};

const WRITER_ROLES = ["sponsor", "pm", "pmo"];
const STARTS_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):00$/u;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Next whole hour in local time, formatted the way <input type="datetime-local"> wants it. */
function nextHourLocal(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:00`;
}

function formatStartsAt(value: string): string {
  const [date, time] = value.split("T");
  if (!date) return value;
  const weekday = ["日", "一", "二", "三", "四", "五", "六"][new Date(`${value}:00`).getDay()] ?? "";
  return `${date}${time ? ` ${time}` : ""}${weekday ? ` 周${weekday}` : ""}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function milestoneTitle(milestones: ProjectMilestone[], id: string): string {
  return milestones.find((item) => item.id === id)?.title ?? "";
}

function memberLabel(accountOptions: { username: string; displayName: string }[], username: string): string {
  return projectMemberLabel(accountOptions, username);
}

function MeetingActionProgress({ todos, accountOptions }: {
  todos: ReviewMeetingTodo[];
  accountOptions: { username: string; displayName: string }[];
}) {
  const [selected, setSelected] = useState<"done" | "pending" | null>(null);
  const detailId = useId();
  const groups = [
    { key: "done", label: "已完成", items: todos.filter(todo => todo.done) },
    { key: "pending", label: "待跟进", items: todos.filter(todo => !todo.done) },
  ] as const;
  const done = groups[0].items.length;
  const current = groups.find(group => group.key === selected);
  return <section className="project-meeting-progress" aria-label="复盘待办">
    <header><h4>复盘待办</h4><span>共 {todos.length} 项</span></header>
    <div className="project-meeting-progress__bar" role="meter" aria-label="复盘待办"
      aria-valuemin={0} aria-valuemax={todos.length} aria-valuenow={done} aria-valuetext={`${todos.length} 项中已完成 ${done} 项`}>
      {groups.map(group => group.items.length > 0 && <i key={group.key} data-group={group.key} style={{ flexGrow: group.items.length }} />)}
    </div>
    <div className="project-meeting-progress__legend">
      {groups.map(group => <Button key={group.key} variant="quiet" size="small"
        disabled={group.items.length === 0} aria-controls={detailId} aria-expanded={selected === group.key}
        aria-label={`${group.label} ${group.items.length} 项`} onClick={() => setSelected(selected === group.key ? null : group.key)}>
        <i aria-hidden="true" data-group={group.key} />{group.label} <b>{group.items.length}</b>
        <ChevronDown aria-hidden="true" size={14} />
      </Button>)}
    </div>
    <div id={detailId} hidden={!current}>
      {current && <ul className="project-meeting-progress__actions" aria-label={current.label + "行动"}>
        {current.items.map(todo => <li key={todo.id}>
          <ReadableText text={todo.text} />
          {(todo.owner || todo.dueDate) && <small>
            {todo.owner && <span>负责人 {memberLabel(accountOptions, todo.owner)}</span>}
            {todo.dueDate && <time dateTime={todo.dueDate}>截止 {todo.dueDate}</time>}
          </small>}
        </li>)}
      </ul>}
    </div>
  </section>;
}

export function ProjectReviewMeetings({
  project,
  members,
  accountOptions = [],
  disabled,
  readOnly,
  onApplied,
  meetingActionsDisabled,
}: {
  project: ProjectHub;
  members: Member[];
  accountOptions?: { username: string; displayName: string }[];
  disabled: boolean;
  readOnly: boolean;
  onApplied?: () => Promise<void> | void;
  meetingActionsDisabled?: boolean;
}) {
  const [meetings, setMeetings] = useState<ReviewMeeting[]>([]);
  const [loading, setLoading] = useState(project.hasDirectAccess === false ? false : true);
  const [loadError, setLoadError] = useState("");
  const [editor, setEditor] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [removal, setRemoval] = useState<{ projectId: string; meeting: ReviewMeeting } | { projectId: string; meetingId: string; file: ReviewMeetingFile } | null>(null);
  const [removalError, setRemovalError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const fileRemovalTrigger = useRef<HTMLButtonElement>(null);
  const cancelFileRemoval = useRef<HTMLButtonElement>(null);
  const editorFormId = useId();
  const mutation = useRef(false);
  useTransientToast(notice, "info", { key: `review-meetings-${project.id}-notice` });

  const canEdit = !readOnly && !disabled && project.lifecycle !== "archived" && WRITER_ROLES.includes(project.accessRole);
  const activeMembers = members.filter((item) => item.status === "active");
  const fileRemoval = canEdit && removal?.projectId === project.id && "file" in removal && editor?.id === removal.meetingId ? removal : null;

  useLayoutEffect(() => {
    if (fileRemoval) cancelFileRemoval.current?.focus();
    else if (fileRemovalTrigger.current) {
      const target = fileRemovalTrigger.current.isConnected ? fileRemovalTrigger.current : fileInput.current;
      target?.focus();
      fileRemovalTrigger.current = null;
    }
  }, [fileRemoval]);

  async function load() {
    try {
      const { response, data } = await fetchForgeJson<{ meetings: ReviewMeeting[] }>(
        `/api/project-hubs/review-meetings?projectId=${encodeURIComponent(project.id)}`,
      );
      if (!response.ok) throw new Error("复盘周会暂时没有读取成功，请稍后重试。");
      setMeetings(data.meetings ?? []);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "复盘周会读取失败。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (project.hasDirectAccess === false) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.hasDirectAccess]);

  function openNew() {
    const nextNo = meetings.reduce((max, item) => Math.max(max, item.meetingNo), 0) + 1;
    setFormError("");
    setFileError("");
    setPending([]);
    setEditor({
      id: "",
      meetingNo: nextNo,
      title: "",
      startsAt: nextHourLocal(),
      durationMinutes: 60,
      milestoneId: "",
      attendees: [],
      todos: [],
      minutes: "",
      revision: 0,
    });
  }

  function openEdit(meeting: ReviewMeeting) {
    setFormError("");
    setFileError("");
    setPending([]);
    setEditor({
      id: meeting.id,
      meetingNo: meeting.meetingNo,
      title: meeting.title,
      startsAt: meeting.startsAt,
      durationMinutes: meeting.durationMinutes,
      milestoneId: meeting.milestoneId,
      attendees: [...meeting.attendees],
      todos: meeting.todos.map((item) => ({ ...item })),
      minutes: meeting.minutes,
      revision: meeting.revision,
    });
  }

  function patchDraft(patch: Partial<Draft>) {
    setEditor((current) => (current ? { ...current, ...patch } : current));
  }

  function toggleAttendee(username: string, checked: boolean) {
    setEditor((current) =>
      current
        ? {
            ...current,
            attendees: checked
              ? [...current.attendees, username]
              : current.attendees.filter((item) => item !== username),
          }
        : current,
    );
  }

  function updateTodo(index: number, patch: Partial<ReviewMeetingTodo>) {
    setEditor((current) =>
      current
        ? {
            ...current,
            todos: current.todos.map((item, position) =>
              position === index ? { ...item, ...patch } : item,
            ),
          }
        : current,
    );
  }

  function addTodo() {
    setEditor((current) =>
      current
        ? {
            ...current,
            todos: [
              ...current.todos,
              { id: crypto.randomUUID(), text: "", owner: "", dueDate: "", done: false },
            ],
          }
        : current,
    );
  }

  function removeTodo(index: number) {
    setEditor((current) =>
      current ? { ...current, todos: current.todos.filter((_, position) => position !== index) } : current,
    );
  }

  const startsAtValid = editor ? STARTS_AT_PATTERN.test(editor.startsAt) : false;
  // Uploading is a separate round trip; saving mid-flight would race both refreshes.
  const canSubmit =
    editor !== null && editor.title.trim().length > 0 && startsAtValid && !busy && !uploading;

  async function save() {
    if (!editor || !canSubmit || mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setFormError("");
    try {
      const { response, data } = await fetchForgeJson<{ meeting: ReviewMeeting }>(
        "/api/project-hubs/review-meetings",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: project.id, ...editor }),
        },
      );
      if (!response.ok) {
        const message = (data as { error?: string }).error ?? "保存未完成，请重试。";
        throw new Error(message);
      }
      setEditor(null);
      setNotice(editor.id ? "复盘已更新。" : "复盘已创建。");
      await load();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "保存失败。");
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  async function remove(meeting: ReviewMeeting) {
    if (busy || uploading || mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setRemovalError("");
    try {
      const { response, data } = await fetchForgeJson<{ id: string }>(
        "/api/project-hubs/review-meetings",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: project.id,
            id: meeting.id,
            revision: meeting.revision,
            action: "delete",
          }),
        },
      );
      if (!response.ok) {
        const message = (data as { error?: string }).error ?? "删除未完成，请重试。";
        throw new Error(message);
      }
      setNotice("复盘已删除。");
      await load();
      setRemoval(null);
    } catch (error) {
      setRemovalError(error instanceof Error ? error.message : "删除失败。");
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  const editorFiles = editor?.id ? meetings.find((item) => item.id === editor.id)?.files ?? [] : [];

  function fileDownloadUrl(fileId: string): string {
    return `/api/project-hubs/review-meetings/files?projectId=${encodeURIComponent(project.id)}&id=${encodeURIComponent(fileId)}`;
  }

  async function uploadFiles() {
    if (!editor?.id || pending.length === 0 || busy || uploading || mutation.current) return;
    mutation.current = true;
    setUploading(true);
    setFileError("");
    try {
      for (const item of pending) {
        const form = new FormData();
        form.set("projectId", project.id);
        form.set("meetingId", editor.id);
        form.set("file", item);
        const response = await fetch("/api/project-hubs/review-meetings/files", { method: "POST", body: form });
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(data.error ?? "附件上传未完成，请重试。");
        setPending(current => current.filter(file => file !== item));
      }
      setPending([]);
      if (fileInput.current) fileInput.current.value = "";
      setNotice("附件已上传。");
      await load();
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "附件上传失败。");
    } finally {
      mutation.current = false;
      setUploading(false);
    }
  }

  async function removeFile(file: ReviewMeetingFile) {
    if (busy || uploading || mutation.current) return;
    mutation.current = true;
    setUploading(true);
    setRemovalError("");
    try {
      const response = await fetch(fileDownloadUrl(file.id), { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "附件删除未完成，请重试。");
      setNotice("附件已删除。");
      await load();
      setRemoval(null);
    } catch (error) {
      setRemovalError(error instanceof Error ? error.message : "附件删除失败。");
    } finally {
      mutation.current = false;
      setUploading(false);
    }
  }

  function closeEditor() {
    if (!busy && !uploading && !mutation.current) setEditor(null);
  }

  return (
    <section className="project-review-meetings" aria-label="项目复盘周会">
      <SectionHeader
        headingLevel={3}
        title="复盘周会"
        actions={
          canEdit ? (
            <Button
              actionId="project-review-meeting-new"
              disabled={busy}
              icon={<span aria-hidden="true">＋</span>}
              onClick={openNew}
              variant="primary"
            >
              新建复盘
            </Button>
          ) : undefined
        }
      />

      {loadError && <InlineNotice tone="error">{loadError}</InlineNotice>}
      {loading && <p className="project-review-meetings__hint">正在读取复盘记录…</p>}
      {!loading && !loadError && meetings.length === 0 && (
        <p className="project-review-meetings__hint">
          还没有复盘记录。
        </p>
      )}

      <ol className="project-review-meetings__list">
        {meetings.map((meeting) => {
          const milestone = milestoneTitle(project.milestones, meeting.milestoneId);
          return (
            <li className="project-review-meeting" key={meeting.id}>
              <div className="project-review-meeting__head">
                <div>
                  <strong>第 {meeting.meetingNo} 次复盘</strong>
                  <span className="project-review-meeting__title">{meeting.title}</span>
                </div>
                {WRITER_ROLES.includes(project.accessRole) && (
                  <div className="project-review-meeting__actions">
                    <MeetingActionsImport project={project} meeting={meeting} readOnly={!canEdit} disabled={busy || !!meetingActionsDisabled} onApplied={onApplied} members={members.filter(member => member.status === 'active').map(member => ({ username: member.username, displayName: accountOptions.find(option => option.username === member.username)?.displayName ?? member.username }))} />
                    {canEdit && <>
                    <Button variant="secondary" disabled={busy} onClick={() => openEdit(meeting)}>
                      编辑
                    </Button>
                    <Button variant="danger" disabled={busy || uploading} onClick={() => { setRemovalError(""); setRemoval({ projectId: project.id, meeting }); }}>
                      删除
                    </Button>
                    </>}
                  </div>
                )}
              </div>
              <dl className="project-review-meeting__meta">
                <div>
                  <dt>开会时间</dt>
                  <dd>{formatStartsAt(meeting.startsAt)}</dd>
                </div>
                <div>
                  <dt>时长</dt>
                  <dd>{meeting.durationMinutes} 分钟</dd>
                </div>
                {milestone && (
                  <div>
                    <dt>所属里程碑</dt>
                    <dd>{milestone}</dd>
                  </div>
                )}
                <div>
                  <dt>参会人</dt>
                  <dd>
                    {meeting.attendees.length
                      ? meeting.attendees.map((name) => memberLabel(accountOptions, name)).join("、")
                      : "无"}
                  </dd>
                </div>
              </dl>
              {meeting.todos.length > 0 && <MeetingActionProgress todos={meeting.todos} accountOptions={accountOptions} />}
              {meeting.minutes && <MeetingMinutes minutes={meeting.minutes} />}
              {meeting.files.length > 0 && (
                <ul className="project-review-meeting__files">
                  {meeting.files.map((file) => (
                    <li key={file.id}>
                      <a href={fileDownloadUrl(file.id)} download>
                        {file.fileName}
                      </a>
                      <span> · {formatSize(file.size)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {meeting.feishuError && (
                <InlineNotice tone="warning" title="飞书同步">
                  {meeting.feishuError}
                </InlineNotice>
              )}
              {!meeting.feishuError && meeting.feishuSyncedAt && (
                <p className="project-review-meeting__feishu">已同步到飞书日程。</p>
              )}
              {!meeting.feishuError && !meeting.feishuSyncedAt && (
                <p className="project-review-meeting__feishu--pending">待同步到飞书日程</p>
              )}
            </li>
          );
        })}
      </ol>

      <DialogPresence>{editor && <ModalShell
        title={fileRemoval ? "删除复盘附件？" : editor.id ? "编辑复盘周会" : "新建复盘周会"}
        description={!fileRemoval && editor.id ? `第 ${editor.meetingNo} 次复盘` : undefined}
        className="project-review-meeting-dialog"
        size={fileRemoval ? "sm" : "lg"}
        busy={busy || uploading}
        onClose={fileRemoval ? () => setRemoval(null) : closeEditor}
        open
        secondary={
          <Button ref={fileRemoval ? cancelFileRemoval : undefined} disabled={busy || uploading} onClick={fileRemoval ? () => setRemoval(null) : closeEditor}>
            取消
          </Button>
        }
        primary={fileRemoval
          ? <Button variant="danger" loading={uploading} onClick={() => void removeFile(fileRemoval.file)}>删除附件</Button>
          : <Button variant="primary" disabled={!canSubmit} loading={busy} type="submit" form={editorFormId}>{editor.id ? "保存修改" : "创建复盘"}</Button>
        }
      >
            {fileRemoval && <>
              <p>将从本次复盘移除《{fileRemoval.file.fileName}》。</p>
              {removalError && <InlineNotice tone="error">{removalError}</InlineNotice>}
            </>}
            <form id={editorFormId} hidden={Boolean(fileRemoval)} onSubmit={event => { event.preventDefault(); void save(); }}>
            {formError && <InlineNotice tone="error">{formError}</InlineNotice>}

            <div className="project-review-meeting-form">
              <div className="project-review-meeting-form__row">
                <Field label="第几次会议" required>
                  <input
                    min={1}
                    type="number"
                    value={editor.meetingNo}
                    disabled={busy}
                    onChange={(event) =>
                      patchDraft({ meetingNo: Number(event.target.value) || 1 })
                    }
                  />
                </Field>
                <Field label="开会时间（整点）" required>
                  <DateInput
                    step={3600}
                    type="datetime-local"
                    value={editor.startsAt}
                    disabled={busy}
                    aria-invalid={!startsAtValid}
                    onValueChange={dateValue => patchDraft({ startsAt: dateValue })}
                  />
                </Field>
                <Field label="时长（分钟）">
                  <input
                    min={1}
                    max={720}
                    type="number"
                    value={editor.durationMinutes}
                    disabled={busy}
                    onChange={(event) =>
                      patchDraft({ durationMinutes: Number(event.target.value) || 60 })
                    }
                  />
                </Field>
              </div>

              <Field label="复盘主题" required>
                <input
                  maxLength={200}
                  value={editor.title}
                  disabled={busy}
                  placeholder="例如：第 12 周交付进度复盘"
                  onChange={(event) => patchDraft({ title: event.target.value })}
                />
              </Field>

              <Field label="所属里程碑">
                <ChoiceSelect
                  aria-label="所属里程碑"
                  placeholder="不关联里程碑"
                  value={editor.milestoneId}
                  disabled={busy}
                  onValueChange={(next) => patchDraft({ milestoneId: next })}
                  options={[
                    { value: "", label: "不关联里程碑" },
                    ...project.milestones.map((milestone) => ({ value: milestone.id, label: milestone.title })),
                  ]}
                />
              </Field>

              <fieldset className="project-review-meeting-attendees" disabled={busy}>
                <legend>参会人</legend>
                {activeMembers.length ? (
                  <div className="project-review-meeting-attendees__options">
                    {activeMembers.map((member) => (
                      <Checkbox
                        key={member.username}
                        label={memberLabel(accountOptions, member.username)}
                        checked={editor.attendees.includes(member.username)}
                        onCheckedChange={checked => toggleAttendee(member.username, checked)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="project-review-meeting-attendees__empty">项目中还没有已加入的成员可选。</p>
                )}
              </fieldset>

              <fieldset className="project-review-meeting-todos" disabled={busy}>
                <legend>待办事项</legend>
                {editor.todos.length === 0 && (
                  <p className="project-review-meeting-todos__empty">暂无待办</p>
                )}
                <ul className="project-review-meeting-todos__list">
                  {editor.todos.map((todo, index) => (
                    <li key={todo.id} className="project-review-meeting-todo">
                      <label className="project-review-meeting-todo__done">
                        <input
                          type="checkbox"
                          checked={todo.done}
                          disabled={busy}
                          onChange={(event) => updateTodo(index, { done: event.target.checked })}
                        />
                        已完成
                      </label>
                      <input
                        className="project-review-meeting-todo__text"
                        maxLength={500}
                        placeholder="待办内容"
                        value={todo.text}
                        disabled={busy}
                        onChange={(event) => updateTodo(index, { text: event.target.value })}
                      />
                      <ChoiceSelect
                        compact
                        className="project-review-meeting-todo__owner"
                        placeholder="负责人未指定"
                        value={todo.owner}
                        disabled={busy}
                        aria-label={`待办负责人 ${index + 1}`}
                        onValueChange={(next) => updateTodo(index, { owner: next })}
                        options={[
                          { value: "", label: "负责人未指定" },
                          ...activeMembers.map((member) => ({ value: member.username, label: memberLabel(accountOptions, member.username) })),
                        ]}
                      />
                      <DateInput
                        className="project-review-meeting-todo__due"
                        type="date"
                        value={todo.dueDate}
                        disabled={busy}
                        aria-label={`待办截止日期 ${index + 1}`}
                        onValueChange={dateValue => updateTodo(index, { dueDate: dateValue })}
                      />
                      <Button
                        variant="danger"
                        disabled={busy}
                        onClick={() => removeTodo(index)}
                        aria-label={`删除待办 ${index + 1}`}
                      >
                        删除
                      </Button>
                    </li>
                  ))}
                </ul>
                <Button variant="secondary" disabled={busy} onClick={addTodo}>
                  添加待办
                </Button>
              </fieldset>

              <Field label="会议纪要">
                <textarea
                  rows={6}
                  maxLength={8000}
                  value={editor.minutes}
                  disabled={busy}
                  placeholder="记录本次复盘的结论、风险与后续动作…"
                  onChange={(event) => patchDraft({ minutes: event.target.value })}
                />
              </Field>

              {!editor.id && (
                <p className="project-review-meeting-files__hint">
                  保存复盘后可添加附件。
                </p>
              )}

              {editor.id && (
                <fieldset className="project-review-meeting-files" disabled={busy || uploading}>
                  <legend>纪要附件</legend>
                  {fileError && <InlineNotice tone="error">{fileError}</InlineNotice>}
                  {editorFiles.length === 0 ? (
                    <p className="project-review-meeting-files__empty">
                      还没有附件。单个文件不超过 20MB，支持文档、表格、图片等常见格式。
                    </p>
                  ) : (
                    <ul className="project-review-meeting-files__list">
                      {editorFiles.map((file) => (
                        <li key={file.id}>
                          <a href={fileDownloadUrl(file.id)} download>
                            {file.fileName}
                          </a>
                          <span className="project-review-meeting-files__size">{formatSize(file.size)}</span>
                          {canEdit && (
                            <Button variant="danger" disabled={busy || uploading} onClick={event => {
                              fileRemovalTrigger.current = event.currentTarget;
                              setRemovalError("");
                              setRemoval({ projectId: project.id, meetingId: editor.id, file });
                            }}>
                              删除
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canEdit && (
                    <div className="project-review-meeting-files__upload">
                      <input
                        ref={fileInput}
                        multiple
                        type="file"
                        disabled={busy || uploading}
                        aria-label="选择纪要附件"
                        onChange={(event) => setPending(Array.from(event.target.files ?? []))}
                      />
                      <Button
                        variant="secondary"
                        disabled={busy || uploading || pending.length === 0}
                        loading={uploading}
                        onClick={() => void uploadFiles()}
                      >
                        上传附件
                      </Button>
                    </div>
                  )}
                </fieldset>
              )}
            </div>

            </form>
      </ModalShell>}</DialogPresence>
      <DialogPresence>{canEdit && removal?.projectId === project.id && "meeting" in removal && <ConfirmDialog open busy={busy || uploading} error={removalError}
        title="删除这次复盘？"
        description={`将删除第 ${removal.meeting.meetingNo} 次复盘《${removal.meeting.title}》。`}
        confirmLabel="删除复盘" onCancel={() => setRemoval(null)}
        onConfirm={() => void remove(removal.meeting)} />}</DialogPresence>
    </section>
  );
}
