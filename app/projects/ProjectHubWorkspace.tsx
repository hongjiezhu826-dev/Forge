"use client";

import { useHydrated } from "../../lib/client/useHydrated";
import { BUSINESS_TIME_ZONE } from "./taskDeadline";
import { ToneProgress } from "../../vendor/tone/ui/progress";
import { DateInput } from "../components/ui/DateInput";
import Link from "next/link";
import { ArrowRight, ChevronDown, FolderKanban, ListFilter, Plus, RotateCcw, Search, Square, Trash2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { ProjectCreateDialog, requestProjectCreation } from "./ProjectCreateDialog";
import { AiSurfaceLifecycle } from "../ai/AiSurfaceLifecycle";
import { DecisionBasisReceipt } from "../ai/DecisionBasisReceipt";
import type { ForgeSkillReceipt } from "../ai/forgeSkillTypes";
import type { AiRunView } from "../../features/ai/runTypes";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useDialogs } from "../components/DialogProvider";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { CardButton } from "../components/ui/CardButton";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { ProjectSaveConflict } from "./projectSaveConflict";
import { Field } from "../components/ui/Field";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { EmptyState } from "../components/ui/EmptyState";
import { OperationsPreviewLink } from "../operations/OperationsPreviewLink";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag } from "../components/ui/StatusTag";
import { Tab, Tabs } from "../components/ui/Tabs";
import { useSiteMotion } from "../components/ui/Motion";
import { transitionContent } from "../../lib/client/contentTransitions";
import { useTransientToast } from "../components/ui/useTransientToast";
import { canAdminEditProject, type UserRole } from "../auth/roles";
import type {
  LedgerItem,
  ProjectAction,
  ProjectAccountOption,
  ProjectForgeSuggestion,
  ProjectHub,
  ProjectOnboardingPath,
  ProjectOnboardingResult,
} from "./projectHubTypes";
import {useProjectAutosave} from './useProjectAutosave';
import { useUnsavedProjectGuard } from "./useUnsavedProjectGuard";
import { mergeProjectSubmission } from "../../lib/projects/mergeProjectSubmission";
import { mergeStakeholderTask } from "../../lib/projects/mergeStakeholderTask";
import { summarizeProjectProgress } from "../../lib/projects/projectProgress";
import { ProjectAccountSelect, projectMemberLabel } from "./ProjectAccountSelect";
import { ProjectExecutionTabs } from "./ProjectExecutionTabs";
import {ProjectLifecycle} from './ProjectLifecycle';
import {filterProjects,lifecycleLabels,type ProjectFilters} from '../../lib/projects/collaboration';
import { ProjectOperatingPanel, projectRisks, riskKinds, riskLabels, type RiskKind } from "./ProjectOperatingPanel";
const ProjectDeliveryBoard = lazy(() => import("./ProjectDeliveryBoard").then((module) => ({ default: module.ProjectDeliveryBoard })));
const ProjectDeliverables = lazy(() => import("./ProjectDeliverables").then((module) => ({ default: module.ProjectDeliverables })));
const ProjectStakeholders = lazy(() => import("./ProjectStakeholders").then((module) => ({ default: module.ProjectStakeholders })));

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const saveStateLabels: Record<Exclude<SaveState, "idle">, string> = {
  dirty: "等待自动保存",
  saving: "正在保存",
  saved: "已自动保存",
  error: "保存失败，可重试",
};

const ledgerTypeLabels: Record<LedgerItem["type"], string> = {
  fact: "事实",
  hypothesis: "假设",
  gap: "缺口",
};

const ledgerStateLabels: Record<LedgerItem["state"], string> = {
  pending: "待确认",
  confirmed: "已确认",
  disputed: "有争议",
};

const actionStatusLabels: Record<ProjectAction["status"], string> = {
  todo: "待开始",
  doing: "进行中",
  done: "已完成",
  blocked: "受阻",
};

type ProjectPage = "management" | "forge";

type InitialWorkspaceState = {
  projects: ProjectHub[];
  selectedId: string;
  saveState: SaveState;
  dirtyProjectIds: Set<string>;
  message: string;
  createDraftOpen: boolean;
};

function initializeWorkspace(input: {
  currentUsername: string;
  initialCreate: "" | "direct" | "draft";
  initialId: string;
  initialProjects: ProjectHub[];
  initialTemplateId: string;
  role: UserRole;
}): InitialWorkspaceState {
  const selectedId = input.initialProjects.some((item) => item.id === input.initialId)
    ? input.initialId
    : input.initialProjects[0]?.id ?? "";
  const state: InitialWorkspaceState = {
    projects: input.initialProjects,
    selectedId,
    saveState: "idle",
    dirtyProjectIds: new Set(),
    message: "",
    createDraftOpen: Boolean(input.initialCreate) && !input.initialTemplateId,
  };
  return state;
}

export function mergeProjectForgeSuggestion(
  current: ProjectHub,
  suggestion: ProjectForgeSuggestion,
): ProjectHub {
  return {
    ...current,
    currentJudgment: current.currentJudgment || suggestion.judgmentDraft,
    majorContradiction: current.majorContradiction || suggestion.majorContradictionDraft,
    managementDecision: current.managementDecision || suggestion.decisionQuestion,
    evidence: [
      ...current.evidence,
      ...suggestion.evidence
        .filter((item) => item.statement.trim() && !current.evidence.some(
          (existing) => existing.statement.trim().toLowerCase() === item.statement.trim().toLowerCase(),
        ))
        .map((item) => ({ ...item, id: crypto.randomUUID(), state: "pending" as const })),
    ],
    actions: [
      ...current.actions,
      ...suggestion.actions
        .filter((item) => item.task.trim() && !current.actions.some(
          (existing) => existing.task.trim().toLowerCase() === item.task.trim().toLowerCase(),
        ))
        .map((item) => ({
          ...item,
          id: crypto.randomUUID(),
          startDate: "",
          milestoneId: "",
          dependsOn: [],
          progress: 0,
          status: "todo" as const,
        })),
    ],
    verification: {
      signal: current.verification.signal || suggestion.verification.signal,
      baseline: current.verification.baseline || suggestion.verification.baseline,
      target: current.verification.target || suggestion.verification.target,
      reviewDate: current.verification.reviewDate || suggestion.verification.reviewDate,
      correction: current.verification.correction || suggestion.verification.correction,
    },
  };
}

