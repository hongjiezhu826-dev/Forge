"use client";

import { ArrowRight, Plus, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button, ButtonLink } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { CardButton } from "../components/ui/CardButton";
import { DialogPresence } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { type ToastTone } from "../components/ui/Toast";
import { useTransientToast } from "../components/ui/useTransientToast";
import { canAdminEditProject, type UserRole } from "../auth/roles";
import { ProjectDeliveryBoard } from "../projects/ProjectDeliveryBoard";
import { ProjectDeliverables } from "../projects/ProjectDeliverables";
import type { ProjectHub, ProjectRole } from "../projects/projectHubTypes";

const statusLabels: Record<ProjectHub["status"], string> = {
  framing: "待排期",
  validating: "准备中",
  executing: "执行中",
  reviewing: "复盘中",
  closed: "已完成",
};

const managerRoles = new Set<ProjectRole>(["sponsor", "pm", "pmo"]);

function nearestDeadline(project: ProjectHub) {
  const dates = project.actions
    .filter((item) => item.status !== "done" && item.dueDate)
    .map((item) => item.dueDate)
    .sort();
  if (!dates[0]) return "未排期";
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const due = new Date(`${dates[0]}T12:00:00`);
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return `逾期${Math.abs(days)}天`;
  if (days === 0) return "今天到期";
  return `T-${days}`;
}

