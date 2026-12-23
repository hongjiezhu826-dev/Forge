"use client";

import { displayWorkTitle } from "../../lib/recordTitle";
import { DateInput } from "../components/ui/DateInput";
import { assignableProjectRoles as assignableRoles, projectRoleLabels } from "./projectHubTypes";
import { useHydrated } from "../../lib/client/useHydrated";
import { useToneIsMobile } from "../../vendor/tone/runtime";
import { ArrowLeft, CalendarClock, ChevronDown, ChevronRight, Ellipsis, GripVertical, Plus, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { ToneProgress } from "../../vendor/tone/ui/progress";
import { DialogPresence, Drawer, ModalShell, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { ReadableText } from "../components/ui/ReadableText";
import { Disclosure } from "../components/ui/Disclosure";
import { businessDate, currentTaskDeadlineTone, deadlineTime, isCurrentTaskOverdue, taskDeadline } from "./taskDeadline";
import { summarizeProjectProgress } from "../../lib/projects/projectProgress";
import { Field } from "../components/ui/Field";
import { Checkbox } from "../components/ui/SelectionControls";
import { InlineNotice } from "../components/ui/InlineNotice";
import { Menu, MenuItem } from "../components/ui/Menu";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { Tab, Tabs } from "../components/ui/Tabs";
import { useTransientToast } from "../components/ui/useTransientToast";
import type {
  ProjectAction,
  ProjectAccountOption,
  ProjectHub,
  ProjectMilestone,
  ProjectRole,
} from "./projectHubTypes";
import { ProjectAccountSelect, projectAccountLabel, projectMemberLabel } from "./ProjectAccountSelect";
import {ProjectPlanImport} from './ProjectPlanImport';
import {ProjectCollaboration} from './ProjectCollaboration';
import {ProjectReviewMeetings} from './ProjectReviewMeetings';
import { moveMilestoneByIndex, reorderMilestonesByDrop } from "./milestoneOrdering.mjs";

const taskViews = [["list", "列表"], ["board", "看板"], ["gantt", "甘特图"]] as const;
type TaskView = typeof taskViews[number][0];
type ProjectTool = "roles" | "review";
type ProjectRemoval = { kind: "task" | "milestone"; id: string; label: string; projectId: string };
type ProjectMember = {
  projectId: string;
  username: string;
  projectRole: ProjectRole;
  status: "invited" | "active" | "declined";
};



const statusLabels: Record<ProjectAction["status"], string> = {
  todo: "待开始",
  doing: "进行中",
  done: "已完成",
  blocked: "受阻",
};
const taskTones = { todo: "neutral", doing: "info", done: "success", blocked: "danger" } as const;

const milestoneStatusLabels: Record<ProjectMilestone["status"], string> = {
  planned: "待开始",
  doing: "进行中",
  done: "已完成",
  blocked: "受阻",
};

const columns: ProjectAction["status"][] = ["todo", "doing", "blocked", "done"];

function boardMilestoneGroups(project: ProjectHub) {
  const milestoneIds = new Set(project.milestones.map(item => item.id));
  const groups = project.milestones.map((milestone, index) => ({
    id: `milestone:${milestone.id}`,
    code: `O${String(index + 1).padStart(2, "0")}`,
    title: milestone.title || "未命名里程碑",
    tasks: project.actions.filter(task => task.milestoneId === milestone.id),
  }));
  const unassigned = project.actions.filter(task => !milestoneIds.has(task.milestoneId));
  if (unassigned.length) groups.push({ id: "unassigned", code: "", title: "待归组任务", tasks: unassigned });
  return groups;
}

function initialBoardExpansion(project: ProjectHub) {
  const groups = boardMilestoneGroups(project);
  const first = groups.find(group => group.id !== "unassigned" && group.tasks.some(task => task.status !== "done"))
    ?? groups.find(group => group.id !== "unassigned" && group.tasks.length)
    ?? groups.find(group => group.id === "unassigned");
  return new Set(first ? [first.id] : []);
}

function isoOffset(days: number) {
  const date = new Date(`${businessDate()}T12:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return businessDate(date);
}

function daysBetween(start: string, end: string) {
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  return Math.max(0, (endMs - startMs) / 86_400_000);
}

function dateAtOffset(start: string, days: number) {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function compactDateLabel(value: string) {
  const [, month, day] = value.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function countdownLabel(value: string, today: string) {
  const days = (Date.parse(value) - Date.parse(today)) / 86_400_000;
  if (days < 0) return `已逾期 ${Math.abs(days)} 天`;
  if (days === 0) return "今天到期";
  return `${days} 天后到期`;
}

function updateTask(
  project: ProjectHub,
  id: string,
  patch: Partial<ProjectAction>,
) {
  return {
    ...project,
    actions: project.actions.map((item) =>
      item.id === id ? { ...item, ...patch } : item,
    ),
  };
}

export function ProjectDeliveryBoard({
  accountOptions = [],
  project,
  initialActionId,
  initialNow,
  requestedTask,
  onTaskShown,
  currentUsername,
  disabled,
  disabledReason = "",
  readOnly = false,
  onChange,
  onImport,
  onRemove,
  onMeetingActionsApplied,
  meetingActionsDisabled = false,
}: {
  accountOptions?: ProjectAccountOption[];
  project: ProjectHub;
  initialActionId?: string;
  initialNow?: Date;
  requestedTask?: ProjectAction | null;
  onTaskShown?: () => void;
  currentUsername: string;
  disabled: boolean;
  disabledReason?: string;
  readOnly?: boolean;
  onChange: (project: ProjectHub) => void;
  onImport?: (project: ProjectHub) => Promise<void>;
  onRemove?: (project: ProjectHub) => Promise<void>;
  onMeetingActionsApplied?: () => Promise<void>;
  meetingActionsDisabled?: boolean;
}) {
  const now = useHydrated() ? undefined : initialNow;
  const mobile = useToneIsMobile();
  const openImport = useRef<() => void>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const detailTask = project.actions.find(task => task.id === detailTaskId);
  const [taskView, setTaskView] = useState<TaskView>("list");
  const [tool, setTool] = useState<ProjectTool | null>(null);
  const view = tool ?? taskView;
  const [mineOnly, setMineOnly] = useState(false);
  const { openTasks, nearest, mine, visibleTasks, listTasks } = useMemo(() => {
    const pending = project.actions.filter(task => task.status !== "done");
    const mine = pending.filter(task => task.owner.trim().toLowerCase() === currentUsername.toLowerCase());
    const openTasks = mineOnly ? mine : pending;
    let nearest: ProjectAction | undefined;
    let soonest = Infinity;
    for (const task of openTasks) {
      const deadline = deadlineTime(task.dueDate);
      if (deadline !== null && deadline < soonest) {
        nearest = task;
        soonest = deadline;
      }
    }
    // The list puts actionable work first without changing task order in the project or its other views.
    const listTasks = mineOnly ? mine : [...pending, ...project.actions.filter(task => task.status === "done")];
    return { openTasks, nearest, mine, listTasks, visibleTasks: mineOnly ? mine : project.actions };
  }, [currentUsername, project.actions, mineOnly]);
  const [discussion,setDiscussion]=useState<{type:'task'|'milestone';id:string;title:string}|null>(null);
  const [boardGroup, setBoardGroup] = useState<"status" | "owner">("status");
  const [boardExpansion, setBoardExpansion] = useState(() => ({ projectId: project.id, ids: initialBoardExpansion(project) }));
  if (boardExpansion.projectId !== project.id) {
    setBoardExpansion({ projectId: project.id, ids: initialBoardExpansion(project) });
  }
  const [ganttView, setGanttView] = useState<"milestone" | "owner">("milestone");
  const [ganttMilestoneId, setGanttMilestoneId] = useState("all");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviteRole, setInviteRole] = useState<ProjectRole>("contributor");
  const [notice, setNotice] = useState("");
  useTransientToast(notice, notice === "项目卡已发送，待对方接受。" ? "success" : "info", { key: `project-delivery-${project.id}-notice` });
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState("");
  const [removeMemberError, setRemoveMemberError] = useState("");
  const [removingMember, setRemovingMember] = useState<ProjectMember>();
  const [removal, setRemoval] = useState<ProjectRemoval>();
  const [removalBusy, setRemovalBusy] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [roleDrafts, setRoleDrafts] = useState<Record<string, ProjectRole>>({});
  const [collapsedTasks, setCollapsedTasks] = useState<Set<string>>(new Set());
  const [inviting, setInviting] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState("");
  const [focusMilestoneId, setFocusMilestoneId] = useState("");
  const [draggedMilestoneId, setDraggedMilestoneId] = useState("");
  const [milestoneDropTarget, setMilestoneDropTarget] = useState<{
    id: string;
    edge: "before" | "after";
  } | null>(null);
  const [expandedMilestoneIds, setExpandedMilestoneIds] = useState<Set<string>>(
    () => {
      const target = project.actions.find(task => task.id === initialActionId) ?? nearest;
      const id = target ? target.milestoneId : project.milestones.find(milestone =>
        openTasks.some(task => task.milestoneId === milestone.id),
      )?.id;
      return new Set(id ? [id] : []);
    },
  );
  const [editingMilestoneIds, setEditingMilestoneIds] = useState<Set<string>>(new Set());
  const [editingTaskIds, setEditingTaskIds] = useState<Set<string>>(new Set());
  const draggedTaskId = useRef('');
  const draggedTaskGroupId = useRef('');
  const draggedTaskProjectId = useRef('');
  const [taskTarget, setTaskTarget] = useState<{ id?: string }>({ id: initialActionId });
  const linkedTask = useRef<HTMLElement>(null);
  const taskInputRefs = useRef(new Map<string, HTMLInputElement>());
  const milestoneInputRefs = useRef(new Map<string, HTMLInputElement>());
  const draggedMilestoneIdRef = useRef("");
  const milestoneDragPointerRef = useRef<number | null>(null);

  useEffect(() => {
    if (project.hasDirectAccess === false) return;
    let active = true;
    void fetchForgeJson<{ members?: ProjectMember[] }>(
      `/api/project-hubs/members?projectId=${encodeURIComponent(project.id)}`,
      { cache: "no-store" },
    ).then(({ response, data }) => {
      if (!active) return;
      if (response.ok) setMembers(data.members ?? []);
      setLoadingMembers(false);
    }).catch(() => {
      if (!active) return;
      setLoadingMembers(false);
      setNotice("项目成员暂时没有读取成功，可以稍后重试分发。");
    });
    return () => {
      active = false;
    };
  }, [project.hasDirectAccess, project.id]);

  useEffect(() => {
    const task = linkedTask.current ?? (taskTarget.id ? taskInputRefs.current.get(taskTarget.id) : undefined);
    if (!task) return;
    const frame = window.requestAnimationFrame(() => {
      task.focus({ preventScroll: true });
      task.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [taskTarget]);

  useEffect(() => {
    if (!focusTaskId) return;
    const frame = window.requestAnimationFrame(() => {
      const input = taskInputRefs.current.get(focusTaskId);
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus();
      setFocusTaskId("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusTaskId, project.actions.length]);

  useEffect(() => {
    if (!focusMilestoneId) return;
    const frame = window.requestAnimationFrame(() => {
      const input = milestoneInputRefs.current.get(focusMilestoneId);
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus();
      input?.select();
      setFocusMilestoneId("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusMilestoneId, project.milestones.length]);

  const activeGanttMilestoneId =
    ganttMilestoneId === "all" ||
    project.milestones.some((item) => item.id === ganttMilestoneId)
      ? ganttMilestoneId
      : "all";
  function toggleMine() {
    if (!mineOnly) {
      const ids = new Set(mine.map(task => task.milestoneId));
      setGanttMilestoneId("all");
      setExpandedMilestoneIds(current => new Set([...current, ...ids]));
      setCollapsedTasks(current => new Set([...current].filter(id => !ids.has(id))));
      setBoardExpansion(current => ({
        projectId: project.id,
        ids: new Set([...current.ids, ...[...ids].map(id => id ? "milestone:" + id : "unassigned")]),
      }));
    }
    setMineOnly(!mineOnly);
  }
  const visibleMembers = project.hasDirectAccess === false ? [] : members;
  const membersAreLoading = project.hasDirectAccess !== false && loadingMembers;

  const today = businessDate(now);
  const timeline = useMemo(() => {
    const visible = activeGanttMilestoneId === "all"
      ? visibleTasks
      : visibleTasks.filter(
          (item) => item.milestoneId === activeGanttMilestoneId,
        );
    const visibleMilestones = activeGanttMilestoneId === "all"
      ? project.milestones
      : project.milestones.filter(
          (item) => item.id === activeGanttMilestoneId,
        );
    const planned = visible.filter(
      (item) => item.startDate && item.dueDate,
    );
    const allDates = planned.flatMap((item) => [item.startDate, item.dueDate]);
    const milestoneDates = visibleMilestones.flatMap((item) =>
      [item.startDate, item.dueDate].filter(Boolean),
    );
    const dates = [...allDates, ...milestoneDates, today].sort();
    const start = dates[0];
    const end = dates[dates.length - 1];
    const total = Math.max(7, daysBetween(start, end) + 1);
    const tickCount = Math.min(7, Math.max(3, Math.ceil(total / 7) + 1));
    const ticks = Array.from({ length: tickCount }, (_, index) => {
      const offset = Math.round((index * (total - 1)) / (tickCount - 1));
      const date = dateAtOffset(start, offset);
      return {
        date,
        label: compactDateLabel(date),
        left: (offset / total) * 100,
      };
    });
    const { average, completed } = summarizeProjectProgress(visible);
    const unscheduled = visible.filter(item => !item.startDate || !item.dueDate);
    return {
      start,
      end,
      total,
      today,
      todayPosition: (daysBetween(start, today) / total) * 100,
      planned,
      visible,
      progress: average,
      completed,
      unscheduled,
      ticks,
    };
  }, [activeGanttMilestoneId, visibleTasks, project.milestones, today]);

  const revealTaskGroup = useCallback((milestoneId: string) => {
    setTaskView("list");
    if (!milestoneId) return;
    setExpandedMilestoneIds(current => new Set(current).add(milestoneId));
    setCollapsedTasks(current => {
      const next = new Set(current);
      next.delete(milestoneId);
      return next;
    });
  }, []);

  const showTask = useCallback((task: ProjectAction) => {
    setTool(null);
    setMineOnly(false);
    revealTaskGroup(task.milestoneId);
    setTaskTarget({ id: task.id });
  }, [revealTaskGroup]);

  useEffect(() => {
    if (!requestedTask) return;
    // Let the risk dialog release focus before opening the task in the planning tab.
    const frame = window.requestAnimationFrame(() => {
      showTask(requestedTask);
      onTaskShown?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedTask, onTaskShown, showTask]);

  const inviteCandidates = useMemo(
    () =>
      accountOptions.filter(
        (account) =>
          account.username.toLowerCase() !== currentUsername.toLowerCase() && !members.some(member => member.status === "active" && member.username.toLowerCase() === account.username.toLowerCase()),
      ),
    [accountOptions, currentUsername, members],
  );

  function addTask(milestoneId = project.milestones[0]?.id ?? "") {
    if (disabled) {
      setNotice(disabledReason || "当前不能修改项目任务。");
      return;
    }
    const task: ProjectAction = {
      id: crypto.randomUUID(),
      task: "",
      owner: currentUsername,
      startDate: isoOffset(0),
      dueDate: isoOffset(7),
      milestoneId,
      dependsOn: [],
      progress: 0,
      deliverable: "",
      status: "todo",
    };
    setMineOnly(false);
    revealTaskGroup(milestoneId);
    setEditingTaskIds(() => new Set([task.id]));
    setFocusTaskId(task.id);
    setNotice("已添加关键任务并进入编辑。填写后请保存项目。");
    onChange({ ...project, actions: [...project.actions, task] });
  }

  function addMilestone() {
    if (disabled) {
      setNotice(disabledReason || "当前不能修改项目里程碑。");
      return;
    }
    const milestone: ProjectMilestone = {
      id: crypto.randomUUID(),
      title: "新里程碑",
      startDate: isoOffset(0),
      dueDate: isoOffset(14),
      owner: currentUsername,
      deliverable: "",
      status: "planned",
    };
    setMineOnly(false);
    setTaskView("list");
    setExpandedMilestoneIds((current) => new Set(current).add(milestone.id));
    setEditingMilestoneIds(current => new Set(current).add(milestone.id));
    setFocusMilestoneId(milestone.id);
    setNotice("已添加里程碑目标并定位到名称。补齐验收标准后请保存项目。");
    onChange({ ...project, milestones: [...project.milestones, milestone] });
  }

  function updateMilestone(id: string, patch: Partial<ProjectMilestone>) {
    onChange({
      ...project,
      milestones: project.milestones.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    });
  }

  function commitMilestoneOrder(nextMilestones: ProjectMilestone[], movedId: string) {
    if (
      nextMilestones.length === project.milestones.length &&
      nextMilestones.every((item, index) => item.id === project.milestones[index]?.id)
    ) return;
    const moved = nextMilestones.find((item) => item.id === movedId);
    const nextIndex = nextMilestones.findIndex((item) => item.id === movedId);
    onChange({ ...project, milestones: nextMilestones });
    setNotice(
      `里程碑“${moved?.title || "未命名里程碑"}”已移至第 ${nextIndex + 1} 位，保存项目后生效。`,
    );
  }

  function startMilestoneDrag(id: string) {
    draggedMilestoneIdRef.current = id;
    setDraggedMilestoneId(id);
  }

  function clearMilestoneDrag() {
    draggedMilestoneIdRef.current = "";
    milestoneDragPointerRef.current = null;
    setDraggedMilestoneId("");
    setMilestoneDropTarget(null);
  }

  function milestoneDropAtPoint(clientX: number, clientY: number) {
    const element = document.elementFromPoint(clientX, clientY);
    const target = element?.closest<HTMLElement>("[data-milestone-id]");
    const id = target?.dataset.milestoneId ?? "";
    if (!target || !id) return null;
    const bounds = (target.querySelector(":scope > summary") ?? target).getBoundingClientRect();
    return {
      id,
      edge: clientY < bounds.top + bounds.height / 2 ? "before" as const : "after" as const,
    };
  }

  function moveMilestoneToIndex(id: string, requestedIndex: number) {
    if (disabled) {
      setNotice(disabledReason || "当前不能调整项目里程碑顺序。");
      return;
    }
    commitMilestoneOrder(
      moveMilestoneByIndex(project.milestones, id, requestedIndex),
      id,
    );
  }

  function dropMilestone(sourceId: string, targetId: string, edge: "before" | "after") {
    if (disabled || !sourceId || sourceId === targetId) return;
    commitMilestoneOrder(
      reorderMilestonesByDrop(project.milestones, sourceId, targetId, edge),
      sourceId,
    );
  }

  function requestRemoval(kind: ProjectRemoval["kind"], id: string, label: string) {
    setRemovalError("");
    setRemoval({ kind, id, label, projectId: project.id });
  }

  async function confirmRemoval(target: ProjectRemoval) {
    if (removalBusy || disabled || readOnly || target.projectId !== project.id) return;
    setRemovalBusy(true);
    setRemovalError("");
    const next = target.kind === "milestone"
      ? {
        ...project,
        milestones: project.milestones.filter(item => item.id !== target.id),
        actions: project.actions.map(item => item.milestoneId === target.id ? { ...item, milestoneId: "" } : item),
      }
      : { ...project, actions: project.actions.filter(item => item.id !== target.id) };
    try {
      if (onRemove) await onRemove(next);
      else onChange(next);
      setRemoval(undefined);
    } catch (error) {
      setRemovalError(error instanceof Error ? error.message : "删除未完成，请重试。");
    } finally {
      setRemovalBusy(false);
    }
  }

  async function changeMember(member: ProjectMember, remove = false) {
    if (memberBusy || disabled || readOnly) return;
    const reportError = remove ? setRemoveMemberError : setMemberError;
    setMemberBusy(true); reportError("");
    try {
      const path = remove ? `/api/project-hubs/members?${new URLSearchParams({projectId: project.id, username: member.username})}` : "/api/project-hubs/members";
      const {response, data} = await fetchForgeJson<{member?: ProjectMember; error?: string}>(path, remove ? {method: "DELETE"} : {
        method: "PATCH", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({action: "role", projectId: project.id, username: member.username, projectRole: roleDrafts[member.username] ?? member.projectRole, expectedRole: member.projectRole}),
      });
      if (!response.ok || (!remove && !data.member)) throw new Error(data.error || "角色管理未完成，请刷新成员后重试。");
      setMembers(current => remove ? current.filter(item => item.username !== member.username) : current.map(item => item.username === member.username ? data.member! : item));
      setRemovingMember(undefined); setRoleDrafts(current => {const next = {...current}; delete next[member.username]; return next;});
      setNotice(remove ? "已移除项目成员。" : "项目角色已更新。");
    } catch (error) { reportError(error instanceof Error ? error.message : "角色管理失败。"); }
    finally { setMemberBusy(false); }
  }

  async function invite() {
    if (!inviteUsername.trim() || inviting || disabled) return;
    setInviting(true);
    setNotice("正在分发项目卡…");
    try {
      const { response, data } = await fetchForgeJson<{
        member?: ProjectMember;
        error?: string;
      }>("/api/project-hubs/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          username: inviteUsername,
          projectRole: inviteRole,
        }),
      });
      if (!response.ok || !data.member) {
        setNotice(data.error ?? "项目分发失败。请检查成员状态后重试。");
        return;
      }
      setMembers((current) => [
        ...current.filter(
          (item) =>
            item.username.toLowerCase() !== data.member!.username.toLowerCase(),
        ),
        data.member!,
      ]);
      setInviteUsername("");
      setNotice("项目卡已发送，待对方接受。");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "项目分发失败。请稍后重试。",
      );
    } finally {
      setInviting(false);
    }
  }

  function renderTask(task: ProjectAction, label: string, editing = editingTaskIds.has(task.id)) {
    const deadline = taskDeadline(task.dueDate, task.status, now);
    const overdue = deadline.overdue;
    const taskName = displayWorkTitle(task.task) || `${label} 未命名任务`;
    const taskOwner = accountOptions.find(account => account.username === task.owner)?.displayName || task.owner;
    const dependencyOptions = project.actions.filter((item) => item.id !== task.id);
    const linked = task.id === taskTarget.id;
    if (!editing || readOnly) return <article
      className="project-task-overview"
      data-task-id={task.id}
      key={task.id}
      ref={linked ? linkedTask : undefined}
      tabIndex={linked ? -1 : undefined}
      aria-label={linked ? taskName : undefined}
    >
      <div className="project-task-copy">
        <div className="project-task-heading">
          <button className="project-task-link tone-focus" type="button" onClick={() => setDetailTaskId(task.id)}
            aria-label={"查看任务 " + taskName} aria-haspopup="dialog">
            <span className="project-task-index">{label}</span><strong>{displayWorkTitle(task.task) || "未命名任务"}</strong>
          </button>
          <StatusTag status={taskTones[task.status]}>{statusLabels[task.status]}</StatusTag>
        </div>
        {task.deliverable && <p><span>交付结果</span>{task.deliverable}</p>}
        <div className="project-task-metadata"><span className="project-person">{taskOwner && <PersonAvatar name={taskOwner} size="xs" />}负责人：{taskOwner || '待分配'}</span>{readOnly && <span>开始：{task.startDate || '待排期'}</span>}<span data-tone={currentTaskDeadlineTone(task.dueDate, task.status, now)}>{overdue ? '已逾期 · ' : ''}截止：{deadline.label}</span><span>进度：{task.progress}%</span></div>
      </div>
      <div className="project-task-row-actions"><Button variant="quiet" aria-label={`讨论任务 ${taskName}`} onClick={()=>setDiscussion({type:'task',id:task.id,title:taskName})}>讨论</Button>{!readOnly && <Button aria-label={`编辑任务 ${taskName}`} disabled={disabled} variant="quiet" onClick={() => setEditingTaskIds(() => new Set([task.id]))}>编辑</Button>}</div>
    </article>;
    return (
      <article
        className={`okr-key-result status-${task.status}`}
        data-task-id={task.id}
        key={task.id}
      >
        <div className="okr-key-result-index">
          <span>{label}</span>
          <i aria-hidden="true" />
        </div>
        <div className="okr-key-result-fields">
          <div className="okr-key-result-main">
            <Field label="关键任务">
              <input
                aria-label={`${label} 关键任务`}
                disabled={disabled}
                onChange={(event) =>
                  onChange(updateTask(project, task.id, { task: event.target.value }))
                }
                placeholder="写清要完成的动作"
                ref={(node) => {
                  if (node) taskInputRefs.current.set(task.id, node);
                  else taskInputRefs.current.delete(task.id);
                }}
                value={task.task}
              />
            </Field>
            <Field label="可检查结果">
              <input
                aria-label={`${label} 可检查结果`}
                disabled={disabled}
                onChange={(event) =>
                  onChange(
                    updateTask(project, task.id, {
                      deliverable: event.target.value,
                    }),
                  )
                }
                placeholder="用什么结果判断任务完成"
                value={task.deliverable}
              />
            </Field>
          </div>
          <div className="okr-key-result-meta">
            <Field label="责任人">
              <ProjectAccountSelect
                accounts={accountOptions}
                ariaLabel={`选择“${displayWorkTitle(task.task) || "项目任务"}”的责任人`}
                disabled={disabled}
                onChange={(username) =>
                  onChange(updateTask(project, task.id, { owner: username }))
                }
                value={task.owner}
              />
            </Field>
            <Field label="开始">
              <DateInput
                max={task.dueDate}
                aria-label={`${label} 开始日期`}
                disabled={disabled}
                onValueChange={dateValue => onChange(
                    updateTask(project, task.id, {
                      startDate: dateValue,
                    }),
                  )}
                type="date"
                value={task.startDate}
              />
            </Field>
            <Field label="截止" error={task.startDate && task.dueDate && task.dueDate < task.startDate ? "截止日期不能早于开始日期" : undefined}>
              <DateInput min={task.startDate}
                aria-label={`${label} 截止日期`}
                disabled={disabled}
                onValueChange={dateValue => onChange(updateTask(project, task.id, { dueDate: dateValue }))}
                type="date"
                value={task.dueDate}
              />
            </Field>
            <Field label="所属里程碑">
              <ChoiceSelect
                aria-label={`${label} 所属里程碑`}
                disabled={disabled}
                placeholder="待归组"
                onValueChange={(next) =>
                  onChange(
                    updateTask(project, task.id, {
                      milestoneId: next,
                    }),
                  )
                }
                value={task.milestoneId}
                options={[
                  { value: "", label: "待归组" },
                  ...project.milestones.map((item) => ({ value: item.id, label: item.title })),
                ]}
              />
            </Field>
            <fieldset
              aria-label={`${label} 前置任务`}
              className="project-task-dependencies"
              disabled={disabled}
            >
              <legend>前置任务</legend>
              <div className="project-task-dependencies__body">
                <p
                  className="project-task-dependencies__summary"
                  data-empty={task.dependsOn.length === 0 ? "true" : "false"}
                >
                  {task.dependsOn.length
                    ? `已选 ${task.dependsOn.length} 项前置任务`
                    : "无前置任务"}
                </p>
                {dependencyOptions.length ? (
                  <div className="project-task-dependencies__options">
                    {dependencyOptions.map((item) => (
                      <Checkbox
                        checked={task.dependsOn.includes(item.id)}
                        key={item.id}
                        label={item.task || "未命名任务"}
                        onCheckedChange={checked => onChange(
                            updateTask(project, task.id, {
                              dependsOn: checked
                                ? [...task.dependsOn, item.id]
                                : task.dependsOn.filter((id) => id !== item.id),
                            }),
                          )}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="project-task-dependencies__empty">
                    项目中还没有其他关键任务可选。
                  </p>
                )}
              </div>
            </fieldset>
            <Field label="状态">
              <ChoiceSelect
                aria-label={`${label} 状态`}
                disabled={disabled}
                onValueChange={(next) => {
                  const status = next as ProjectAction["status"];
                  onChange(
                    updateTask(project, task.id, {
                      status,
                      progress:
                        status === "done"
                          ? 100
                          : status === "doing"
                            ? Math.max(task.progress, 25)
                            : task.progress,
                    }),
                  );
                }}
                value={task.status}
                options={Object.entries(statusLabels).map(([value, text]) => ({ value, label: text }))}
              />
            </Field>
            <Field className="okr-progress-field" label="进度 (%)">
                <input
                  aria-label={`${label} 完成进度`}
                  disabled={disabled}
                  max={100}
                  min={0}
                  onChange={(event) =>
                    onChange(
                      updateTask(project, task.id, {
                        progress: Number(event.target.value),
                      }),
                    )
                  }
                  type="number"
                  value={task.progress}
                />
            </Field>
          </div>
        </div>
        <div className="okr-task-actions">
        <Button aria-label={`收起任务编辑 ${taskName}`} disabled={disabled} variant="secondary" onClick={() => setEditingTaskIds(current => {const next=new Set(current);next.delete(task.id);return next;})}>收起编辑</Button>
        <IconButton
          actionId={`project-delete-task-${task.id}`}
          className="okr-task-delete"
          disabled={disabled}
          label={`删除任务 ${taskName}`}
          onClick={() => requestRemoval("task", task.id, taskName)}
          tone="danger"
        >
          <Trash2 size={16} strokeWidth={1.8} />
        </IconButton>
        </div>
      </article>
    );
  }

  function renderBoardTask(task: ProjectAction, groupId: string) {
    const owner = projectMemberLabel(accountOptions, task.owner);
    return (
      <article className={`status-${task.status}`} key={task.id} draggable={!disabled && !readOnly && boardGroup === 'status'}
        onDragStart={event => { if (disabled || readOnly || boardGroup !== 'status') return; draggedTaskId.current = task.id; draggedTaskGroupId.current = groupId; draggedTaskProjectId.current = project.id; event.dataTransfer.setData('text/plain', task.id); event.dataTransfer.effectAllowed = 'move'; }}
        onDragEnd={() => { draggedTaskId.current = ''; draggedTaskGroupId.current = ''; draggedTaskProjectId.current = ''; }}>
        <div className="kanban-card-topline">
          {boardGroup !== "status" && <span>{statusLabels[task.status]}</span>}
          <b>{task.progress}%</b>
        </div>
        <button type="button" className="project-task-link tone-focus" onClick={() => setDetailTaskId(task.id)}
          aria-label={"查看任务 " + displayWorkTitle(task.task)} aria-haspopup="dialog"><strong>{displayWorkTitle(task.task) || "未命名任务"}</strong></button>
        {task.deliverable && <p>{task.deliverable}</p>}
        <small className="project-person">
          {boardGroup === "status" && <>{task.owner && <PersonAvatar name={owner} size="xs" />}{owner} · </>}
          {taskDeadline(task.dueDate, task.status, now).label}
        </small>
        <div className="kanban-card-progress" aria-label={`完成度 ${task.progress}%`}>
          <i style={{ width: `${task.progress}%` }} />
        </div>
        <Field label="任务状态"><ChoiceSelect
          compact
          aria-label={`修改“${displayWorkTitle(task.task) || "项目任务"}”的状态`}
          disabled={disabled || readOnly}
          onValueChange={(next) => {
            if (disabled || readOnly) return;
            const status = next as ProjectAction["status"];
            onChange(
              updateTask(project, task.id, {
                status,
                progress: status === "done" ? 100 : task.progress,
              }),
            );
          }}
          value={task.status}
          options={Object.entries(statusLabels).map(([value, text]) => ({ value, label: text }))}
        /></Field>
      </article>
    );
  }

  const unassignedTasks = listTasks.filter(
    (task) => !project.milestones.some((milestone) => milestone.id === task.milestoneId),
  );
  const boardGroups = boardMilestoneGroups({ ...project, actions: visibleTasks }).filter(group => !mineOnly || group.tasks.length);
  const boardExpandedIds = boardExpansion.projectId === project.id ? boardExpansion.ids : initialBoardExpansion(project);
  function boardOwnerGroups(tasks: ProjectAction[]) { return Array.from(
    new Set(tasks.map((task) => task.owner.trim())),
  ).map((owner) => {
    const account = accountOptions.find(
      (item) => item.username.toLowerCase() === owner.toLowerCase(),
    );
    return {
      id: owner || "unassigned",
      label: owner ? (account ? projectAccountLabel(account, accountOptions) : owner) : "未分配",
      tasks: tasks.filter((task) => task.owner.trim() === owner),
    };
  }); }

  const ganttOwnerGroups = Array.from(
    new Set(timeline.planned.map((task) => task.owner.trim())),
  ).map((owner) => {
    const account = accountOptions.find(
      (item) => item.username.toLowerCase() === owner.toLowerCase(),
    );
    return {
      id: owner || "unassigned",
      label: owner ? (account ? projectAccountLabel(account, accountOptions) : owner) : "未分配",
      tasks: timeline.planned.filter((task) => task.owner.trim() === owner),
    };
  });

  function renderGanttTask(task: ProjectAction) {
    const left = (daysBetween(timeline.start, task.startDate) / timeline.total) * 100;
    const width = ((daysBetween(task.startDate, task.dueDate) + 1) / timeline.total) * 100;
    const overdue = isCurrentTaskOverdue(task.dueDate, task.status, now);
    return (
      <div className="gantt-row" key={task.id} data-task-id={task.id}>
        <button type="button" className="project-task-link tone-focus" onClick={() => setDetailTaskId(task.id)}
          aria-label={"查看任务 " + displayWorkTitle(task.task)} aria-haspopup="dialog" title={displayWorkTitle(task.task)}>{displayWorkTitle(task.task) || "未命名任务"}</button>
        <div className="gantt-track">
          <i
            className={`status-${task.status}${overdue ? " is-overdue" : ""}`}
            style={{ left: `${left}%`, width: `${width}%` }}
            title={`${statusLabels[task.status]} · ${task.startDate} 至 ${task.dueDate}${overdue ? " · 已逾期" : ""}`}
          >
            <em style={{ width: `${task.progress}%` }} />
          </i>
        </div>
        <small>{projectMemberLabel(accountOptions, task.owner)}</small>
      </div>
    );
  }

  return (
    <section className="delivery-board" id="project-plan" data-motion-scope="delivery-board">
      <DialogPresence>{detailTask && <Drawer open size="md" motion="smooth" ariaLabel="任务详情" className="project-task-sheet"
        onClose={() => setDetailTaskId(null)}>
        <OverlayHeader title="任务详情" onClose={() => setDetailTaskId(null)}
          deepLinkHref={"/projects?" + new URLSearchParams({ id: project.id, actionId: detailTask.id })} />
        <OverlayBody>
          <h3>{displayWorkTitle(detailTask.task) || "未命名任务"}</h3>
          <div className="project-task-sheet-status">
            <StatusTag status={taskTones[detailTask.status]}>{statusLabels[detailTask.status]}</StatusTag>
            <ToneProgress value={detailTask.progress} size="sm" tone="neutral" ariaLabel="任务进度" />
            <strong>{detailTask.progress}%</strong>
          </div>
          <dl>
            <div><dt>项目</dt><dd>{project.name}</dd></div>
            <div><dt>里程碑</dt><dd>{project.milestones.find(row => row.id === detailTask.milestoneId)?.title || "待归组"}</dd></div>
            <div><dt>负责人</dt><dd>{detailTask.owner ? projectMemberLabel(accountOptions, detailTask.owner) : "待分配"}</dd></div>
            <div><dt>开始日期</dt><dd>{detailTask.startDate || "未排期"}</dd></div>
            <div><dt>截止日期</dt><dd data-tone={currentTaskDeadlineTone(detailTask.dueDate, detailTask.status, now)}>
              {isCurrentTaskOverdue(detailTask.dueDate, detailTask.status, now) && "已逾期 · "}
              {taskDeadline(detailTask.dueDate, detailTask.status, now).label}
            </dd></div>
          </dl>
          {detailTask.deliverable && <section><h4>交付要求</h4><ReadableText text={detailTask.deliverable} /></section>}
          {detailTask.dependsOn.length > 0 && <section><h4>前置任务</h4>
            <ul>{detailTask.dependsOn.map(id => <li key={id}>{project.actions.find(task => task.id === id)?.task || "任务不可见"}</li>)}</ul>
          </section>}
        </OverlayBody>
        <OverlayFooter>
          <Button variant="quiet" onClick={() => setDetailTaskId(null)}>关闭</Button>
          <Button variant="secondary" onClick={() => {
            setDetailTaskId(null);
            setDiscussion({ type: "task", id: detailTask.id, title: displayWorkTitle(detailTask.task) });
          }}>讨论</Button>
          {!readOnly && <Button variant="primary" disabled={disabled} onClick={() => {
            setDetailTaskId(null);
            revealTaskGroup(detailTask.milestoneId);
            setEditingTaskIds(new Set([detailTask.id]));
            setFocusTaskId(detailTask.id);
          }}>编辑任务</Button>}
        </OverlayFooter>
      </Drawer>}</DialogPresence>
      <DialogPresence>{discussion&&<ProjectCollaboration open key={`${project.id}:${discussion.type}:${discussion.id}`} projectId={project.id} target={discussion} onClose={()=>setDiscussion(null)}/>}</DialogPresence>
      <ActionBar className="delivery-tools" data-tool={tool} label="排期与分发操作" leading={<div className="delivery-view-switch">
        {tool ? (
          <Button size="small" variant="quiet" icon={<ArrowLeft size={16} />} onClick={event => {
            const controls = event.currentTarget.parentElement;
            setTool(null);
            requestAnimationFrame(() => controls?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
          }}>返回排期</Button>
        ) : (
          <Tabs className="delivery-tabs" label="项目交付视图" onValueChange={value => setTaskView(value as TaskView)} value={taskView}>
            {taskViews.map(([value, label]) => (
              <Tab actionId={`project-delivery-view-${value}`} aria-selected={view === value} key={value} value={value}>
                {label}
              </Tab>
            ))}
          </Tabs>
        )}
        <Menu portal align="start" label="项目工具" triggerContent={mobile
          ? <Ellipsis size={17} aria-hidden="true" /> : <>项目工具 <ChevronDown size={14} aria-hidden="true" /></>}>
          {mobile && !readOnly && !tool && <MenuItem disabled={disabled} onSelect={addMilestone}>添加里程碑</MenuItem>}
          {mobile && !readOnly && !tool && onImport && <MenuItem disabled={disabled} onSelect={() => openImport.current!()}>AI 导入计划</MenuItem>}
          <MenuItem actionId="project-delivery-view-roles" onSelect={() => setTool("roles")}>角色管理</MenuItem>
          <MenuItem actionId="project-delivery-view-review" onSelect={() => setTool("review")}>复盘周会</MenuItem>
        </Menu>
      </div>}>
          {!readOnly&&onImport&&<ProjectPlanImport openRef={mobile ? openImport : undefined} project={project} accounts={accountOptions} disabled={disabled} onChange={onImport}/>}
          {!readOnly && !mobile && <Button
            actionId="project-add-milestone"
            disabled={disabled}
            icon={<Plus size={16} strokeWidth={1.8} />}
            onClick={addMilestone}
            title={disabled ? disabledReason : "添加后会直接定位到里程碑名称"}
          >
            添加里程碑
          </Button>}
          {!readOnly && <Button
            iconOnly={mobile}
            aria-label="添加任务"
            actionId="project-add-task"
            disabled={disabled}
            icon={<Plus size={16} strokeWidth={1.8} />}
            onClick={() => addTask(project.milestones.find(item => expandedMilestoneIds.has(item.id))?.id)}
            title={disabled ? disabledReason : "添加后会直接进入任务编辑"}
            variant="primary"
          >
            <span className="delivery-add-label">添加任务</span>
          </Button>}
      </ActionBar>

      <div data-motion-region="tab">{!tool && <div role="group" className="delivery-deadline-strip" aria-label="项目截止日期概览">
        <span>里程碑 <b>{mineOnly ? boardGroups.filter(group => group.id !== "unassigned").length : project.milestones.length}</b></span>
        <span>未完成 <b>{openTasks.length}</b></span>
        <Button size="small" variant="quiet" className="delivery-mine" aria-pressed={mineOnly}
          onClick={toggleMine}>我的未完成 <b>{mine.length}</b></Button>
        {nearest ? (
          <Button size="small" variant="quiet" className="delivery-nearest" icon={<CalendarClock size={15} />}
            data-tone={currentTaskDeadlineTone(nearest.dueDate, nearest.status, now)}
            aria-label={`最近截止 ${nearest.dueDate}，定位任务 ${nearest.task || "未命名任务"}`}
            title={nearest.task || "未命名任务"}
            onClick={() => { revealTaskGroup(nearest.milestoneId); setTaskTarget({ id: nearest.id }); }}>
            最近截止 <time dateTime={nearest.dueDate}>{taskDeadline(nearest.dueDate, nearest.status, now).label}</time>（{countdownLabel(nearest.dueDate, today)}）
          </Button>
        ) : <span>{openTasks.length ? "未设截止日" : "暂无未完成任务"}</span>}
        {!mobile && <span className="delivery-role">{projectRoleLabels[project.accessRole]}</span>}
      </div>}

      {readOnly && (
        <InlineNotice className="delivery-readonly" title="当前为只读视图">
          {disabledReason || null}
        </InlineNotice>
      )}


      {mineOnly && !mine.length && !tool && <p className="project-okr-empty">没有分配给我的未完成任务。</p>}
      {view === "list" && (!mineOnly || mine.length > 0) && (
        <div className="project-okr-board">
          {project.milestones.map((milestone, milestoneIndex) => {
            const milestoneTasks = listTasks.filter(
              (task) => task.milestoneId === milestone.id,
            );
            if (mineOnly && !milestoneTasks.length) return null;
            const progress = summarizeProjectProgress(milestoneTasks).average ?? 0;
            return (
              <details
                className={`project-objective status-${milestone.status}`}
                data-dragging={draggedMilestoneId === milestone.id ? "true" : undefined}
                data-drop-edge={milestoneDropTarget?.id === milestone.id ? milestoneDropTarget.edge : undefined}
                data-milestone-id={milestone.id}
                key={milestone.id}
                onDragOver={(event) => {
                  const sourceId = draggedMilestoneIdRef.current || draggedMilestoneId;
                  if (disabled || !sourceId || sourceId === milestone.id) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const bounds = (
                    event.currentTarget.querySelector(":scope > summary") ?? event.currentTarget
                  ).getBoundingClientRect();
                  const edge = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
                  setMilestoneDropTarget((current) =>
                    current?.id === milestone.id && current.edge === edge
                      ? current
                      : { id: milestone.id, edge },
                  );
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = draggedMilestoneIdRef.current || draggedMilestoneId || event.dataTransfer.getData("text/plain");
                  const bounds = (
                    event.currentTarget.querySelector(":scope > summary") ?? event.currentTarget
                  ).getBoundingClientRect();
                  const edge = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
                  dropMilestone(sourceId, milestone.id, edge);
                  clearMilestoneDrag();
                }}
                onToggle={(event) => {
                  const isOpen = event.currentTarget.open;
                  setExpandedMilestoneIds((current) => {
                    const next = new Set(current);
                    if (isOpen) next.add(milestone.id);
                    else next.delete(milestone.id);
                    return next;
                  });
                }}
                open={expandedMilestoneIds.has(milestone.id)}
              >
                <summary className="project-objective-summary">
                  <div className="project-objective-index">
                    <IconButton
                      actionId={`project-reorder-milestone-${milestone.id}`}
                      className="project-objective-drag"
                      disabled={disabled}
                      label={`拖动里程碑 ${milestoneIndex + 1} 调整顺序`}
                      tooltip={draggedMilestoneId ? false : undefined}
                      aria-keyshortcuts="ArrowUp ArrowDown Home End"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                      }}
                      onKeyDown={(event) => {
                        const targetIndex = event.key === "ArrowUp"
                          ? milestoneIndex - 1
                          : event.key === "ArrowDown"
                            ? milestoneIndex + 1
                            : event.key === "Home"
                              ? 0
                              : event.key === "End"
                                ? project.milestones.length - 1
                                : null;
                        if (targetIndex === null) return;
                        event.preventDefault();
                        event.stopPropagation();
                        moveMilestoneToIndex(milestone.id, targetIndex);
                      }}
                      onPointerCancel={(event) => {
                        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                          event.currentTarget.releasePointerCapture(event.pointerId);
                        }
                        clearMilestoneDrag();
                      }}
                      onLostPointerCapture={event => {
                        if (milestoneDragPointerRef.current === event.pointerId) clearMilestoneDrag();
                      }}
                      onPointerDown={(event) => {
                        if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        milestoneDragPointerRef.current = event.pointerId;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        startMilestoneDrag(milestone.id);
                      }}
                      onPointerMove={(event) => {
                        if (
                          milestoneDragPointerRef.current !== event.pointerId ||
                          draggedMilestoneIdRef.current !== milestone.id
                        ) return;
                        event.preventDefault();
                        const scrollEdge = 72;
                        if (event.clientY < scrollEdge) window.scrollBy({ top: -18, behavior: "auto" });
                        else if (event.clientY > window.innerHeight - scrollEdge) window.scrollBy({ top: 18, behavior: "auto" });
                        const target = milestoneDropAtPoint(event.clientX, event.clientY);
                        setMilestoneDropTarget(
                          target && target.id !== milestone.id ? target : null,
                        );
                      }}
                      onPointerUp={(event) => {
                        if (
                          milestoneDragPointerRef.current !== event.pointerId ||
                          draggedMilestoneIdRef.current !== milestone.id
                        ) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const target = milestoneDropAtPoint(event.clientX, event.clientY);
                        if (target) dropMilestone(milestone.id, target.id, target.edge);
                        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                          event.currentTarget.releasePointerCapture(event.pointerId);
                        }
                        clearMilestoneDrag();
                      }}
                      title={draggedMilestoneId ? "" : "拖动排序，也可用方向键、Home 或 End 调整"}
                    >
                      <GripVertical size={18} strokeWidth={1.8} />
                    </IconButton>
                    <span>O{String(milestoneIndex + 1).padStart(2, "0")}</span>
                  </div>
                  <div className="project-objective-summary-title">
                    <strong>{milestone.title || "未命名里程碑"}</strong>
                    <small>{milestoneStatusLabels[milestone.status]} · 截止 {milestone.dueDate || "待排期"}</small>
                  </div>
                  <div className="project-objective-progress" aria-label={`完成度 ${progress}%`}>
                    <span><i style={{ width: `${progress}%` }} /></span>
                    <b>{milestoneTasks.length ? progress + "%" : "暂无任务"}</b>
                  </div>
                  <div className="project-objective-toggle">
                    <b>{milestoneTasks.length}</b>
                    <span>项任务</span>
                    <ChevronDown aria-hidden="true" size={15} />
                  </div>
                </summary>
                <div className="project-objective-body">
                <section className="okr-key-results">
                  <div id={`key-tasks-${milestone.id}`} hidden={collapsedTasks.has(milestone.id)}>
                  {milestoneTasks.map((task, taskIndex) =>
                    renderTask(task, `KR${String(taskIndex + 1).padStart(2, "0")}`),
                  )}
                  {milestoneTasks.length === 0 && (
                    <p className="okr-empty-key-result">暂无关键任务</p>
                  )}
                  </div>
                </section>
                <div className="project-milestone-context">
                  <Disclosure className="project-milestone-details" label="验收标准与安排"><div className="project-milestone-outcome"><span>验收标准</span><ReadableText text={milestone.deliverable || '待补充'} /><small>负责人：{accountOptions.find(a => a.username === milestone.owner)?.displayName || milestone.owner || '待分配'} · 开始：{milestone.startDate || '待排期'}</small></div></Disclosure>
                  <div className="project-milestone-actions">
                    <Button variant="quiet" aria-label={`${collapsedTasks.has(milestone.id) ? "展开" : "收起"}关键任务 ${milestone.title}`} aria-expanded={!collapsedTasks.has(milestone.id)} aria-controls={`key-tasks-${milestone.id}`} onClick={() => setCollapsedTasks(old => {const next = new Set(old); if (next.has(milestone.id)) next.delete(milestone.id); else next.add(milestone.id); return next;})}>{collapsedTasks.has(milestone.id) ? "展开任务" : "收起任务"}</Button>
                    {!readOnly && <Button actionId={`project-add-milestone-task-${milestone.id}`} aria-label="添加关键任务" disabled={disabled} icon={<Plus size={15} strokeWidth={1.8} />} onClick={() => addTask(milestone.id)}>添加任务</Button>}
                    {readOnly
                      ? <Button variant="quiet" aria-label={`讨论里程碑 ${milestone.title}`} onClick={()=>setDiscussion({type:'milestone',id:milestone.id,title:milestone.title})}>讨论</Button>
                      : <Menu portal label={`更多里程碑操作 ${milestone.title || "未命名里程碑"}`} triggerContent="更多操作">
                        <MenuItem disabled={disabled} onSelect={() => setEditingMilestoneIds(current => { const next = new Set(current); if (next.has(milestone.id)) next.delete(milestone.id); else next.add(milestone.id); return next; })}>{editingMilestoneIds.has(milestone.id) ? "收起编辑" : "编辑里程碑"}</MenuItem>
                        <MenuItem onSelect={()=>setDiscussion({type:'milestone',id:milestone.id,title:milestone.title})}>讨论里程碑</MenuItem>
                        <MenuItem disabled={disabled || milestoneIndex === 0} onSelect={() => moveMilestoneToIndex(milestone.id, milestoneIndex - 1)}>上移里程碑</MenuItem>
                        <MenuItem disabled={disabled || milestoneIndex === project.milestones.length - 1} onSelect={() => moveMilestoneToIndex(milestone.id, milestoneIndex + 1)}>下移里程碑</MenuItem>
                        <MenuItem actionId={`project-delete-milestone-${milestone.id}`} disabled={disabled} tone="danger" onSelect={() => requestRemoval("milestone", milestone.id, milestone.title || "未命名里程碑")}>删除里程碑</MenuItem>
                      </Menu>
                    }
                  </div>
                </div>
                {editingMilestoneIds.has(milestone.id) && !readOnly ? <>
                <header className="project-objective-edit">
                  <Field className="project-objective-title" label="编辑里程碑目标">
                    <input
                      aria-label={`里程碑 ${milestoneIndex + 1} 名称`}
                      disabled={disabled}
                      onChange={(event) =>
                        updateMilestone(milestone.id, { title: event.target.value })
                      }
                      ref={(node) => {
                        if (node) milestoneInputRefs.current.set(milestone.id, node);
                        else milestoneInputRefs.current.delete(milestone.id);
                      }}
                      value={milestone.title}
                    />
                  </Field>
                </header>
                <div className="project-objective-meta">
                  <Field label="负责人">
                    <ProjectAccountSelect
                      accounts={accountOptions}
                      ariaLabel={`选择里程碑“${milestone.title}”的负责人`}
                      disabled={disabled}
                      onChange={(owner) => updateMilestone(milestone.id, { owner })}
                      value={milestone.owner}
                    />
                  </Field>
                  <Field label="开始">
                    <DateInput
                      disabled={disabled}
                      max={milestone.dueDate}
                      onValueChange={dateValue => updateMilestone(milestone.id, { startDate: dateValue })}
                      type="date"
                      value={milestone.startDate}
                    />
                  </Field>
                  <Field label="截止" error={milestone.startDate && milestone.dueDate && milestone.dueDate < milestone.startDate ? "截止日期不能早于开始日期" : undefined}>
                    <DateInput min={milestone.startDate}
                      disabled={disabled}
                      onValueChange={dateValue => updateMilestone(milestone.id, { dueDate: dateValue })}
                      type="date"
                      value={milestone.dueDate}
                    />
                  </Field>
                  <Field label="状态">
                    <ChoiceSelect
                      aria-label="状态"
                      disabled={disabled}
                      onValueChange={(next) =>
                        updateMilestone(milestone.id, {
                          status: next as ProjectMilestone["status"],
                        })
                      }
                      value={milestone.status}
                      options={Object.entries(milestoneStatusLabels).map(([value, text]) => ({ value, label: text }))}
                    />
                  </Field>
                  <Field className="project-objective-acceptance" label="验收标准">
                    <input
                      disabled={disabled}
                      onChange={(event) =>
                        updateMilestone(milestone.id, { deliverable: event.target.value })
                      }
                      placeholder="达到什么结果，才算通过这个里程碑"
                      value={milestone.deliverable}
                    />
                  </Field>
                </div>
                </> : null}
                </div>
              </details>
            );
          })}

          {project.milestones.length === 0 && unassignedTasks.length === 0 && (
            <p className="project-okr-empty">尚未建立里程碑</p>
          )}

          {unassignedTasks.length > 0 && (
            <section className="project-unassigned-tasks">
              <header>
                <div>
                  <b>待归组任务</b>
                </div>
                <small>{unassignedTasks.length} 项任务还没有所属里程碑</small>
              </header>
              {unassignedTasks.map((task, taskIndex) =>
                renderTask(task, `U${String(taskIndex + 1).padStart(2, "0")}`),
              )}
            </section>
          )}
        </div>
      )}

      {view === "board" && (!mineOnly || mine.length > 0) && (
        <div className="delivery-kanban-view">
          <header className="kanban-toolbar">
            <div>
              <span>任务看板</span>
              <b>按里程碑分类</b>
            </div>
            <Field label="列分组">
              <ChoiceSelect
                compact
                aria-label="看板分组方式"
                onValueChange={(next) => setBoardGroup(next as "status" | "owner")}
                value={boardGroup}
                options={[
                  { value: "status", label: "按任务状态" },
                  { value: "owner", label: "按项目协作者" },
                ]}
              />
            </Field>
          </header>
          <div className="kanban-milestone-groups">
            {boardGroups.map(group => {
              const expanded = boardExpandedIds.has(group.id);
              return <Disclosure
                key={group.id}
                className="kanban-milestone-group"
                expanded={expanded}
                marker={<ChevronRight aria-hidden="true" size={18} />}
                label={<span className="kanban-milestone-summary">{group.code && <span className="kanban-milestone-code">{group.code}</span>}<strong>{group.title}</strong><span className="kanban-milestone-count">{group.tasks.length} 项任务 · 已完成 {group.tasks.filter(task => task.status === "done").length}</span><span className="kanban-milestone-toggle">{expanded ? "收起" : "展开"}</span></span>}
                onExpandedChange={open => {
                  setBoardExpansion(current => {
                    const ids = new Set(current.projectId === project.id ? current.ids : initialBoardExpansion(project));
                    if (open) ids.add(group.id); else ids.delete(group.id);
                    return { projectId: project.id, ids };
                  });
                  draggedTaskId.current = ''; draggedTaskGroupId.current = ''; draggedTaskProjectId.current = '';
                }}
              >
              <div className={`delivery-kanban group-${boardGroup}`}>
            {boardGroup === "status"
              ? columns.map((status) => {
                  const tasks = group.tasks.filter((item) => item.status === status);
                  return (
                    <section className={`status-${status}`} key={status}
                      onDragOver={event => { if (!disabled && !readOnly && draggedTaskId.current && draggedTaskGroupId.current === group.id && draggedTaskProjectId.current === project.id) event.preventDefault(); }}
                      onDrop={event => { event.preventDefault(); const sourceId = draggedTaskId.current; const sourceGroupId = draggedTaskGroupId.current; const sourceProjectId = draggedTaskProjectId.current; draggedTaskId.current = ''; draggedTaskGroupId.current = ''; draggedTaskProjectId.current = ''; if (disabled || readOnly || boardGroup !== 'status' || sourceGroupId !== group.id || sourceProjectId !== project.id) return; const task = project.actions.find(t => t.id === sourceId); if (task && group.tasks.some(item => item.id === task.id)) onChange(updateTask(project, task.id, {status, progress: status === 'done' ? 100 : task.progress})); }}>
                      <header><span>{statusLabels[status]}</span><b>{tasks.length}</b></header>
                      {tasks.map(task => renderBoardTask(task, group.id))}
                    </section>
                  );
                })
              : boardOwnerGroups(group.tasks).map((ownerGroup) => (
                  <section className="owner-column" key={ownerGroup.id}>
                    <header><span>{ownerGroup.label}</span><b>{ownerGroup.tasks.length}</b></header>
                    {ownerGroup.tasks.map(task => renderBoardTask(task, group.id))}
                  </section>
                ))}
              </div>
            {group.tasks.length === 0 && (
              <p className="kanban-empty">暂无任务</p>
            )}
              </Disclosure>;
            })}
            {project.actions.length === 0 && project.milestones.length === 0 && <p className="kanban-empty">暂无任务</p>}
          </div>
        </div>
      )}

      {view === "gantt" && (!mineOnly || mine.length > 0) && (
        <div className="gantt-shell">
          <header className="gantt-toolbar">
            <Field label="查看维度">
              <ChoiceSelect
                compact
                aria-label="甘特图查看维度"
                onValueChange={(next) => setGanttView(next as "milestone" | "owner")}
                value={ganttView}
                options={[
                  { value: "milestone", label: "按里程碑" },
                  { value: "owner", label: "按责任人" },
                ]}
              />
            </Field>
            <Field label="查看里程碑">
              <ChoiceSelect
                compact
                aria-label="甘特图里程碑筛选"
                onValueChange={setGanttMilestoneId}
                value={activeGanttMilestoneId}
                options={[
                  { value: "all", label: "全部里程碑" },
                  ...project.milestones.map((milestone, index) => ({
                    value: milestone.id,
                    label: `O${String(index + 1).padStart(2, "0")} · ${milestone.title}`,
                  })),
                ]}
              />
            </Field>
            <div className="gantt-completion">
              <span>平均任务进度</span>
              <b>{timeline.progress === null ? "暂无任务" : timeline.progress + "%"}</b>
              <small>已完成任务 {timeline.completed} / {timeline.visible.length}</small>
              {timeline.progress !== null && <i aria-hidden="true"><em style={{ width: `${timeline.progress}%` }} /></i>}
            </div>
            <div className="gantt-range">
              <span>时间范围</span>
              <b>{timeline.start} → {timeline.end}</b>
              <small>{timeline.total} 天</small>
            </div>
          </header>
          <div className="gantt-scroll" role="region" aria-label="任务排期时间线" tabIndex={0}>
            <div className="gantt-timeline" style={{ "--gantt-today": `${timeline.todayPosition}%` } as CSSProperties}>
              <div className="gantt-axis" aria-label="甘特图日期轴">
                <span>任务</span>
                <div className="gantt-track">
                  <span className="gantt-today-label" title={timeline.today}>今日</span>
                  {timeline.ticks.map((tick) => (
                    <i key={tick.date} style={{ left: `${tick.left}%` }} title={tick.date}>
                      <b>{tick.label}</b>
                    </i>
                  ))}
                </div>
                <span>负责人</span>
              </div>
              <div className="gantt-chart">
                {ganttView === "owner"
                  ? ganttOwnerGroups.map((group) => (
                    <section className="gantt-owner-group" key={group.id}>
                      <header><b>{group.label}</b><span>{group.tasks.length} 项任务</span></header>
                      {group.tasks.map(renderGanttTask)}
                    </section>
                  ))
                  : timeline.planned.map(renderGanttTask)}
                {timeline.planned.length > 0 && (
                  <div className="gantt-track gantt-today-track" aria-hidden="true">
                    <span className="gantt-today-line" />
                  </div>
                )}
              </div>
            </div>
          </div>
          {timeline.planned.length === 0 && (
            <InlineNotice className="gantt-empty" title="甘特图等待排期">暂无已排期任务</InlineNotice>
          )}
          {timeline.unscheduled.length > 0 && (
            <section className="gantt-unscheduled" aria-label="未排期任务">
              <h3>未排期任务 · {timeline.unscheduled.length}</h3>
              {timeline.unscheduled.map(task => (
                <Button key={task.id} variant="quiet" onClick={() => {
                  revealTaskGroup(task.milestoneId);
                  setTaskTarget({ id: task.id });
                }}>
                  <span>{displayWorkTitle(task.task) || "未命名任务"}</span>
                  <small>{!task.startDate && !task.dueDate ? "缺起止日期" : !task.startDate ? "缺开始日期" : "缺截止日期"}</small>
                  <ChevronRight size={14} aria-hidden="true" />
                </Button>
              ))}
            </section>
          )}
        </div>
      )}

      {view === "review" && <ProjectReviewMeetings
        project={project}
        members={visibleMembers}
        accountOptions={accountOptions}
        disabled={disabled}
        readOnly={readOnly}
        onApplied={onMeetingActionsApplied}
        meetingActionsDisabled={meetingActionsDisabled}
      />}

      {view === "roles" && <section className="project-team">
        <SectionHeader headingLevel={3} title="角色管理" />
        <div className="project-member-list">
          {visibleMembers.filter((member, index, all) => all.findIndex(item => item.username.toLowerCase() === member.username.toLowerCase()) === index).map(member => {
            const self = member.username.toLowerCase() === currentUsername.toLowerCase();
            const canEdit = !readOnly && !disabled && ["sponsor", "pm", "pmo"].includes(project.accessRole) && !self;
            const name = projectMemberLabel(accountOptions, member.username);
            return <div className="project-member-row" key={member.username}>
              <div><span className="project-person"><PersonAvatar name={name} size="sm" /><strong>{name}</strong></span><small>{member.status === "active" ? "已加入" : member.status === "invited" ? "待接受" : "已拒绝"}{self ? " · 当前操作者" : ""}</small><small>账号：{member.username}</small></div>
              {canEdit ? <><Field label="项目角色"><ChoiceSelect compact aria-label={`${name} 的项目角色`} disabled={memberBusy || inviting} value={roleDrafts[member.username] ?? member.projectRole} onValueChange={next => setRoleDrafts(current => ({...current, [member.username]: next as ProjectRole}))} options={[
                ...(!assignableRoles.includes(member.projectRole) ? [{ value: member.projectRole, label: `${projectRoleLabels[member.projectRole]}（历史角色）`, disabled: true }] : []),
                ...assignableRoles.map(role => ({ value: role, label: projectRoleLabels[role] })),
              ]} /></Field><Button variant="secondary" disabled={memberBusy || inviting || !roleDrafts[member.username] || roleDrafts[member.username] === member.projectRole} onClick={() => void changeMember(member)}>保存角色</Button><Button variant="danger" disabled={memberBusy || inviting} onClick={() => {setMemberError(""); setRemoveMemberError(""); setRemovingMember(member);}}>移除成员</Button></> : <span>{projectRoleLabels[member.projectRole]}</span>}
            </div>;
          })}
          {membersAreLoading && <span>正在读取成员…</span>}
        </div>
        {memberError && <InlineNotice tone="error">{memberError}</InlineNotice>}
        {!readOnly && ["sponsor", "pm", "pmo"].includes(project.accessRole) && <div className="project-invite">
          <Field label="项目成员"><ProjectAccountSelect
            accounts={inviteCandidates}
            ariaLabel="选择项目角色账号"
            disabled={disabled || memberBusy || inviteCandidates.length === 0 || inviting}
            excludeUsernames={[currentUsername]}
            onChange={setInviteUsername}
            value={inviteUsername}
          /></Field>
          <Field label="项目角色"><ChoiceSelect
            aria-label="项目角色"
            disabled={disabled || memberBusy || inviteCandidates.length === 0 || inviting}
            onValueChange={(next) => setInviteRole(next as ProjectRole)}
            value={inviteRole}
            options={assignableRoles.map(value => ({ value, label: projectRoleLabels[value] }))}
          /></Field>
          <Button actionId="project-invite-member" disabled={disabled || memberBusy || inviting || !inviteUsername.trim()} icon={<Send size={16} strokeWidth={1.8} />} loading={inviting} onClick={invite} variant="secondary">发送项目卡</Button>
        </div>}
        {inviteCandidates.length === 0 && (
          <InlineNotice className="project-invite-notice" title="暂无可分发账号">
            暂无其他可用账号。请先由站点管理员新增或启用成员，再分发项目卡。
          </InlineNotice>
        )}
      </section>}
      </div><DialogPresence>{view === "roles" && removingMember && <ModalShell open title="移除项目成员" size="sm" busy={memberBusy} onClose={() => setRemovingMember(undefined)}
        secondary={<Button disabled={memberBusy} onClick={() => setRemovingMember(undefined)}>取消</Button>}
        primary={<Button variant="danger" loading={memberBusy} onClick={() => void changeMember(removingMember, true)}>确认移除</Button>}>
        <p>将移除 {projectMemberLabel(accountOptions, removingMember.username)} 在本项目中的成员权限。</p>
        {removeMemberError && <InlineNotice tone="error">{removeMemberError}</InlineNotice>}
      </ModalShell>}</DialogPresence>
      <DialogPresence>{removal?.projectId === project.id && <ModalShell open
        title={removal.kind === "milestone" ? "删除里程碑？" : "删除任务？"} size="sm" busy={removalBusy} onClose={() => setRemoval(undefined)}
        secondary={<Button disabled={removalBusy} onClick={() => setRemoval(undefined)}>取消</Button>}
        primary={<Button variant="danger" disabled={disabled || readOnly} loading={removalBusy} onClick={() => void confirmRemoval(removal)}>确认删除</Button>}>
        <p>将删除「{removal.label}」。{removal.kind === "milestone" ? "关联任务将移至待归组。" : "删除后无法恢复。"}</p>
        {removalError && <InlineNotice tone="error">{removalError}</InlineNotice>}
      </ModalShell>}</DialogPresence>
    </section>
  );
}