export function ProjectHubWorkspace({
  initialNow,
  accountOptions,
  currentDisplayName,
  currentUsername,
  initialCreate,
  initialProjects,
  initialId,
  initialActionId,
  initialStakeholderId = "",
  initialStakeholderView = "",
  initialTemplateId,
  role,
  returnToTrash,
}: {
  initialNow?: Date;
  accountOptions: ProjectAccountOption[];
  currentDisplayName: string;
  currentUsername: string;
  initialCreate: "" | "direct" | "draft";
  initialProjects: ProjectHub[];
  initialId: string;
  initialActionId?: string;
  initialStakeholderId?: string;
  initialStakeholderView?: string;
  initialTemplateId: string;
  role: UserRole;
  returnToTrash?: string;
}) {
  const motion = useSiteMotion();
  const [initialWorkspace] = useState(() => initializeWorkspace({
    currentUsername, initialCreate, initialId, initialProjects, initialTemplateId, role,
  }));
  const [projects, setProjects] = useState(initialWorkspace.projects);
  const [filters,setFilters]=useState<ProjectFilters>({query:'',lifecycle:'active',owner:'',from:'',to:''});
  const [filtersOpen,setFiltersOpen]=useState(false);
  const filterCount = [filters.owner, filters.from, filters.to].filter(Boolean).length;
  const visibleProjects=useMemo(()=>filterProjects(projects,filters),[projects,filters]);
  const projectsRef = useRef(projects);
  useEffect(() => { projectsRef.current = projects; }, [projects]);
  const { confirm } = useDialogs();
  const [indexOpen, setIndexOpen] = useState(false);
  const indexTrigger = useRef<HTMLButtonElement>(null);
  const [inboxDetail, setInboxDetail] = useState<{ kind: RiskKind; scope: "all" | "current" } | null>(null);
  const [requestedTask, setRequestedTask] = useState<ProjectAction | null>(null);
  const [trashCount, setTrashCount] = useState<number | null>(null);
  const [saveConflict, setSaveConflict] = useState<{current:ProjectHub;candidate:ProjectHub} | null>(null);
  const [selectedId, setSelectedId] = useState(initialWorkspace.selectedId);
  const [saving, setSaving] = useState(false);
  const savingRef=useRef(false);
  const [autosavePaused,setAutosavePaused]=useState<Set<string>>(new Set());
  const [saveState, setSaveState] = useState<SaveState>(initialWorkspace.saveState);
  const [dirtyProjectIds, setDirtyProjectIds] = useState(initialWorkspace.dirtyProjectIds);
  const [message, setMessage] = useState(initialWorkspace.message);
  const [createDraftOpen, setCreateDraftOpen] = useState(initialWorkspace.createDraftOpen);
  const [createError, setCreateError] = useState("");
  const [activePage] = useState<ProjectPage>("management");
  const [forgeMode, setForgeMode] = useState<
    "review" | "evidence" | "actions" | "verification"
  >("review");
  const [forgeRequest, setForgeRequest] = useState("");
  const [forgeLoading, setForgeLoading] = useState(false);
  const [forgeError, setForgeError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectHub | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleteImpact, setDeleteImpact] = useState<Record<string, number> | null>(null);
  const [forgeResult, setForgeResult] =
    useState<ProjectForgeSuggestion | null>(null);
  const [forgeSkill, setForgeSkill] = useState<ForgeSkillReceipt | null>(null);
  const [forgeLifecycleRequest, setForgeLifecycleRequest] = useState<unknown>({});
  const [forgeLifecycleStart, setForgeLifecycleStart] = useState(0);
  const [forgeLifecycleCancel, setForgeLifecycleCancel] = useState(0);
  const directCreateStarted = useRef(false);
  const projectWorkspaceRef = useRef<HTMLElement | null>(null);
  const selected =
    projects.find((item) => item.id === selectedId) ?? projects[0] ?? null;
  useUnsavedProjectGuard(dirtyProjectIds.size > 0);
  useEffect(() => {
    let active = true;
    void fetchForgeJson<{recycleItems?: Array<{recycleType: string}>}>('/api/operations?tab=trash', {cache:'no-store'}).then(({response,data}) => {
      if (active && response.ok) setTrashCount((data.recycleItems ?? []).filter(item => item.recycleType === 'project').length);
    }).catch(() => { if (active) setTrashCount(null); });
    return () => { active = false; };
  }, [projects.length]);
  const selectedIsDirty = Boolean(
    selected && dirtyProjectIds.has(selected.id),
  );
  const needsOnboarding = Boolean(
    selected &&
      !selected.onboarding.completed &&
      !selected.currentJudgment.trim(),
  );
  const canManage = Boolean(
    selected &&
      selected.lifecycle !== 'archived' &&
      ["sponsor", "pm", "pmo"].includes(selected.accessRole) &&
      canAdminEditProject(role, selected.accessRole),
  );
  useProjectAutosave({projects,dirtyIds:dirtyProjectIds,pausedIds:autosavePaused,busy:saving,save:saveProject});
  const effectiveSaveState: SaveState = autosavePaused.has(selectedId) ? "error" : saving
    ? "saving"
    : selectedIsDirty
      ? "dirty"
      : saveState;
  useTransientToast(message, effectiveSaveState === "error" ? "error" : effectiveSaveState === "saved" ? "success" : "info", { key: "project-hub-message" });
  useTransientToast(createDraftOpen ? "" : createError, "error", { key: "project-create-error" });
  useTransientToast(forgeError, "error", { key: "project-forge-error" });

  const now = useHydrated() ? undefined : initialNow;
  const workInbox = useMemo(() => projectRisks(projects.filter(project => (project.lifecycle ?? "active") === "active"), now), [projects, now]);
  const currentRisks = useMemo(() => projectRisks(selected ? [selected] : [], now), [selected, now]);
  const riskItems = inboxDetail ? (inboxDetail.scope === "all" ? workInbox : currentRisks)[inboxDetail.kind] : [];

  async function selectProject(project: ProjectHub, source: HTMLElement) {
    const switching = selected?.id !== project.id;
    if (switching && selectedIsDirty) {
      const proceed = await confirm({
        title: "切换项目？",
        description: "当前项目还有未同步的修改。切换后，草稿会保留在本页。",
        confirmLabel: "保留草稿并切换",
        cancelLabel: "继续编辑",
      });
      if (!proceed) return;
    }
    const update = () => {
      if (switching) {
        setSelectedId(project.id);
        setRequestedTask(null);
        setMessage("");
        setSaveState("idle");
      }
      if (indexOpen) {
        setIndexOpen(false);
        indexTrigger.current?.focus();
      }
      if (inboxDetail) {
        setInboxDetail(null);
        requestAnimationFrame(() => projectWorkspaceRef.current?.scrollIntoView({ block: "start" }));
      }
    };
    if (!switching) return update();
    transitionContent({
      kind: "detail", direction: 1, source, title: source.querySelector("b"),
      enabled: motion.enabled && motion.getInputMode() === "pointer", reducedMotion: motion.reducedMotion,
      region: () => projectWorkspaceRef.current,
      targetTitle: () => projectWorkspaceRef.current?.querySelector<HTMLElement>("[data-motion-title]") ?? null,
      update,
    });
  }

  function replaceSelected(
    update: (current: ProjectHub) => ProjectHub,
    markDirty = true,
  ) {
    if (!selected) return;
    setProjects((current) =>
      current.map((item) => (item.id === selected.id ? update(item) : item)),
    );
    if (markDirty) {
      setDirtyProjectIds((current) => new Set(current).add(selected.id));
      setSaveState("dirty");
    }
  }

  const createProject = useCallback(async ({
    templateId = "",
    direct = false,
    name = "",
    brief = "",
  }: {
    templateId?: string;
    direct?: boolean;
    name?: string;
    brief?: string;
  } = {}) => {
    if (role === "visitor") return;
    if(savingRef.current)return;
    savingRef.current=true;
    setSaving(true);
    setSaveState("saving");
    setMessage("");
    setCreateError("");
    try {
      const createdProject = await requestProjectCreation({templateId,direct,name,brief});
      setProjects((current) => [createdProject, ...current]);
      setSelectedId(createdProject.id);
      setIndexOpen(false);
      setCreateDraftOpen(false);
      setSaveState("saved");
      setMessage(templateId ? "项目已从模板建立。" : direct ? "空白项目已建立。" : "项目已建立。");
      window.requestAnimationFrame(() => {
        projectWorkspaceRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
      return createdProject;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "项目创建失败。";
      setCreateError(detail);
      setSaveState("error");
      return null;
    } finally {
      savingRef.current=false;
      setSaving(false);
    }
  }, [role]);

  useEffect(() => {
    if (initialCreate !== "draft") return;
    window.history.replaceState({}, "", "/projects");
  }, [initialCreate]);

  useEffect(() => {
    if (initialCreate !== "direct" || role === "visitor" || directCreateStarted.current) return;
    directCreateStarted.current = true;
    if (initialTemplateId) {
      const frame = window.requestAnimationFrame(() => {
        void createProject({ templateId: initialTemplateId, direct: true }).finally(
          () => window.history.replaceState({}, "", "/projects"),
        );
      });
      return () => window.cancelAnimationFrame(frame);
    }
    window.history.replaceState({}, "", "/projects");
  }, [createProject, initialCreate, initialTemplateId, role]);

  async function saveProject(candidate: ProjectHub | null = selected, propagateError = false) {
    if (!candidate || role === "visitor" || candidate.lifecycle==='archived' || savingRef.current) return false;
    const baseAtSubmission = projectsRef.current.find(item => item.id === candidate.id);
    if (!["sponsor", "pm", "pmo"].includes(candidate.accessRole) || !canAdminEditProject(role, candidate.accessRole)) {
      setMessage("当前项目角色为只读；只有项目发起人、项目负责人或项目办公室可以保存项目。");
      setSaveState("error");
      return false;
    }
    savingRef.current=true;
    setSaving(true);
    setSaveState("saving");
    setMessage("");
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        project?: ProjectHub;
        current?: ProjectHub;
      }>("/api/project-hubs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: candidate.id, expectedVersion: candidate.version, project: candidate }),
      });
      if (!response.ok || !data.project) {
        if (response.status === 409) {
          if (data.current && propagateError) throw new ProjectSaveConflict(data.current.version);
          if (data.current) setSaveConflict({current:data.current,candidate:mergeProjectSubmission(baseAtSubmission,candidate,projectsRef.current.find(item => item.id === candidate.id))});
          throw new Error('项目已被其他成员更新，当前草稿已保留。请核对最新版本后再保存。');
        }
        throw new Error(data.error || "项目保存失败。");
      }
      const editedWhileSaving = projectsRef.current.find(item => item.id === candidate.id) !== baseAtSubmission;
      setProjects((current) => current.map((item) => item.id === data.project!.id
        ? editedWhileSaving ? {...mergeProjectSubmission(baseAtSubmission,data.project!,item), version:data.project!.version, updatedAt:data.project!.updatedAt} : data.project! : item));
      setDirtyProjectIds((current) => {
        const next = new Set(current);
        if (!editedWhileSaving) next.delete(data.project!.id);
        return next;
      });
      setSaveState(editedWhileSaving ? "dirty" : "saved");
      setSaveConflict(null);
      setAutosavePaused(old=>{const next=new Set(old);next.delete(candidate.id);return next;});
      return true;
    } catch (error) {
      setAutosavePaused(old=>new Set(old).add(candidate.id));
      setSaveState("error");
      if(propagateError) throw error;
      setMessage(error instanceof Error ? error.message : "自动保存失败，当前草稿已保留。");
      return false;
    } finally {
      savingRef.current=false;
      setSaving(false);
    }
  }

  async function persistProjectMutation(candidate: ProjectHub) {
    if (!await saveProject(candidate, true)) throw new Error("当前无法保存项目，请检查权限后重试。");
  }

  async function deleteProject(project: ProjectHub) {
    if (role === "visitor" || savingRef.current) return;
    savingRef.current = true;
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
      setDirtyProjectIds(current => {
        const next = new Set(current);
        next.delete(project.id);
        return next;
      });
      setSelectedId(current => current === project.id ? remaining[0]?.id ?? "" : current);
      setMessage("项目已移入回收站。");
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "项目删除失败。");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function openArchiveDialog(project: ProjectHub) {
    setDeleteTarget(project);
    setDeleteError("");
    setDeleteImpact(null);
    const { response, data } = await fetchForgeJson<{ impact?: Record<string, number> }>(
      `/api/project-hubs?impact=${encodeURIComponent(project.id)}`,
    );
    if (response.ok && data.impact) setDeleteImpact(data.impact);
  }

  function addEvidence() {
    replaceSelected((current) => ({
      ...current,
      evidence: [
        ...current.evidence,
        {
          id: crypto.randomUUID(),
          type: "gap",
          state: "pending",
          statement: "",
          source: "",
          nextValidation: "",
        },
      ],
    }));
  }

  function updateEvidence(id: string, patch: Partial<LedgerItem>) {
    replaceSelected((current) => ({
      ...current,
      evidence: current.evidence.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  }

  function addAction() {
    replaceSelected((current) => ({
      ...current,
      actions: [
        ...current.actions,
        {
          id: crypto.randomUUID(),
          task: "",
          owner: "",
          startDate: "",
          dueDate: "",
          milestoneId: "",
          dependsOn: [],
          progress: 0,
          deliverable: "",
          status: "todo",
        },
      ],
    }));
  }

  function updateAction(id: string, patch: Partial<ProjectAction>) {
    replaceSelected((current) => ({
      ...current,
      actions: current.actions.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  }

  function runForge(
    mode: "review" | "evidence" | "actions" | "verification",
  ) {
    if (!selected || forgeLoading) return;
    setForgeMode(mode);
    setForgeError("");
    setForgeResult(null);
    setForgeSkill(null);
    setForgeLifecycleRequest({ mode, project: selected, userMessage: forgeRequest });
    setForgeLifecycleStart((current) => current + 1);
  }

  function applyForgeDraft(suggestion: ProjectForgeSuggestion) {
    replaceSelected((current) => mergeProjectForgeSuggestion(current, suggestion));
    setMessage(
      "FORGE 候选内容已写入项目并等待自动保存，请逐条核对。",
    );
  }

  function handleForgeRun(run: AiRunView) {
    const active = run.status === "queued" || run.status === "running" || run.status === "canceling";
    setForgeLoading(active);
    const output = run.outputSnapshot && typeof run.outputSnapshot === "object"
      ? run.outputSnapshot as { result?: ProjectForgeSuggestion; skill?: ForgeSkillReceipt }
      : {};
    if (!active && output.result) {
      setForgeResult(output.result);
      setForgeSkill(output.skill ?? null);
    }
  }

  async function refreshRestoredProjects() {
    const { response, data } = await fetchForgeJson<{ projects: ProjectHub[]; error?: string }>("/api/project-hubs", { cache: "no-store" });
    if (!response.ok) throw new Error(data.error || "项目已恢复，但项目列表刷新失败，请刷新页面查看。");
    setProjects(current => [...current, ...data.projects.filter(project => !current.some(existing => existing.id === project.id))]);
    setTrashCount(null);
  }

  function applyForgeRun(run: AiRunView) {
    const output = run.outputSnapshot && typeof run.outputSnapshot === "object"
      ? run.outputSnapshot as { result?: ProjectForgeSuggestion; skill?: ForgeSkillReceipt }
      : {};
    if (!output.result) return;
    setForgeResult(output.result);
    setForgeSkill(output.skill ?? null);
    applyForgeDraft(output.result);
    setForgeLoading(false);
  }

  if (role === "visitor") {
    return (
      <section className="project-empty-state">

        <h2>访客不建立长期项目。</h2>
        <p>使用正式账号后，项目进度、证据和行动才能跨会话保存。</p>
        <ButtonLink href="/" icon={<ArrowRight size={16} strokeWidth={1.8} />}>返回首页</ButtonLink>
      </section>
    );
  }

  return (
    <PageShell className="projects-route" title="项目管理"
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">项目管理</span></>}
      actions={<>
        {returnToTrash && <ButtonLink href={returnToTrash}>返回回收站</ButtonLink>}
        <Button className="project-index-trigger" ref={indexTrigger} aria-expanded={indexOpen}
          aria-controls="project-index" onClick={() => setIndexOpen(!indexOpen)} icon={<FolderKanban size={16} />}>
          {indexOpen ? "收起列表" : "切换项目"} <ChevronDown size={15} aria-hidden="true" />
        </Button>
        <Button className="project-create-quick" aria-label="直接新建项目" actionId="project-create-open" disabled={saving} icon={<Plus size={16} />} variant="primary"
          onClick={() => { setCreateError(""); setCreateDraftOpen(true); }}>直接新建项目</Button>
      </>}>
    <div className="project-hub-layout">
      <DialogPresence>{createDraftOpen && <ProjectCreateDialog error={createError} saving={saving}
        onClose={()=>{setCreateDraftOpen(false);setCreateError("");}}
        onSave={(name,brief)=>createProject({direct:true,name,brief})}/>}</DialogPresence>
      <aside className="project-hub-sidebar" id="project-index" data-expanded={indexOpen} aria-label="项目列表">
        <div className="project-hub-sidebar-top">
          <div className="project-sidebar-heading"><b>全部活跃项目</b><OperationsPreviewLink href="/trash" title="项目回收站" tab="trash" onRestore={refreshRestoredProjects} className="ui-button" ><Trash2 size={16} />回收站{trashCount === null ? "" : ` · ${trashCount}`}</OperationsPreviewLink></div>
        </div>
        <section className="project-work-inbox">
          <div className="project-inbox-metrics" role="group" aria-label="全部活跃项目风险">
            {riskKinds.map(kind => {
              const count = workInbox[kind].length;
              const label = riskLabels[kind];
              return (
                <Button key={kind} data-tone={count === 0 ? "neutral" : kind === "unowned" ? "warning" : "danger"}
                  aria-label={`${label} ${count}`} onClick={() => setInboxDetail({ kind, scope: "all" })} variant="secondary">
                  <b>{count}</b><small>{label}</small>
                </Button>
              );
            })}
          </div>
        </section>
        <section className="project-list-filters" aria-label="项目列表筛选">
          <div className="project-list-search">
            <Search aria-hidden="true" size={16} strokeWidth={1.8} />
            <input className="ui-field__control" type="search" aria-label="搜索项目"
              placeholder="项目名称或负责人" value={filters.query}
              onChange={event => setFilters(current => ({ ...current, query: event.target.value }))} />
          </div>
          <ChoiceSelect compact className="ui-field__control" aria-label="项目范围" value={filters.lifecycle}
            onValueChange={next => setFilters(current => ({ ...current, lifecycle: next }))}
            options={[
              { value: "active", label: "活跃项目" },
              { value: "all", label: "全部项目" },
              { value: "paused", label: "暂停" },
              { value: "completed", label: "已完成" },
              { value: "archived", label: "归档区" },
            ]} />
          <Button size="small" variant="secondary" aria-label="负责人 / 更新时间筛选" icon={<ListFilter size={15} />}
            onClick={() => setFiltersOpen(true)}>筛选{filterCount > 0 && ` (${filterCount})`}</Button>
          {(projects.length > 1 || visibleProjects.length === 0) && <small>找到 {visibleProjects.length} 个项目</small>}
        </section>
        <DialogPresence>{filtersOpen && <ModalShell open size="sm" title="筛选项目" className="project-filter-dialog" onClose={()=>setFiltersOpen(false)}
          secondary={<Button onClick={()=>setFilters({query:"",lifecycle:"active",owner:"",from:"",to:""})}>重置</Button>}
          primary={<Button variant="primary" onClick={()=>setFiltersOpen(false)}>完成</Button>}>
          <Field label="负责人"><ChoiceSelect aria-label="负责人" placeholder="全部负责人" value={filters.owner} onValueChange={next=>setFilters(f=>({...f,owner:next}))} options={[{ value: "", label: "全部负责人" }, ...[...new Set(projects.map(p=>p.ownerUsername))].map(u=>({ value: u, label: accountOptions.find(a=>a.username===u)?.displayName||u }))]} /></Field>
          <Field label="更新开始日期"><DateInput type="date" value={filters.from} onValueChange={dateValue => setFilters(f=>({...f,from:dateValue}))}/></Field>
          <Field label="更新结束日期"><DateInput type="date" value={filters.to} onValueChange={dateValue => setFilters(f=>({...f,to:dateValue}))}/></Field>
        </ModalShell>}</DialogPresence>
        {visibleProjects.length === 0 ? (
          <p className="project-sidebar-empty">{projects.length > 0 ? "暂无匹配项目" : "暂无活跃项目"}</p>
        ) : (
          visibleProjects.map((project) => {
            const owner = projectMemberLabel(accountOptions, project.ownerUsername);
            const lifecycle = project.lifecycle ?? "active";
            const { average, completed, total } = summarizeProjectProgress(project.actions);
            return (
            <div
              className="project-list-item"
              key={project.id}
            >
              <CardButton
                actionId={`project-open-${project.id}`}
                aria-pressed={project.id === selected?.id}
                className="project-card-open"
                onClick={event => void selectProject(project, event.currentTarget)}
              >
                <b className="project-card-title" title={project.name}>{project.name}</b>
                <span className="project-card-meta">
                  <small className="project-person"><PersonAvatar name={owner} size="xs" />{owner}</small>
                  <StatusTag status={lifecycle === "active" ? "success" : lifecycle === "paused" ? "warning" : "neutral"}>
                    {lifecycleLabels[lifecycle]}
                  </StatusTag>
                </span>
                {average === null ? <small>暂无任务</small> : <span className="project-card-progress">
                  <span>平均进度 {average}%</span>
                  <span>已完成 {completed}/{total} 项</span>
                  <ToneProgress className="project-average-meter" size="sm" tone="neutral" value={average} ariaLabel="平均任务进度" />
                </span>}
                <small>
                  {dirtyProjectIds.has(project.id)
                    ? "有未保存更改"
                    : `更新于 ${new Date(project.updatedAt).toLocaleDateString("zh-CN", { timeZone: BUSINESS_TIME_ZONE })}`}
                </small>
              </CardButton>
              {project.hasDirectAccess !== false && ["sponsor", "pm", "pmo"].includes(project.accessRole) && canAdminEditProject(role, project.accessRole) && <IconButton
                actionId={`project-archive-${project.id}`}
                className="project-card-delete"
                disabled={saving}
                label={`将项目 ${project.name} 移入回收站`}
                onClick={() => void openArchiveDialog(project)}
                title="移入回收站"
                tooltip="移入回收站"
              >
                <Trash2 aria-hidden="true" size={18} strokeWidth={1.8} />
              </IconButton>}
            </div>
            );
          })
        )}
      </aside>

      {!selected ? (
        <section className="project-empty-state">
          <EmptyState
            icon={<FolderKanban size={28} strokeWidth={1.6} />}
            title="暂无项目"
            action={
              <Button
                disabled={saving}
                icon={<Plus size={16} />}
                variant="primary"
                onClick={() => { setCreateError(""); setCreateDraftOpen(true); }}
              >
                新建项目
              </Button>
            }
          />
        </section>
      ) : (
        <section
          className="project-hub-main"
          id="selected-project-workspace"
          data-motion-scope="project-workspace" data-motion-region="detail" data-motion-detail-target="" data-motion-detail-key={`project:${selected.id}`}
          ref={projectWorkspaceRef}
        >
          {needsOnboarding && activePage === "forge" ? (
            <OnboardingTopbar project={selected} />
          ) : (
            <SectionHeader
              className="project-hub-topbar"
              actions={<ProjectLifecycle
                key={`${selected.id}:${selected.version}:${selected.lifecycle}`}
                project={selected}
                canManage={["sponsor", "pm", "pmo"].includes(selected.accessRole) && canAdminEditProject(role, selected.accessRole)}
                dirty={selectedIsDirty || saving}
                onSaved={fresh => {
                  setProjects(current => current.map(project => project.id === fresh.id ? fresh : project));
                  setFilters(current => ({ ...current, lifecycle: fresh.lifecycle ?? "active" }));
                }}
              />}
              description={(selected.templateSource || effectiveSaveState !== "idle") && <div className="project-hub-meta">
                {selected.templateSource && <OperationsPreviewLink className="project-template-source" href={`/templates?focus=${encodeURIComponent(selected.templateSource.id)}`} title="关联模板" tab="templates" focus={selected.templateSource.id}>查看来源模板</OperationsPreviewLink>}
                {effectiveSaveState !== "idle" && (
                  <StatusTag
                    className={`project-save-state is-${effectiveSaveState}`}
                    id="project-save-state"
                    role="status"
                    status={effectiveSaveState === "error" ? "danger" : effectiveSaveState === "saved" ? "success" : "neutral"}
                  >
                    {saveStateLabels[effectiveSaveState]}
                  </StatusTag>
                )}
              </div>}
              title={<input
                className="ui-field__control"
                aria-label="项目名称"
                data-motion-title=""
                title={selected.name}
                onChange={event => replaceSelected(current => ({ ...current, name: event.target.value }))}
                readOnly={!canManage}
                value={selected.name}
              />}
            />
          )}


          {activePage === "forge" ? (
            needsOnboarding ? (
              <ProjectOnboardingPanel
                disabled={saving}
                key={selected.id}
                onProjectChange={(project) =>
                  setProjects((current) =>
                    current.map((item) =>
                      item.id === project.id ? project : item,
                    ),
                  )
                }
                project={selected}
              />
            ) : (
              <>
                <section className="project-page-intro is-forge">
                  <div>
                    <h2>项目诊断</h2>

                  </div>
                </section>
                <section className="forge-next">
                  <span>下一步</span>
                  <b>
                    {!selected.currentJudgment.trim()
                      ? "请回答：哪个业务结果没有达到预期？你目前认为最可能的原因是什么？"
                      : !selected.evidence.some((item) => item.state === "confirmed")
                        ? `请为“${selected.currentJudgment.slice(0, 48)}”补一条可回查的事实：来源在哪里，它支持还是推翻这个判断？`
                        : !selected.actions.some((item) => item.task.trim())
                          ? "如果当前判断成立，本周最小可执行动作是什么？由谁做，留下什么可检查的交付物？"
                          : !selected.verification.reviewDate
                            ? "这个动作有效时，哪个指标或行为会发生什么变化？最晚哪天复盘？"
                            : `请在 ${selected.verification.reviewDate} 回填实际变化；没有变化时，按纠偏条件调整或停止。`}
                  </b>
                </section>

          <section className="project-forge-partner project-forge-partner-compact">
            <SectionHeader
              actions={forgeLoading ? (
                <Button
                  actionId="project-forge-stop"
                  icon={<Square size={15} strokeWidth={1.8} />}
                  onClick={() => setForgeLifecycleCancel((current) => current + 1)}
                  variant="secondary"
                >
                  停止
                </Button>
              ) : undefined}
              title="项目分析"
            />
            <AiSurfaceLifecycle
              applyTarget={{
                beforeSnapshot: selected,
                targetId: selected.id,
                targetType: "project-partner-draft",
                targetVersionBefore: selected.version,
              }}
              cancelSignal={forgeLifecycleCancel}
              endpoint="/api/project-hubs/forge"
              hidePreflight
              launchLabel="开始项目共创"
              onResult={applyForgeRun}
              onBusyChange={setForgeLoading}
              onRunChange={handleForgeRun}
              preflight={{
                ready: canManage,
                reason: "当前账号没有编辑这个项目的权限。",
              }}
              request={forgeLifecycleRequest}
              startSignal={forgeLifecycleStart}
              surface="project-partner"
            />
            <ActionBar className="forge-partner-primary" label="FORGE 推荐操作">
              <Button
                actionId="project-forge-recommended"
                disabled={forgeLoading}
                onClick={() => runForge("review")}
                variant="primary"
              >
                分析下一步
              </Button>
            </ActionBar>
            <details className="forge-partner-advanced">
              <summary>选择分析内容</summary>
              <Tabs
                className="forge-partner-actions"
                label="FORGE 共创模式"
                onValueChange={(value) => runForge(value as "review" | "evidence" | "actions" | "verification")}
                value={forgeMode}
              >
                {[
                  ["review", "复核判断"],
                  ["evidence", "查找证据"],
                  ["actions", "制定行动"],
                  ["verification", "设计验证"],
                ].map(([mode, title]) => (
                  <Tab
                    actionId={`project-forge-mode-${mode}`}
                    disabled={forgeLoading}
                    key={mode}
                    value={mode}
                  >
                    <b>{title}</b>
                  </Tab>
                ))}
              </Tabs>
            </details>
            <div className="forge-partner-request">
              <Field label="补充项目背景">
                <textarea
                onChange={(event) => setForgeRequest(event.target.value)}
                placeholder="也可以补充你卡住的地方，例如：我不确定销量下滑是不是激励问题，请先挑战这个归因。"
                rows={3}
                value={forgeRequest}
              /></Field>
              <Button
                actionId="project-forge-continue"
                disabled={forgeLoading || forgeRequest.trim().length < 2}
                loading={forgeLoading}
                onClick={() => runForge(forgeMode)}
                variant="primary"
              >
                带着这个补充继续
              </Button>
            </div>
            {forgeLoading && (
              <div className="forge-partner-loading" role="status">
                <i><span /></i>
                <p>
                  正在分析项目…
                </p>
              </div>
            )}
            {forgeResult && (
              <div className="forge-partner-result" data-motion-region="tab">
                <div className="forge-result-summary">
                  <span>FORGE 发现</span>
                  <h3>{forgeResult.diagnosis}</h3>
                  <p>{forgeResult.concretePrompt}</p>
                </div>
                {forgeResult.questions.length > 0 && (
                  <ol>
                    {forgeResult.questions.map((question) => (
                      <li key={question}>{question}</li>
                    ))}
                  </ol>
                )}
                <div className="forge-result-counts">
                  <span>{forgeResult.evidence.length} 条证据候选</span>
                  <span>{forgeResult.actions.length} 项行动候选</span>
                  <span>
                    {forgeResult.verification.signal ? "已设计验证" : "验证待补"}
                  </span>
                </div>
                {forgeSkill && (
                  <DecisionBasisReceipt
                    basis={{
                      conclusion: forgeResult.diagnosis,
                      confirmedFacts: selected.evidence
                        .filter((item) => item.state === "confirmed")
                        .map((item) => item.statement),
                      professionalRules: [forgeResult.concretePrompt],
                      assumptions: forgeResult.evidence
                        .filter((item) => item.type === "hypothesis")
                        .map((item) => item.statement),
                      unknowns: forgeResult.evidence
                        .filter((item) => item.type === "gap")
                        .map((item) => item.nextValidation || item.statement),
                      changeConditions: forgeResult.questions,
                      confidence: selected.evidence.some(
                        (item) => item.state === "confirmed",
                      )
                        ? "medium"
                        : "low",
                    }}
                    compact
                    qaContext={{ project: selected, suggestion: forgeResult }}
                    receipt={forgeSkill}
                  />
                )}
              </div>
            )}
          </section>

          <section className="project-forge-grid">
            <ProjectSection title="当前判断">
              <Field label="现在怎么判断">
                <textarea
                  onChange={(event) =>
                    replaceSelected((current) => ({
                      ...current,
                      currentJudgment: event.target.value,
                    }))
                  }
                  rows={4}
                  value={selected.currentJudgment}
                />
              </Field>
              <Field label="主要矛盾">
                <textarea
                  onChange={(event) =>
                    replaceSelected((current) => ({
                      ...current,
                      majorContradiction: event.target.value,
                    }))
                  }
                  rows={3}
                  value={selected.majorContradiction}
                />
              </Field>
              <Field label="需要作出的管理决定">
                <textarea
                  onChange={(event) =>
                    replaceSelected((current) => ({
                      ...current,
                      managementDecision: event.target.value,
                    }))
                  }
                  rows={3}
                  value={selected.managementDecision}
                />
              </Field>
            </ProjectSection>

            <ProjectSection
              action={<Button actionId="project-add-evidence" icon={<Plus size={15} strokeWidth={1.8} />} onClick={addEvidence} size="small">添加一条</Button>}


              title="证据账本"
            >
              {selected.evidence.length === 0 ? (
                <p className="project-section-empty">
                  暂无证据
                </p>
              ) : (
                <div className="ledger-list">
                  {selected.evidence.map((item) => (
                    <article key={item.id}>
                      <div className="ledger-controls">
                        <Field label="证据类型"><ChoiceSelect
                          aria-label="证据类型"
                          onValueChange={(next) =>
                            updateEvidence(item.id, {
                              type: next as LedgerItem["type"],
                            })
                          }
                          value={item.type}
                          options={Object.entries(ledgerTypeLabels).map(([value, label]) => ({ value, label }))}
                        /></Field>
                        <Field label="核验状态"><ChoiceSelect
                          aria-label="核验状态"
                          onValueChange={(next) =>
                            updateEvidence(item.id, {
                              state: next as LedgerItem["state"],
                            })
                          }
                          value={item.state}
                          options={Object.entries(ledgerStateLabels).map(([value, label]) => ({ value, label }))}
                        /></Field>
                        <IconButton
                          actionId={`project-delete-evidence-${item.id}`}
                          label="删除证据"
                          onClick={() =>
                            replaceSelected((current) => ({
                              ...current,
                              evidence: current.evidence.filter(
                                (entry) => entry.id !== item.id,
                              ),
                            }))
                          }
                          tone="danger"
                        >
                          <Trash2 size={16} strokeWidth={1.8} />
                        </IconButton>
                      </div>
                      <Field label="证据内容"><textarea
                        aria-label="证据内容"
                        onChange={(event) =>
                          updateEvidence(item.id, { statement: event.target.value })
                        }
                        placeholder="这条事实、假设或缺口是什么？"
                        rows={2}
                        value={item.statement}
                      /></Field>
                      <div className="ledger-detail">
                        <Field label="来源定位"><input
                          onChange={(event) =>
                            updateEvidence(item.id, { source: event.target.value })
                          }
                          placeholder="来源或原文定位"
                          value={item.source}
                        /></Field>
                        <Field label="验证动作"><input
                          onChange={(event) =>
                            updateEvidence(item.id, {
                              nextValidation: event.target.value,
                            })
                          }
                          placeholder="下一步如何验证"
                          value={item.nextValidation}
                        /></Field>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </ProjectSection>

            <ProjectSection
              action={<Button actionId="project-add-action" icon={<Plus size={15} strokeWidth={1.8} />} onClick={addAction} size="small">添加行动</Button>}


              title="本周行动"
            >
              {selected.actions.length === 0 ? (
                <p className="project-section-empty">
                  暂无行动
                </p>
              ) : (
                <div className="action-list">
                  {selected.actions.map((item) => (
                    <article key={item.id}>
                      <Field label="本周任务"><input
                        className="action-task"
                        onChange={(event) =>
                          updateAction(item.id, { task: event.target.value })
                        }
                        placeholder="本周必须完成什么"
                        value={item.task}
                      /></Field>
                      <div>
                        <Field label="责任人"><ProjectAccountSelect
                          accounts={accountOptions}
                          ariaLabel={`选择“${item.task || "本周行动"}”的责任人`}
                          onChange={(username) =>
                            updateAction(item.id, { owner: username })
                          }
                          value={item.owner}
                        /></Field>
                        <Field label="截止日期"><DateInput
                          onValueChange={dateValue => updateAction(item.id, { dueDate: dateValue })}
                          type="date"
                          value={item.dueDate}
                        /></Field>
                        <Field label="行动状态"><ChoiceSelect
                          aria-label="行动状态"
                          onValueChange={(next) =>
                            updateAction(item.id, {
                              status: next as ProjectAction["status"],
                            })
                          }
                          value={item.status}
                          options={Object.entries(actionStatusLabels).map(([value, label]) => ({ value, label }))}
                        /></Field>
                      </div>
                      <Field label="可检查的交付物"><input
                        onChange={(event) =>
                          updateAction(item.id, { deliverable: event.target.value })
                        }
                        placeholder="可检查的交付物"
                        value={item.deliverable}
                      /></Field>
                    </article>
                  ))}
                </div>
              )}
            </ProjectSection>

            <ProjectSection title="运行验证">
              <div className="verification-grid">
                <Field label="验证信号">
                  <input
                    onChange={(event) =>
                      replaceSelected((current) => ({
                        ...current,
                        verification: {
                          ...current.verification,
                          signal: event.target.value,
                        },
                      }))
                    }
                    placeholder="出现什么变化才算有效"
                    value={selected.verification.signal}
                  />
                </Field>
                <Field label="基线">
                  <input
                    onChange={(event) =>
                      replaceSelected((current) => ({
                        ...current,
                        verification: {
                          ...current.verification,
                          baseline: event.target.value,
                        },
                      }))
                    }
                    value={selected.verification.baseline}
                  />
                </Field>
                <Field label="目标">
                  <input
                    onChange={(event) =>
                      replaceSelected((current) => ({
                        ...current,
                        verification: {
                          ...current.verification,
                          target: event.target.value,
                        },
                      }))
                    }
                    value={selected.verification.target}
                  />
                </Field>
                <Field label="复盘日期">
                  <DateInput
                    onValueChange={dateValue => replaceSelected((current) => ({
                        ...current,
                        verification: {
                          ...current.verification,
                          reviewDate: dateValue,
                        },
                      }))}
                    type="date"
                    value={selected.verification.reviewDate}
                  />
                </Field>
                <Field className="verification-correction" label="无效时如何纠偏或停止">
                  <textarea
                    onChange={(event) =>
                      replaceSelected((current) => ({
                        ...current,
                        verification: {
                          ...current.verification,
                          correction: event.target.value,
                        },
                      }))
                    }
                    rows={3}
                    value={selected.verification.correction}
                  />
                </Field>
              </div>
            </ProjectSection>
          </section>

              </>
            )
          ) : (
            <>
              <ProjectOperatingPanel key={`risks-${selected.id}`} project={selected} risks={currentRisks} now={now}
                onTask={setRequestedTask}
                onInspect={kind => setInboxDetail({ kind, scope: "current" })} />
              <ProjectExecutionTabs
                key={selected.id}
                showPlan={Boolean(requestedTask)}
                initialValue={selected.id === initialId && !initialActionId && (initialStakeholderId || initialStakeholderView) ? "stakeholders" : "plan"}
                planning={<>
            <div className="project-unified-delivery-body">
            <Suspense fallback={<div className="project-panel-loading">正在载入排期…</div>}><ProjectDeliveryBoard
              initialNow={initialNow}
              initialActionId={selected.id === initialId ? initialActionId : undefined}
              requestedTask={requestedTask}
              onTaskShown={() => setRequestedTask(null)}
              accountOptions={accountOptions}
              currentUsername={currentUsername}
              disabled={!canManage}
              disabledReason={!canManage ? "当前角色为只读；只有项目发起人、项目负责人或项目办公室可以修改排期和分发项目。" : saving ? "项目正在保存，请稍候。" : ""}
              key={selected.id}
              onChange={(project) => replaceSelected(() => project)}
              onImport={persistProjectMutation}
              onRemove={persistProjectMutation}
              meetingActionsDisabled={selectedIsDirty || saving}
              onMeetingActionsApplied={async () => {
                const projectId = selected.id;
                const beforeRefresh = projectsRef.current.find(item => item.id === projectId);
                const { response, data } = await fetchForgeJson<{ projects?: ProjectHub[] }>('/api/project-hubs', { cache: 'no-store' });
                const fresh = data.projects?.find(item => item.id === projectId);
                if (!response.ok || !fresh) throw new Error('任务已保存，项目刷新未完成，请稍后刷新页面。');
                setProjects(current => current.map(item => item.id === projectId
                  ? item === beforeRefresh ? fresh : { ...mergeProjectSubmission(beforeRefresh, fresh, item), version: fresh.version, updatedAt: fresh.updatedAt }
                  : item));
              }}
              project={selected}
              readOnly={!canManage}
            /></Suspense>
            </div>
                </>}
                deliverables={<Suspense fallback={<div className="project-panel-loading">正在载入交付物…</div>}><ProjectDeliverables
              accountOptions={accountOptions}
              embedded
              canDecide={canManage}
              canManage={canManage}
              currentDisplayName={currentDisplayName}
              currentUsername={currentUsername}
              project={selected}
              readOnly={selected.hasDirectAccess === false || selected.lifecycle==='archived'}
            /></Suspense>}
                stakeholders={active => <Suspense fallback={<div className="project-panel-loading">正在载入干系人…</div>}><ProjectStakeholders
              embedded
              active={active}
              key={selected.id}
              project={selected}
              currentUsername={currentUsername}
              accountOptions={accountOptions}
              canManage={canManage}
              initialStakeholderId={selected.id===initialId?initialStakeholderId:""}
              initialStakeholderView={selected.id===initialId?initialStakeholderView:""}
              onTaskCreated={result=>setProjects(current=>current.map(item=>mergeStakeholderTask(item,result)))}
              onProjectConflict={()=>{const projectId=selected.id;void fetchForgeJson<{projects:ProjectHub[];error?:string}>("/api/project-hubs").then(({response,data})=>{if(!response.ok)throw new Error(data.error||'无法读取项目版本。');const current=data.projects.find(item=>item.id===projectId),candidate=projectsRef.current.find(item=>item.id===projectId);if(current&&candidate)setSaveConflict({current,candidate});else throw new Error('项目已不可访问，请刷新项目列表。');}).catch(reason=>setMessage(reason instanceof Error?reason.message:'无法读取项目版本。'));}}
            /></Suspense>}
              />
            </>
          )}
        </section>
      )}
      <DialogPresence>{saveConflict !== null && <ModalShell ariaLabel="项目版本冲突" title="项目已有新版本" size="md" open busy={saving} onClose={() => setSaveConflict(null)}
        danger={<Button variant="danger" disabled={saving} onClick={()=>{const fresh=saveConflict.current;setProjects(current=>current.map(item=>item.id===fresh.id?fresh:item));setDirtyProjectIds(current=>{const next=new Set(current);next.delete(fresh.id);return next;});setAutosavePaused(old=>{const next=new Set(old);next.delete(fresh.id);return next;});setSaveConflict(null);}}>放弃草稿，载入服务器版本</Button>}
        secondary={<Button disabled={saving} onClick={() => setSaveConflict(null)}>暂不保存，保留草稿</Button>}
        primary={<Button loading={saving} variant="primary" onClick={() => void saveProject({...saveConflict.candidate,version:saveConflict.current.version})}>按当前草稿重试保存</Button>}
      >
        <p>“{saveConflict?.current.name}”已更新。当前草稿仍然保留。重试保存会用你的草稿覆盖该版本的项目内容，请先确认其他成员的修改是否需要保留。</p>
      </ModalShell>}</DialogPresence>
      <DialogPresence>{inboxDetail && <ModalShell title={`${inboxDetail.scope === "all" ? "全部活跃项目" : "当前项目"} · ${riskLabels[inboxDetail.kind]}`} className="project-inbox-detail" size="md" open closeLabel="关闭明细" onClose={() => setInboxDetail(null)}>
        {riskItems.map(({ project, action }) => <div className="project-inbox-detail-row" key={`${project.id}:${action.id}`}>
          <div><strong>{action.task || "未命名任务"}</strong><p>{project.name} · 负责人 {action.owner.trim() ? projectMemberLabel(accountOptions, action.owner) : "未分配"} · {action.dueDate ? "截止 " + action.dueDate : "未设截止日"}</p></div>
          {inboxDetail.scope === "current"
            ? <Button onClick={() => { setInboxDetail(null); setRequestedTask(action); }}>查看任务</Button>
            : <Button onClick={event => void selectProject(project, event.currentTarget)}>查看项目</Button>}
        </div>)}
        {!riskItems.length && <p>暂无符合条件的任务。</p>}
      </ModalShell>}</DialogPresence>
      {selectedIsDirty && canManage && autosavePaused.has(selectedId) && <section className="project-unsaved-bar" aria-label="自动保存异常">
        <span>{selected?.name} · 自动保存暂停，草稿仍保留在本页</span>
        <Button disabled={saving} onClick={() => {if(selected)void saveProject(selected);}}>重试同步</Button>
      </section>}
      <DialogPresence>{deleteTarget && <ConfirmDialog
        open
        confirmLabel="确认移入"
        busy={saving}
        error={deleteError}
        description={deleteImpact ? `移入回收站后可在回收站恢复或彻底删除（含 ${deleteImpact.tasks || 0} 项任务、${deleteImpact.cycles || 0} 个周期、${deleteImpact.deliverables || 0} 份交付物、${deleteImpact.files || 0} 份资料）。` : "移入回收站后可在回收站恢复或彻底删除。"}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void deleteProject(deleteTarget)}
        title={`将“${deleteTarget.name}”移入回收站？`}
      />}</DialogPresence>
    </div>
    </PageShell>
  );
}

const onboardingStepLabels = [
  "说清问题",
  "核对事实",
  "形成判断",
  "建立项目",
];

function onboardingStep(project: ProjectHub) {
  if (!project.onboarding.path) return 0;
  if (!project.onboarding.turns.some((turn) => turn.role === "user")) return 0;
  if (
    !project.onboarding.organized.some(
      (item) => item.type === "fact" && item.state === "confirmed",
    )
  ) {
    return 1;
  }
  if (
    !project.onboarding.readyForDraft ||
    !project.onboarding.draft.currentJudgment.trim()
  ) {
    return 2;
  }
  return 3;
}

function OnboardingTopbar({ project }: { project: ProjectHub }) {
  const activeStep = onboardingStep(project);
  return (
    <header className="project-onboarding-topbar">
      <div>

        <b>项目锻造 · 第 {activeStep + 1} 步</b>
      </div>
      <ol aria-label="项目引导进度">
        {onboardingStepLabels.map((label, index) => (
          <li
            className={
              index < activeStep
                ? "completed"
                : index === activeStep
                  ? "active"
                  : ""
            }
            key={label}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <b>{label}</b>
          </li>
        ))}
      </ol>
    </header>
  );
}

const onboardingEntries: Array<{
  path: Exclude<ProjectOnboardingPath, "">;
  code: string;
  title: string;
  question: string;
}> = [
  {
    path: "unclear",
    code: "01",
    title: "我有一个问题，但还没想清楚",
    question: "先不急着找原因：原来希望得到什么结果？现在实际发生了什么？",
  },
  {
    path: "challenge",
    code: "02",
    title: "我已经有初步判断，想让 FORGE 挑战",
    question: "请用一句话写下你的初步判断，以及你最担心它哪里可能错。",
  },
  {
    path: "execute",
    code: "03",
    title: "我已经决定怎么做，需要推进和验证",
    question: "你已经决定做什么？希望在什么时间看到什么具体变化？",
  },
];

function ProjectOnboardingPanel({
  project,
  disabled,
  onProjectChange,
}: {
  project: ProjectHub;
  disabled: boolean;
  onProjectChange: (project: ProjectHub) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useTransientToast(error, "error", { key: `project-onboarding-${project.id}-error` });
  const [lifecycleRequest, setLifecycleRequest] = useState<unknown>({});
  const [lifecycleStart, setLifecycleStart] = useState(0);
  const [lifecycleCancel, setLifecycleCancel] = useState(0);
  const lastForgeTurn = [...project.onboarding.turns]
    .reverse()
    .find((turn) => turn.role === "forge");
  const currentForgeContent =
    lastForgeTurn?.content ??
    onboardingEntries.find((entry) => entry.path === project.onboarding.path)
      ?.question ??
    "";
  const contentBreak = currentForgeContent.lastIndexOf("\n\n");
  const currentReply =
    contentBreak > -1 ? currentForgeContent.slice(0, contentBreak) : "";
  const currentQuestion =
    contentBreak > -1
      ? currentForgeContent.slice(contentBreak + 2)
      : currentForgeContent;
  const previousTurns = lastForgeTurn
    ? project.onboarding.turns.filter((turn) => turn.id !== lastForgeTurn.id)
    : project.onboarding.turns;
  const hasConfirmedFact = project.onboarding.organized.some(
    (item) => item.type === "fact" && item.state === "confirmed",
  );
  const draftGaps = [
    !project.onboarding.turns.some((turn) => turn.role === "user")
      ? "回答当前问题"
      : "",
    !hasConfirmedFact ? "确认至少一条现实事实" : "",
    !project.onboarding.draft.currentJudgment.trim()
      ? "形成一版候选判断"
      : "",
    !project.onboarding.readyForDraft ? "完成本轮关键追问" : "",
  ].filter(Boolean);
  const canFormDraft =
    project.onboarding.readyForDraft &&
    Boolean(project.onboarding.draft.currentJudgment.trim()) &&
    hasConfirmedFact;

  async function persist(next: ProjectHub) {
    onProjectChange(next);
    const { response, data } = await fetchForgeJson<{
      error?: string;
      project?: ProjectHub;
      current?: ProjectHub;
    }>("/api/project-hubs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: next.id, expectedVersion: next.version, project: next }),
    });
    if (!response.ok || !data.project) {
      if (response.status === 409 && data.current) onProjectChange(data.current);
      throw new Error(data.error || "这一步没有保存成功，请重试。");
    }
    onProjectChange(data.project);
    return data.project;
  }

  async function choosePath(path: Exclude<ProjectOnboardingPath, "">) {
    const entry = onboardingEntries.find((item) => item.path === path);
    if (!entry || loading) return;
    setError("");
    const next: ProjectHub = {
      ...project,
      onboarding: {
        path,
        turns: [{
          id: crypto.randomUUID(),
          role: "forge",
          content: entry.question,
          createdAt: new Date().toISOString(),
        }],
        organized: [],
        readyForDraft: false,
        draft: {
          name: "",
          currentJudgment: "",
          majorContradiction: "",
          managementDecision: "",
        },
        completed: false,
      },
    };
    try {
      await persist(next);
    } catch (persistError) {
      setError(
        persistError instanceof Error
          ? persistError.message
          : "这一步没有保存成功，请重试。",
      );
    }
  }

  function continueConversation() {
    if (answer.trim().length < 2 || loading) return;
    setError("");
    const userAnswer = answer.trim();
    const withAnswer: ProjectHub = {
      ...project,
      onboarding: {
        ...project.onboarding,
        turns: [
          ...project.onboarding.turns,
          {
            id: crypto.randomUUID(),
            role: "user",
            content: userAnswer,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    };
    setLifecycleRequest({
      mode: "onboarding",
      project: withAnswer,
      userMessage: userAnswer,
    });
    setLifecycleStart((current) => current + 1);
  }

  function handleOnboardingRun(run: AiRunView) {
    setLoading(run.status === "queued" || run.status === "running" || run.status === "canceling");
  }

  async function applyOnboardingRun(run: AiRunView) {
    const inputSnapshot = run.inputSnapshot && typeof run.inputSnapshot === "object"
      ? run.inputSnapshot as { payload?: { project?: ProjectHub; userMessage?: string } }
      : {};
    const output = run.outputSnapshot && typeof run.outputSnapshot === "object"
      ? run.outputSnapshot as { onboardingResult?: ProjectOnboardingResult }
      : {};
    const localRequest = lifecycleRequest && typeof lifecycleRequest === "object"
      ? lifecycleRequest as { project?: ProjectHub; userMessage?: string }
      : {};
    const withAnswer = inputSnapshot.payload?.project ?? localRequest.project;
    const result = output.onboardingResult;
    if (!withAnswer || !result) return;
    try {
      const existingStatements = new Set(
        withAnswer.onboarding.organized.map((item) =>
          item.statement.trim().toLowerCase(),
        ),
      );
      const newOrganized = result.organized
        .filter(
          (item) =>
            item.statement.trim() &&
            !existingStatements.has(item.statement.trim().toLowerCase()),
        )
        .map((item) => ({
          ...item,
          id: crypto.randomUUID(),
          state: "pending" as const,
        }));
      const next: ProjectHub = {
        ...withAnswer,
        onboarding: {
          ...withAnswer.onboarding,
          turns: [
            ...withAnswer.onboarding.turns,
            {
              id: crypto.randomUUID(),
              role: "forge",
              content: `${result.reply}\n\n${result.nextQuestion}`,
              createdAt: new Date().toISOString(),
            },
          ],
          organized: [
            ...withAnswer.onboarding.organized,
            ...newOrganized,
          ],
          readyForDraft: result.readyForDraft,
          draft: result.projectDraft,
        },
      };
      await persist(next);
      setAnswer("");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "FORGE 的结果已保留，但项目草稿暂时没有保存成功。",
      );
    } finally {
      setLoading(false);
    }
  }

  async function setOrganizedState(id: string, state: LedgerItem["state"]) {
    const next: ProjectHub = {
      ...project,
      onboarding: {
        ...project.onboarding,
        organized: project.onboarding.organized.map((item) =>
          item.id === id ? { ...item, state } : item,
        ),
      },
    };
    try {
      await persist(next);
    } catch (persistError) {
      setError(
        persistError instanceof Error
          ? persistError.message
          : "确认状态没有保存成功。",
      );
    }
  }

  async function formProjectDraft() {
    const draft = project.onboarding.draft;
    if (!canFormDraft || loading) return;
    setLoading(true);
    setError("");
    const acceptedEvidence = project.onboarding.organized
      .filter((item) => item.state === "confirmed")
      .map((item) =>
        item.type === "fact" ? item : { ...item, state: "pending" as const },
      );
    const next: ProjectHub = {
      ...project,
      name:
        project.name === "未命名锻造项目" && draft.name
          ? draft.name
          : project.name,
      currentJudgment: draft.currentJudgment,
      majorContradiction: draft.majorContradiction,
      managementDecision: draft.managementDecision,
      evidence: [
        ...project.evidence,
        ...acceptedEvidence.filter(
          (candidate) =>
            !project.evidence.some(
              (existing) =>
                existing.statement.trim().toLowerCase() ===
                candidate.statement.trim().toLowerCase(),
            ),
        ),
      ],
      onboarding: {
        ...project.onboarding,
        completed: true,
      },
    };
    try {
      await persist(next);
    } catch (persistError) {
      setError(
        persistError instanceof Error
          ? persistError.message
          : "项目草稿没有保存成功。",
      );
    } finally {
      setLoading(false);
    }
  }

  if (!project.onboarding.path) {
    return (
      <section className="project-onboarding">
        <div className="project-onboarding-intro">

          <h1>选择项目起点</h1>

        </div>
        <div className="project-onboarding-entries">
          {onboardingEntries.map((entry) => (
            <CardButton
              actionId={`project-onboarding-path-${entry.path}`}
              disabled={disabled}
              key={entry.path}
              onClick={() => choosePath(entry.path)}
            >
              <span>{entry.code}</span>
              <b>{entry.title}</b>

              <i>→</i>
            </CardButton>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="project-onboarding project-onboarding-conversation">
      <header>
        <div>

          <h1>梳理项目</h1>
        </div>
        <Button
          actionId="project-onboarding-restart"
          disabled={loading}
          icon={<RotateCcw size={16} strokeWidth={1.8} />}
          onClick={() =>
            choosePath(project.onboarding.path as Exclude<ProjectOnboardingPath, "">)
          }
        >
          重新开始
        </Button>
      </header>

      <div className="onboarding-dialogue">
        {previousTurns.length > 1 && (
          <details className="onboarding-history">
            <summary>查看前面的问答（{previousTurns.length} 条）</summary>
            <div>
              {previousTurns.map((turn) => (
                <article className={`role-${turn.role}`} key={turn.id}>
                  <span>{turn.role === "forge" ? "FORGE" : "你"}</span>
                  <p>{turn.content}</p>
                </article>
              ))}
            </div>
          </details>
        )}
        <div className="onboarding-question">
          <span>当前问题</span>
          {currentReply && <p>{currentReply}</p>}
          <h2>{currentQuestion}</h2>
        </div>
      </div>

      <AiSurfaceLifecycle
        applyTarget={{
          beforeSnapshot: project,
          targetId: project.id,
          targetType: "project-partner-draft",
          targetVersionBefore: project.version,
        }}
        cancelSignal={lifecycleCancel}
        endpoint="/api/project-hubs/forge"
        hidePreflight
        launchLabel="回答并继续"
        onResult={(run) => { void applyOnboardingRun(run); }}
        onBusyChange={setLoading}
        onRunChange={handleOnboardingRun}
        preflight={{
          ready: !disabled && answer.trim().length >= 2,
          reason: disabled ? "当前账号没有编辑这个项目的权限。" : "请先回答当前问题。",
        }}
        request={lifecycleRequest}
        startSignal={lifecycleStart}
        surface="project-partner"
      />

      <div className="onboarding-answer onboarding-composer">
        <Field label="继续回答当前问题">
          <textarea
          autoFocus
          id="project-onboarding-answer"
          onChange={(event) => setAnswer(event.target.value)}
          placeholder="不需要完整，也不需要使用专业术语。先写你确定知道的。"
          rows={3}
          value={answer}
        /></Field>
        <div>
          {loading ? (
            <Button
              actionId="project-onboarding-stop"
              className="onboarding-stop"
              icon={<Square size={15} strokeWidth={1.8} />}
              onClick={() => setLifecycleCancel((current) => current + 1)}
            >
              停止本轮
            </Button>
          ) : (
            <Button
              actionId="project-onboarding-continue"
              disabled={answer.trim().length < 2}
              icon={<ArrowRight size={16} strokeWidth={1.8} />}
              onClick={continueConversation}
              variant="primary"
            >
              回答并继续
            </Button>
          )}
        </div>
        {loading && (
          <div className="onboarding-loading" role="status">
            <i><span /></i>
            <p>正在整理本轮回答…</p>
          </div>
        )}
      </div>

      {project.onboarding.organized.length > 0 && (
        <section className="onboarding-organized">
          <header>
            <div>

              <h2>本轮项目笔记</h2>
            </div>
          </header>
          <div>
            {project.onboarding.organized.map((item) => (
              <article className={`state-${item.state}`} key={item.id}>
                <span>{ledgerTypeLabels[item.type]}</span>
                <p>{item.statement}</p>
                <div>
                  <Button
                    actionId={`project-onboarding-confirm-${item.id}`}
                    aria-pressed={item.state === "confirmed"}
                    onClick={() => setOrganizedState(item.id, "confirmed")}
                    size="small"
                    variant={item.state === "confirmed" ? "primary" : "secondary"}
                  >
                    {item.type === "fact"
                      ? "确认属实"
                      : item.type === "hypothesis"
                        ? "纳入验证"
                        : "安排补证"}
                  </Button>
                  <Button
                    actionId={`project-onboarding-dispute-${item.id}`}
                    aria-pressed={item.state === "disputed"}
                    onClick={() => setOrganizedState(item.id, "disputed")}
                    size="small"
                    variant={item.state === "disputed" ? "primary" : "secondary"}
                  >
                    {item.type === "fact"
                      ? "不准确"
                      : item.type === "hypothesis"
                        ? "暂不考虑"
                        : "暂时忽略"}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <footer className="onboarding-draft-footer">
        <div>

          <b>
            {canFormDraft
              ? "信息已经足够形成第一版项目草稿。"
              : "形成草稿前，还需要完成："}
          </b>
          {draftGaps.length > 0 && (
            <ul aria-label="形成项目草稿前的缺口">
              {draftGaps.map((gap) => <li key={gap}>{gap}</li>)}
            </ul>
          )}
        </div>
        <Button
          actionId="project-onboarding-form-draft"
          disabled={loading || !canFormDraft}
          icon={<ArrowRight size={16} strokeWidth={1.8} />}
          loading={loading}
          onClick={formProjectDraft}
          variant="primary"
        >
          形成项目草稿
        </Button>
      </footer>
    </section>
  );
}

function ProjectSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="project-forge-section">
      <SectionHeader actions={action} title={title} />
      <div className="project-forge-section-body">{children}</div>
    </section>
  );
}