export function DeliveryWorkspace({
  currentDisplayName,
  currentUsername,
  initialCreate,
  initialId,
  initialProjects,
  role,
}: {
  currentDisplayName: string;
  currentUsername: string;
  initialCreate: "" | "direct";
  initialId: string;
  initialProjects: ProjectHub[];
  role: UserRole;
}) {
  const [projects, setProjects] = useState(initialProjects);
  const [selectedId, setSelectedId] = useState(
    initialProjects.some((item) => item.id === initialId)
      ? initialId
      : initialProjects[0]?.id ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<ToastTone>("info");
  const [deleteTarget, setDeleteTarget] = useState<ProjectHub | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const deleting = useRef(false);
  useTransientToast(notice, noticeTone, { key: "delivery-workspace-notice" });

  const notify = useCallback((message: string, tone: ToastTone) => {
    setNoticeTone(tone);
    setNotice(message);
  }, []);
  const directCreateStarted = useRef(false);
  const selected =
    projects.find((item) => item.id === selectedId) ?? projects[0] ?? null;
  const canManage = Boolean(
    selected &&
      managerRoles.has(selected.accessRole) &&
      canAdminEditProject(role, selected.accessRole),
  );

  const completion = useMemo(() => {
    if (!selected?.actions.length) return 0;
    return Math.round(
      selected.actions.reduce((sum, item) => sum + item.progress, 0) /
        selected.actions.length,
    );
  }, [selected]);

  const createProject = useCallback(async () => {
    if (role === "visitor" || saving) return;
    setSaving(true);
    setNotice("");
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        project?: ProjectHub;
      }>("/api/project-hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "blank",
          snapshot: {
            directCreate: true,
            projectName: "未命名项目",
            workspaceType: "delivery",
          },
        }),
      });
      if (!response.ok || !data.project) {
        throw new Error(data.error || "项目创建失败。");
      }
      setProjects((current) => [data.project!, ...current]);
      setSelectedId(data.project.id);
      notify("项目已建立。请设置里程碑、任务、责任人和截止日期。", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "项目创建失败。", "error");
    } finally {
      setSaving(false);
    }
  }, [notify, role, saving]);

  useEffect(() => {
    if (
      initialCreate !== "direct" ||
      role === "visitor" ||
      directCreateStarted.current
    ) {
      return;
    }
    directCreateStarted.current = true;
    void createProject().finally(() => {
      window.history.replaceState({}, "", "/projects");
    });
  }, [createProject, initialCreate, role]);

  function replaceSelected(project: ProjectHub) {
    setProjects((current) =>
      current.map((item) => (item.id === project.id ? project : item)),
    );
  }

  async function saveProject(candidate = selected, propagateError = false) {
    if (!candidate || !canManage || saving) {
      if (propagateError) throw new Error("当前无法保存项目，请检查权限后重试。");
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        project?: ProjectHub;
        current?: ProjectHub;
      }>("/api/project-hubs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: candidate.id,
          expectedVersion: candidate.version,
          project: candidate,
        }),
      });
      if (!response.ok || !data.project) {
        if (response.status === 409 && data.current && !propagateError) replaceSelected(data.current);
        throw new Error(data.error || "项目保存失败。");
      }
      replaceSelected(data.project);
      notify("项目已保存，协作者看到的任务与排期已更新。", "success");
    } catch (error) {
      if (propagateError) throw error;
      notify(error instanceof Error ? error.message : "项目保存失败。", "error");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject(project: ProjectHub) {
    if (saving || deleting.current || project.ownerUsername.toLowerCase() !== currentUsername.toLowerCase()) return;
    deleting.current = true;
    setSaving(true);
    setDeleteError("");
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        `/api/project-hubs?id=${encodeURIComponent(project.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error(data.error || "项目删除失败。");
      const remaining = projects.filter(item => item.id !== project.id);
      setProjects(current => current.filter(item => item.id !== project.id));
      setSelectedId(current => current === project.id ? remaining[0]?.id ?? "" : current);
      notify("项目已移入回收站。", "success");
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "项目删除失败。");
    } finally {
      deleting.current = false;
      setSaving(false);
    }
  }

  if (role === "visitor") {
    return (
      <section className="project-empty-state">
        <h2>访客不建立或参与项目。</h2>
        <p>使用Member或Owner账号后，才能创建项目、接受任务和查看协作排期。</p>
        <ButtonLink href="/" icon={<ArrowRight size={16} strokeWidth={1.8} />}>返回首页</ButtonLink>
      </section>
    );
  }

  return (
    <div className="project-hub-layout delivery-layout">
      <aside className="project-hub-sidebar">
        <div className="project-hub-sidebar-top">
          <span>项目管理</span>
          <Button actionId="delivery-create-project" disabled={saving} icon={<Plus size={16} strokeWidth={1.8} />} loading={saving} onClick={() => void createProject()} variant="primary">新建项目</Button>
        </div>
        {projects.length === 0 ? (
          <p>暂无正式项目。</p>
        ) : (
          projects.map((project) => (
            <div
              className="project-list-item"
              key={project.id}
            >
              <CardButton
                actionId={`delivery-open-project-${project.id}`}
                aria-pressed={project.id === selected?.id}
                className="project-card-open"
                onClick={() => setSelectedId(project.id)}
              >
                <StatusTag status={project.status === "closed" ? "success" : "neutral"}>
                  {statusLabels[project.status]} · {project.accessRole.toUpperCase()}
                </StatusTag>
                <b>{project.name}</b>
                <small className="project-person"><PersonAvatar name={project.ownerUsername} size="xs" />{project.ownerUsername}</small>
                <small>最近截止日期 {nearestDeadline(project)}</small>
              </CardButton>
            </div>
          ))
        )}
      </aside>

      {!selected ? (
        <section className="project-empty-state">
          <h2>暂无项目</h2>
          <Button actionId="delivery-empty-create" disabled={saving} icon={<Plus size={16} strokeWidth={1.8} />} loading={saving} onClick={() => void createProject()} variant="primary">新建项目</Button>
        </section>
      ) : (
        <main className="project-hub-main">
          <SectionHeader
            actions={canManage ? (
              <Button actionId="delivery-save-project" disabled={saving} icon={<Save size={16} strokeWidth={1.8} />} loading={saving} onClick={() => void saveProject()} variant="primary">保存并同步</Button>
            ) : <StatusTag status="neutral">协作者只读</StatusTag>}
            className="project-hub-topbar"
            description={<div className="project-hub-progress"><b>{completion}% 已完成</b><i><span style={{ width: `${completion}%` }} /></i></div>}
            eyebrow={statusLabels[selected.status]}
            index="01"
            title={<Field label="项目名称"><input
                aria-label="项目名称"
                disabled={!canManage}
                onChange={(event) =>
                  replaceSelected({ ...selected, name: event.target.value })
                }
                value={selected.name}
              /></Field>}
          />
          <Field className="delivery-status-field" label="项目状态"><ChoiceSelect
              aria-label="项目状态"
              compact
              disabled={!canManage}
              onValueChange={(next) =>
                replaceSelected({
                  ...selected,
                  status: next as ProjectHub["status"],
                })
              }
              value={selected.status}
              options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))}
            /></Field>


          <ProjectDeliveryBoard
            currentUsername={currentUsername}
            disabled={saving || !canManage}
            onChange={replaceSelected}
            onRemove={candidate => saveProject(candidate, true)}
            project={selected}
            readOnly={!canManage}
          />
          <ProjectDeliverables
            canManage={canManage}
            canDecide={Boolean(
              canManage && selected && ["pm", "pmo"].includes(selected.accessRole),
            )}
            currentDisplayName={currentDisplayName}
            currentUsername={currentUsername}
            project={selected}
            readOnly={selected.hasDirectAccess === false}
          />

          <footer className="project-hub-footer">
            {selected.ownerUsername.toLowerCase() ===
              currentUsername.toLowerCase() && (
              <Button
                actionId="delivery-delete-project"
                aria-label={`删除项目 ${selected.name}`}
                icon={<Trash2 size={16} strokeWidth={1.8} />}
                disabled={saving}
                onClick={() => { setDeleteError(""); setDeleteTarget(selected); }}
                title="删除项目"
                variant="danger"
              >
                删除项目
              </Button>
            )}
          </footer>
        </main>
      )}
      <DialogPresence>{deleteTarget && <ConfirmDialog
        open
        busy={saving}
        error={deleteError}
        description="项目将移入回收站，可在回收站恢复。"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void deleteProject(deleteTarget)}
        title={`删除“${deleteTarget.name}”？`}
      />}</DialogPresence>
    </div>
  );
}
