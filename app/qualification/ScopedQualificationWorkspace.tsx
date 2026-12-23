"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { BookOpenCheck, BriefcaseBusiness, Check, ChevronDown, ChevronRight, Download, FileText, FileUser, LoaderCircle, Plus, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { TalentBreadcrumbs } from "../talent-development/TalentPageShell";
import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";

import { formatIdpSourceCaption } from "./QualificationPlanActions";
import { QualificationReviewWorkflow } from "./QualificationReviewWorkflow";
import { QualificationAnalytics } from "./QualificationAnalytics";
import { useSectionNavigation } from "../navigation/sectionNavigation";
import { AiSurfaceLifecycle } from "../ai/AiSurfaceLifecycle";
import { QualificationPageTitle } from "./QualificationPageTitle";
import { ActionBar } from "../components/ui/ActionBar";
import { DialogPresence } from "../components/ui/Dialog";
import { QualificationIdpPicker, type IdpPickerCandidate } from "./QualificationIdpPicker";
import { QualificationDirectoryPanel, QualificationStandardTree } from "./QualificationDirectoryPanel";
import { QualificationHandoffActions, QualificationStandardDetail, type QualificationHandoffAccess } from "./QualificationStandardDetail";
import { downloadQualificationStandardPoster } from "./qualificationStandardPoster";
import { ScopedQualificationStandardEditor, type ScopedQualificationAccess } from "./ScopedQualificationStandardEditor";
import { P_LEVEL_CODES, QUALIFICATION_LEVEL_CODES } from "./parameters";
import type { AiRunView } from "../../features/ai/runTypes";
import type { IdpAction, QualificationEmployee, QualificationIdp, QualificationReview, QualificationStandard, QualificationWorkspaceData } from "./types";
import { deriveIdpStrategy } from "./idpStrategy";
import { Button, ButtonLink } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { useDialogs } from "../components/DialogProvider";
import { Field } from "../components/ui/Field";
import { PageShell } from "../components/ui/PageShell";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { Tab } from "../components/ui/Tabs";
import { QualificationModuleTabs } from "./QualificationModuleTabs";
import { useTransientToast } from "../components/ui/useTransientToast";
import { MorphActionButton, OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";

type Scope = { centerId: string; centerName: string; departmentId: string; departmentName: string };
type ScopedModuleId = "overview" | "standards" | "employees" | "workflow" | "idp" | "analytics";
type IdpGenerationRequest = {
  review: QualificationReview;
  employee: QualificationEmployee;
  standard?: QualificationStandard;
  workspaceVersion: number;
};

const planStatusLabels: Record<QualificationIdp["status"], string> = {
  draft: "草稿",
  active: "进行中",
  completed: "已完成",
};
const actionStatusLabels: Record<IdpAction["status"], string> = {
  "not-started": "未开始",
  "in-progress": "进行中",
  overdue: "已逾期",
  completed: "已完成",
};

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

const scopedModules = [
  { id: "overview", code: "00", label: "部门概览", icon: FileUser },
  { id: "standards", code: "01", label: "任职资格标准", icon: BriefcaseBusiness },
  { id: "employees", code: "02", label: "员工档案", icon: FileText },
  { id: "workflow", code: "03", label: "正式评审", icon: ShieldCheck },
  { id: "idp", code: "04", label: "发展计划（IDP）", icon: BookOpenCheck },
  { id: "analytics", code: "05", label: "资格分析", icon: FileText },
] as const satisfies ReadonlyArray<{ id: ScopedModuleId; code: string; label: string; icon: typeof FileUser }>;

function standardLocation(standard: QualificationStandard, scopes: Scope[]) {
  const source = standard.jobFamily.replace(/[／|]/g, "/");
  const parts = source.split("/").map((part) => part.trim()).filter(Boolean);
  if(standard.centerId || standard.departmentId) {
    const assigned=scopes.find(scope=>(!standard.centerId || scope.centerId===standard.centerId) &&
      (standard.departmentId ? scope.departmentId===standard.departmentId : scope.departmentName===standard.departmentName || parts.includes(scope.departmentName)));
    const center=scopes.find(scope=>scope.centerId===standard.centerId);
    return {center:assigned?.centerName || center?.centerName || standard.centerName || (!standard.centerId && parts.length>1?parts[0]:"") || "未归类中心",
      department:assigned?.departmentName || standard.departmentName || (!standard.departmentId?parts.slice(1).join(" / "):"") || "未归类部门"};
  }
  const scope = scopes.find((item) => item.departmentId === standard.departmentId)
    ?? scopes.find((item) => parts.includes(item.departmentName));
  return {
    center: standard.centerName || scope?.centerName || parts[0] || "未归类中心",
    department: standard.departmentName || scope?.departmentName || parts[1] || "未归类部门",
  };
}

function employeeLocation(employee: QualificationEmployee, scopes: Scope[]) {
  const scope = scopes.find((item) => item.departmentId === employee.departmentId)
    ?? scopes.find((item) => item.departmentName === employee.department);
  return {
    center: employee.centerName || scope?.centerName || "未归类中心",
    department: employee.department || scope?.departmentName || "未归类部门",
  };
}

function availableIdpCandidates(workspace: QualificationWorkspaceData): IdpPickerCandidate[] {
  const existingReviewIds = new Set(workspace.idps.map((plan) => plan.reviewId));
  return workspace.reviews
    .filter((review) => review.status === "completed" && !existingReviewIds.has(review.id))
    .flatMap((review) => {
      const employee = workspace.employees.find((item) => item.id === review.employeeId) ?? review.employeeSnapshot;
      if (!employee) return [];
      const standard = review.standardSnapshot ?? workspace.standards.find((item) => item.id === review.standardId);
      const strategy = deriveIdpStrategy(review, employee, standard);
      return [{
        reviewId: review.id,
        employeeId: employee.id,
        employeeName: employee.name,
        department: employee.department,
        position: employee.position,
        conclusion: review.conclusion,
        targetLevel: review.targetLevel,
        updatedAt: review.updatedAt,
        strategyLabel: strategy.strategyLabel,
        currentLevel: strategy.currentLevel,
        comparisonLevel: strategy.comparisonLevel,
      } satisfies IdpPickerCandidate];
    })
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));
}

function scopedTab(value: string | null): ScopedModuleId {
  if (value === "reviews" || value === "formal_review") return "workflow";
  return scopedModules.find(item => item.id === value)?.id ?? "overview";
}

export function ScopedQualificationWorkspace({ readOnly = false, role, initialSearch="", canSetKeyRole, canCreateRecruitmentPosition }: QualificationHandoffAccess & {
  displayName: string; readOnly?: boolean; role: "hrbp" | "department_manager"; initialSearch?: string;
}) {
  const dialogs = useDialogs();
  const [workspace, setWorkspace] = useState<QualificationWorkspaceData | null>(null);
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [active, setActive] = useState<ScopedModuleId>(()=>scopedTab(new URLSearchParams(initialSearch).get("tab")));
  const [analysisDepartment,setAnalysisDepartment]=useState("全部部门");
  function navigate(value:string) {
    const next=scopedTab(value),url=new URL(window.location.href);
    if (next !== active) url.searchParams.delete("reviewId");
    url.searchParams.set("tab",next==="workflow"?"reviews":next);
    url.hash="";
    if (url.href!==window.location.href) window.history.pushState(window.history.state,"",url);
    setActive(next);
    window.dispatchEvent(new Event("forge-workspace-view"));
  }
  useSectionNavigation("/qualification",navigate);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useTransientToast(error, "error", { key: "scoped-qualification-error" });
  useTransientToast(notice, "success", { key: "scoped-qualification-notice" });
  const [busyEmployeeId, setBusyEmployeeId] = useState("");
  const [standardEditor, setStandardEditor] = useState<"new" | QualificationStandard | null>(null);
  const [standardAccess, setStandardAccess] = useState<ScopedQualificationAccess>({});
  const [standardQuery, setStandardQuery] = useState("");
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [selectedStandardId, setSelectedStandardId] = useState(() => new URLSearchParams(initialSearch).get("standardId") || "");
  const [exportingStandardId, setExportingStandardId] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(()=>new URLSearchParams(initialSearch).get("employeeId") || "");
  const [selectedIdpId, setSelectedIdpId] = useState("");
  const [idpPickerOpen, setIdpPickerOpen] = useState(false);
  const [idpRequest, setIdpRequest] = useState<IdpGenerationRequest | null>(null);
  const [idpRun, setIdpRun] = useState<AiRunView | null>(null);
  const [idpStartSignal, setIdpStartSignal] = useState(0);
  const [idpBusy, setIdpBusy] = useState(false);
  const [collapsedStandardCenters, setCollapsedStandardCenters] = useState<Set<string>>(() => new Set());
  const [collapsedStandardDepartments, setCollapsedStandardDepartments] = useState<Set<string>>(() => new Set());
  const [collapsedEmployeeCenters, setCollapsedEmployeeCenters] = useState<Set<string>>(() => new Set());
  const [collapsedEmployeeDepartments, setCollapsedEmployeeDepartments] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const followReviewLink = () => {
      setActive(window.location.hash === "#formal-review" ? "workflow" : scopedTab(new URLSearchParams(window.location.search).get("tab")));
    };
    followReviewLink();
    window.addEventListener("hashchange", followReviewLink);
    window.addEventListener("popstate", followReviewLink);
    return () => { window.removeEventListener("hashchange", followReviewLink); window.removeEventListener("popstate",followReviewLink); };
  }, []);

  useEffect(() => {
    let mounted = true;
    fetch("/api/qualification", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error || "部门任职资格数据加载失败。");
        }
        return response.json() as Promise<{ workspace: QualificationWorkspaceData; access?: ScopedQualificationAccess }>;
      })
      .then((body) => { if (mounted) { setWorkspace(body.workspace); setScopes(body.access?.scopes ?? []); setStandardAccess(body.access ?? {}); } })
      .catch((reason: unknown) => { if (mounted) setError(reason instanceof Error ? reason.message : "部门任职资格数据加载失败。"); });
    return () => { mounted = false; };
  }, []);

  const historyCount = useMemo(() => workspace?.employees.reduce((total, employee) => total + employee.qualificationHistory.length, 0) ?? 0, [workspace]);
  const activeModule = scopedModules.find((module) => module.id === active) ?? scopedModules[0];
  const filteredStandards = useMemo(() => {
    const query = standardQuery.trim().toLocaleLowerCase("zh-CN");
    return (workspace?.standards ?? []).filter((standard) => {
      const location = standardLocation(standard, scopes);
      return !query || `${location.center} ${location.department} ${standard.position} ${standard.jobFamily} ${standard.version}`.toLocaleLowerCase("zh-CN").includes(query);
    });
  }, [scopes, standardQuery, workspace?.standards]);
  const standardGroups = useMemo(() => {
    const grouped = new Map<string, Map<string, QualificationStandard[]>>();
    for (const standard of filteredStandards) {
      const location = standardLocation(standard, scopes);
      const departments = grouped.get(location.center) ?? new Map<string, QualificationStandard[]>();
      departments.set(location.department, [...(departments.get(location.department) ?? []), standard]);
      grouped.set(location.center, departments);
    }
    return [...grouped.entries()]
      .sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
      .map(([center, departments]) => ({
        center,
        departments: [...departments.entries()]
          .sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
          .map(([department, standards]) => ({ department, standards })),
      }));
  }, [filteredStandards, scopes]);
  const filteredEmployees = useMemo(() => {
    const query = employeeQuery.trim().toLocaleLowerCase("zh-CN");
    return (workspace?.employees ?? []).filter((employee) => {
      const location = employeeLocation(employee, scopes);
      return !query || `${location.center} ${location.department} ${employee.name} ${employee.position}`.toLocaleLowerCase("zh-CN").includes(query);
    });
  }, [employeeQuery, scopes, workspace?.employees]);
  const employeeGroups = useMemo(() => {
    const grouped = new Map<string, Map<string, QualificationEmployee[]>>();
    for (const employee of filteredEmployees) {
      const location = employeeLocation(employee, scopes);
      const departments = grouped.get(location.center) ?? new Map<string, QualificationEmployee[]>();
      departments.set(location.department, [...(departments.get(location.department) ?? []), employee]);
      grouped.set(location.center, departments);
    }
    return [...grouped.entries()]
      .sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
      .map(([center, departments]) => ({
        center,
        departments: [...departments.entries()]
          .sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
          .map(([department, employees]) => ({ department, employees })),
      }));
  }, [filteredEmployees, scopes]);
  const selectedStandard = filteredStandards.find((standard) => standard.id === selectedStandardId) ?? filteredStandards[0];
  const selectedEmployee = filteredEmployees.find((employee) => employee.id === selectedEmployeeId || employee.employeeRecordId === selectedEmployeeId) ?? filteredEmployees[0];
  const idpCandidates = useMemo(() => (workspace ? availableIdpCandidates(workspace) : []), [workspace]);
  const selectedIdp = workspace?.idps.find((plan) => plan.id === selectedIdpId) ?? workspace?.idps[0];

  function toggleCollapsed(setter: Dispatch<SetStateAction<Set<string>>>, key: string) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function saveQualificationProfile(event: FormEvent<HTMLFormElement>, employee: QualificationEmployee) {
    event.preventDefault();
    if (readOnly) return;
    const form = new FormData(event.currentTarget);
    setBusyEmployeeId(employee.id); setError(""); setNotice("");
    try {
      const response = await fetch("/api/qualification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_hrbp_profile",
          qualificationEmployeeId: employee.id,
          profile: {
            currentJobLevel: String(form.get("currentJobLevel") ?? ""),
            targetLevel: String(form.get("targetLevel") ?? ""),
          },
        }),
      });
      const body = await response.json().catch(() => ({})) as {
        error?: string;
        workspace?: QualificationWorkspaceData;
        access?: ScopedQualificationAccess;
      };
      if (!response.ok || !body.workspace) throw new Error(body.error || "任职资格草稿保存失败。");
      setWorkspace(body.workspace);
      setScopes(body.access?.scopes ?? scopes);
      setStandardAccess(body.access ?? standardAccess);
      setNotice(`${employee.name}的职级与申报认证等级已保存。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "任职资格草稿保存失败。");
    } finally {
      setBusyEmployeeId("");
    }
  }

  async function resetQualificationEmployee(employee: QualificationEmployee) {
    if (readOnly || role !== "hrbp" || !workspace || !employee.employeeRecordId) return;
    const confirmed = await dialogs.confirm({
      title: "复位任职资格",
      description: "将清空当前认证等级、申报等级、资格历史、进行中的 AI 预评和 IDP。",
      confirmLabel: "确认复位",
      cancelLabel: "保留现状",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusyEmployeeId(employee.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/qualification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_qualification",
          qualificationEmployeeId: employee.id,
          employeeRecordId: employee.employeeRecordId,
          expectedWorkspaceVersion: workspace.version,
        }),
      });
      const body = await response.json().catch(() => ({})) as {
        error?: string;
        workspace?: QualificationWorkspaceData;
        access?: ScopedQualificationAccess;
      };
      if (!response.ok || !body.workspace) throw new Error(body.error || "员工任职资格复位失败。");
      setWorkspace(body.workspace);
      setScopes(body.access?.scopes ?? scopes);
      setStandardAccess(body.access ?? standardAccess);
      setNotice(`${employee.name}的任职资格已复位。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "员工任职资格复位失败。");
    } finally {
      setBusyEmployeeId("");
    }
  }

  async function exportStandardPoster(standard: QualificationStandard) {
    if (readOnly || role !== "hrbp") return;
    setExportingStandardId(standard.id);
    setError("");
    setNotice("");
    try {
      await downloadQualificationStandardPoster(standard);
      setNotice("岗位任职资格一图流已导出。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "一图流导出失败，请稍后重试。");
    } finally {
      setExportingStandardId("");
    }
  }

  function openIdpPicker() {
    if (readOnly || role !== "hrbp") return;
    if (!idpCandidates.length) {
      setError("当前没有可创建 IDP 的已完成正式评审。请先完成评审，或检查该员工是否已有发展计划。");
      return;
    }
    setIdpPickerOpen(true);
  }

  function launchIdp(reviewId: string) {
    if (readOnly || role !== "hrbp" || !workspace) return;
    const review = workspace.reviews.find((item) => item.id === reviewId);
    if (!review || review.status !== "completed") {
      setError("IDP 只能从已完成的正式评审创建，请重新选择评审记录。");
      return;
    }
    if (workspace.idps.some((plan) => plan.reviewId === review.id)) {
      setError("该正式评审已经创建过 IDP，无需重复启动。");
      setIdpPickerOpen(false);
      return;
    }
    const employee = workspace.employees.find((item) => item.id === review.employeeId) ?? review.employeeSnapshot;
    if (!employee) {
      setError("该正式评审对应的员工档案已不存在，无法创建 IDP。");
      return;
    }
    const standard = review.standardSnapshot ?? workspace.standards.find((item) => item.id === review.standardId);
    setIdpPickerOpen(false);
    setIdpRun(null);
    setIdpRequest({ review, employee, standard, workspaceVersion: workspace.version });
    setIdpStartSignal((current) => current + 1);
    setActive("idp");
    setNotice(`已选择 ${employee.name} 的已完成评审；发展计划 AI 运行已登记。`);
  }

  async function persistIdp(idp: QualificationIdp) {
    if (!workspace || idp.source?.type === "talent_assessment") return false;
    setIdpBusy(true);
    setError("");
    try {
      const response = await fetch("/api/qualification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_idp", idp, expectedWorkspaceVersion: workspace.version }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string; workspace?: QualificationWorkspaceData; access?: ScopedQualificationAccess };
      if (!response.ok || !body.workspace) throw new Error(body.error || "发展计划保存失败。");
      setWorkspace(body.workspace);
      setScopes(body.access?.scopes ?? scopes);
      setStandardAccess(body.access ?? standardAccess);
      setSelectedIdpId(idp.id);
      setNotice("发展计划已保存，请继续校对目标与季度里程碑。");
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "发展计划保存失败。");
      return false;
    } finally {
      setIdpBusy(false);
    }
  }

  async function deliverIdpResult(run: AiRunView) {
    if (run.status !== "succeeded") return;
    const output = objectRecord(run.outputSnapshot);
    const result = objectRecord(output?.result);
    if (!result || !Array.isArray(result.actions) || result.actions.length !== 2) {
      setError("AI 未返回两个完整的发展目标，未写入 IDP。请重试或改为人工制定。");
      return;
    }
    const idp = result as unknown as QualificationIdp;
    const saved = await persistIdp(idp);
    if (saved) {
      setIdpRequest(null);
      setIdpRun(null);
    }
  }

  function updateIdpAction(actionId: string, patch: Partial<IdpAction>) {
    if (!workspace || !selectedIdp || readOnly || role !== "hrbp") return;
    if (selectedIdp.source?.type === "talent_assessment") return;
    setWorkspace((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      const plan = next.idps.find((item) => item.id === selectedIdp.id);
      const action = plan?.actions.find((item) => item.id === actionId);
      if (!plan || !action) return current;
      Object.assign(action, patch);
      action.progress = Math.max(0, Math.min(100, Number(action.progress || 0)));
      action.status = action.progress >= 100 ? "completed" : action.dueDate < new Date().toISOString().slice(0, 10) ? "overdue" : action.progress > 0 ? "in-progress" : "not-started";
      plan.status = plan.actions.every((item) => item.progress >= 100) ? "completed" : plan.status === "draft" ? "draft" : "active";
      plan.updatedAt = new Date().toISOString();
      return next;
    });
  }

  async function saveIdp(publish = false) {
    if (!selectedIdp || readOnly || role !== "hrbp") return;
    const next = structuredClone(selectedIdp);
    if (publish) next.status = "active";
    if (publish && next.actions.some((action) => !action.owner.trim() || !action.dueDate || !action.completionStandard.trim())) {
      setError("发布前请补齐两个发展目标的责任人、截止日期和完成标准。");
      return;
    }
    await persistIdp(next);
  }

  const idpRunDock = idpRequest ? (
    <section aria-label="发展计划生成运行" className="q-ai-run-dock q-scoped-idp-run-dock">
      <QualificationPageTitle code="AI" title="IDP AI 运行" />
      <AiSurfaceLifecycle
        applyTarget={{ beforeSnapshot: { action: "idp", reviewId: idpRequest.review.id }, targetId: idpRequest.review.id, targetType: "qualification-idp", targetVersionBefore: idpRequest.workspaceVersion }}
        endpoint="/api/qualification/generate"
        hidePreflight
        launchLabel="登记 IDP AI 运行"
        onBusyChange={setIdpBusy}
        onResult={(run) => { void deliverIdpResult(run); }}
        onRunChange={setIdpRun}
        preflight={{ ready: Boolean(idpRequest), reason: "请先选择已完成正式评审。" }}
        request={{ action: "idp", input: { review: idpRequest.review, employee: idpRequest.employee, standard: idpRequest.standard }, source: "provider", workspaceVersion: idpRequest.workspaceVersion }}
        startSignal={idpStartSignal}
        surface="qualification"
      />
      {idpRun?.status === "failed" || idpRun?.status === "canceled" ? <p className="q-idp-run-failed">AI 运行未完成，请关闭本提示后重新选择评审重试。</p> : null}
    </section>
  ) : null;

  const breadcrumbs = <TalentBreadcrumbs parent={<span>任职资格</span>}>{activeModule.label}</TalentBreadcrumbs>;

  if (!workspace) {
    return <PageShell breadcrumbs={breadcrumbs} className="professional-system-shell qualification-shell" loading={<div className="q-scoped-loading"><LoaderCircle className="spin" size={20} />{error || "正在载入部门任职资格工作区…"}</div>} title="任职资格"><span /></PageShell>;
  }

  return <PageShell
    actions={<ButtonLink href="/admin/employees" icon={<FileUser size={15} />}>查看部门员工完整档案</ButtonLink>}
    breadcrumbs={breadcrumbs}
    className="professional-system-shell qualification-shell"
    tabs={<QualificationModuleTabs label="任职资格功能模块" onValueChange={navigate} value={active}>{scopedModules.map((module) => { const Icon = module.icon; return <Tab icon={<Icon size={17} strokeWidth={1.8} />} key={module.id} value={module.id}><span className="qualification-tab-copy"><i>{module.code}</i><b>{module.label}</b></span></Tab>; })}</QualificationModuleTabs>}
    title="任职资格"
  >
    <div className="q-scoped-shell">
      {active === "overview" && <section aria-label="任职资格工作概览" className="q-scoped-overview">
        <QualificationPageTitle
          actions={<Button icon={<ShieldCheck size={16} />} onClick={() => navigate("workflow")} variant="secondary">进入正式评审</Button>}
          code="00"
          title={role === "hrbp" ? "人力资源专员任职资格工作区" : "部门经理任职资格工作区"}
        />
        {scopes.length > 0 && (
          <div className="q-scoped-boundary-glow" aria-label="管辖范围边界">
            <span className="q-scoped-boundary-glow__badge">管辖范围边界</span>
            <div className="q-scoped-boundary-glow__chips">
              {scopes.slice(0, 8).map((scope) => (
                <span key={`${scope.centerId}:${scope.departmentId}`} className="q-scoped-boundary-chip">
                  {[scope.centerName, scope.departmentName].filter(Boolean).join(" / ")}
                </span>
              ))}
              {scopes.length > 8 && <span className="q-scoped-boundary-chip">+{scopes.length - 8} 个部门</span>}
            </div>
          </div>
        )}
        <dl className="q-scoped-metrics ui-kpi-strip">
          <SpotlightCard staggerIndex={0} className="q-scoped-metric-shell"><div><dt>可见部门</dt><dd><OdometerNumber value={scopes.length} /></dd></div></SpotlightCard>
          <SpotlightCard staggerIndex={1} className="q-scoped-metric-shell"><div><dt>员工档案</dt><dd><OdometerNumber value={workspace.employees.length} /></dd></div></SpotlightCard>
          <SpotlightCard staggerIndex={2} className="q-scoped-metric-shell"><div><dt>任职资格标准</dt><dd><OdometerNumber value={workspace.standards.length} /></dd></div></SpotlightCard>
          <SpotlightCard staggerIndex={3} className="q-scoped-metric-shell"><div><dt>评审记录</dt><dd><OdometerNumber value={historyCount} /></dd></div></SpotlightCard>
        </dl>
        <section className="q-scoped-next-action">
          <div><h3>需要我处理</h3></div>
          <Button icon={<ShieldCheck size={16} />} onClick={() => navigate("workflow")}>打开评审任务</Button>
        </section>
      </section>}
      {active === "standards" && <section aria-labelledby="q-page-title-01" className="q-scoped-master-view">
        <QualificationPageTitle actions={role === "hrbp" && !readOnly ? <Button icon={<Plus size={15} />} onClick={() => setStandardEditor("new")} variant="secondary">新建标准</Button> : undefined} code="01"  title="任职资格标准" />
        <div className="q-standard-master-detail">
          <QualificationDirectoryPanel selectedId={selectedStandard?.id} selectedLabel={selectedStandard?.position}><nav aria-label="中心、部门与岗位筛选" className="q-standard-filter-panel">
            <header><h3>中心 / 部门 / 岗位</h3><p>{filteredStandards.length} 个可见标准</p></header>
            <label className="q-standard-filter-search"><span>查找岗位</span><input onChange={(event) => setStandardQuery(event.target.value)} placeholder="岗位、中心、部门或版本" value={standardQuery} /></label>
            <QualificationStandardTree groups={standardGroups} selectedId={selectedStandard?.id}
              collapsedCenters={collapsedStandardCenters} collapsedDepartments={collapsedStandardDepartments}
              onToggleCenter={center => toggleCollapsed(setCollapsedStandardCenters, center)}
              onToggleDepartment={key => toggleCollapsed(setCollapsedStandardDepartments, key)}
              onSelect={standard => setSelectedStandardId(standard.id)} />
          </nav></QualificationDirectoryPanel>
          <section aria-label="任职资格标准内容" className="q-standard-content-panel">
            {selectedStandard ? <>
              <QualificationStandardDetail location={standardLocation(selectedStandard, scopes)} actions={role === "hrbp" && !readOnly ? <>
                <QualificationHandoffActions standard={selectedStandard} canSetKeyRole={canSetKeyRole} canCreateRecruitmentPosition={canCreateRecruitmentPosition} />
                <Button disabled={exportingStandardId === selectedStandard.id} icon={<Download size={16} />} onClick={() => void exportStandardPoster(selectedStandard)} variant="secondary">{exportingStandardId === selectedStandard.id ? "正在生成" : "导出一图流"}</Button>
                {selectedStandard.status === "published" && <Button icon={<FileText size={16} />} onClick={() => setStandardEditor(selectedStandard)} variant="secondary">编辑并新建版本</Button>}
              </> : undefined} standard={selectedStandard} />
              {selectedStandard.attachments.length > 0 && <section className="q-scoped-detail-files"><h4>标准附件</h4><div className="q-file-list">{selectedStandard.attachments.map((material) => <article key={material.id}><FileText size={15} /><div><b>{material.name}</b><small>任职资格标准原始附件</small></div><div className="q-file-actions">{material.objectKey ? <a href={`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`}>下载</a> : <span>未保存原件</span>}</div></article>)}</div></section>}
            </> : <div className="q-standard-empty-selection"><BriefcaseBusiness size={28} /><h3>请选择岗位查看任职资格标准</h3></div>}
          </section>
        </div>
      </section>}
      {active === "employees" && <section aria-labelledby="q-page-title-02" className="q-scoped-master-view">
        <QualificationPageTitle code="02"  title="员工任职资格档案" />
        <div className="q-standard-master-detail q-scoped-employee-master-detail">
          <nav aria-label="部门与员工筛选" className="q-standard-filter-panel">
            <header><h3>中心 / 部门 / 员工</h3><p>{filteredEmployees.length} 名可见员工</p></header>
            <label className="q-standard-filter-search"><span>查找员工</span><input onChange={(event) => setEmployeeQuery(event.target.value)} placeholder="姓名、部门或岗位" value={employeeQuery} /></label>
            <div className="q-standard-filter-tree">{employeeGroups.map((group) => {
              const centerCollapsed = collapsedEmployeeCenters.has(group.center);
              const employeeCount = group.departments.reduce((total, department) => total + department.employees.length, 0);
              return <section key={group.center}>
                <CardButton aria-expanded={!centerCollapsed} className="q-standard-filter-center" onClick={() => toggleCollapsed(setCollapsedEmployeeCenters, group.center)} type="button"><span>{centerCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}<b>{group.center}</b></span><small>{employeeCount}</small></CardButton>
                {!centerCollapsed && <div>{group.departments.map((department) => {
                  const departmentKey = `${group.center}\u0000${department.department}`;
                  const departmentCollapsed = collapsedEmployeeDepartments.has(departmentKey);
                  return <section key={departmentKey}>
                    <CardButton aria-expanded={!departmentCollapsed} className="q-standard-filter-department" onClick={() => toggleCollapsed(setCollapsedEmployeeDepartments, departmentKey)} type="button"><span>{departmentCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}<b>{department.department}</b></span><small>{department.employees.length}</small></CardButton>
                    {!departmentCollapsed && <div className="q-standard-filter-positions">{department.employees.map((employee) => <CardButton aria-current={employee.id === selectedEmployee?.id ? "page" : undefined} className={employee.id === selectedEmployee?.id ? "is-active" : ""} key={employee.id} onClick={() => setSelectedEmployeeId(employee.id)} type="button">
                      <span className="q-archive-person"><PersonAvatar name={employee.name} size="sm" /><span><b>{employee.name}</b><small>{employee.position}</small></span></span>
                      <span className="q-archive-tag" data-tone={employee.currentLevel ? "success" : undefined}>{employee.currentLevel || "未认证"}</span>
                    </CardButton>)}</div>}
                  </section>;
                })}</div>}
              </section>;
            })}{!employeeGroups.length && <p className="q-criteria-empty">没有符合当前筛选的员工。</p>}</div>
          </nav>
          <section aria-label="员工任职资格档案内容" className="q-standard-content-panel">
            {selectedEmployee ? <article className="q-scoped-employee-detail" key={selectedEmployee.id}>
              <header className="q-standard-content-heading"><div><span>{selectedEmployee.department}</span><h3>{selectedEmployee.name}</h3><p>{selectedEmployee.position} · 当前职级 {selectedEmployee.currentJobLevel || "待补录"} · 当前已认证等级 {selectedEmployee.currentLevel || "未认证"} · 本次申报 {selectedEmployee.targetLevel || "待补录"}</p></div></header>
              <div className="q-scoped-profile-body">
                <div className="q-scoped-employee-summary"><section><span>当前职级</span><b>{selectedEmployee.currentJobLevel || "待补录"}</b></section><section><span>当前已认证等级</span><b>{selectedEmployee.currentLevel || "未认证"}</b></section><section><span>本次申报</span><b>{selectedEmployee.targetLevel || "待补录"}</b></section><section><span>材料</span><b>{selectedEmployee.materials.length}</b></section></div>
                {role === "hrbp" && !readOnly ? <form className="q-scoped-profile-form" onSubmit={(event) => void saveQualificationProfile(event, selectedEmployee)}>
                  <Field label="当前职级"><ChoiceSelect aria-label="当前职级" defaultValue={selectedEmployee.currentJobLevel} name="currentJobLevel" placeholder="待补录" options={[{ value: "", label: "待补录" }, ...P_LEVEL_CODES.map((level) => ({ value: level, label: level }))]} /></Field>
                  <div className="q-scoped-certified-level"><span>当前已认证等级</span><b>{selectedEmployee.currentLevel || "未认证"}</b></div>
                  <Field label="本次申报任职资格"><ChoiceSelect aria-label="本次申报任职资格" defaultValue={selectedEmployee.targetLevel} name="targetLevel" placeholder="待补录" options={[{ value: "", label: "待补录" }, ...QUALIFICATION_LEVEL_CODES.map((level) => ({ value: level, label: level }))]} /></Field>
                  <ActionBar className="q-scoped-profile-actions" surface="inline" label="员工资格档案操作" secondary={<MorphActionButton disabled={Boolean(busyEmployeeId)} icon={<Save size={15} />} phase={busyEmployeeId === selectedEmployee.id ? "loading" : "idle"} type="submit" variant="secondary">保存草稿</MorphActionButton>}
                    danger={selectedEmployee.employeeRecordId && <Button aria-label={`复位${selectedEmployee.name}的任职资格`} disabled={Boolean(busyEmployeeId)} icon={<RotateCcw size={15} />} onClick={() => void resetQualificationEmployee(selectedEmployee)} type="button" variant="danger">复位任职资格</Button>} />
                </form> : null}
                <div className="q-profile-sections q-scoped-profile-sections">
                  <section className="full"><h4>档案摘要</h4><ReadableText text={selectedEmployee.summary || "暂无档案摘要"} /></section>
                  <section><h4>任职与项目经历</h4><ul>{selectedEmployee.experiences.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.experiences.length && <li>暂无记录</li>}</ul></section>
                  <section><h4>业绩与成果</h4><ul>{selectedEmployee.achievements.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.achievements.length && <li>暂无记录</li>}</ul></section>
                  <section><h4>学习与认证</h4><ul>{selectedEmployee.certifications.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.certifications.length && <li>暂无记录</li>}</ul></section>
                  <section className="full"><h4>任职资格记录</h4><div className="q-scoped-history">{selectedEmployee.qualificationHistory.map((record) => <p key={record.id}><b>{record.level} · {record.conclusion}</b><span>{record.position} · {record.standardVersion} · {record.decidedAt}</span></p>)}{!selectedEmployee.qualificationHistory.length && <p><span>暂无已完成的任职资格认证记录</span></p>}</div></section>
                  <section className="full"><h4>资格材料</h4><div className="q-scoped-materials">{selectedEmployee.materials.map((material) => material.objectKey ? <a href={`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`} key={material.id}>{material.name}</a> : <span key={material.id}>{material.name}</span>)}{!selectedEmployee.materials.length && <span>暂无资格材料</span>}</div></section>
                </div>
              </div>
            </article> : <div className="q-standard-empty-selection"><FileUser size={28} /><h3>请选择左侧员工查看任职资格档案</h3></div>}
          </section>
        </div>
      </section>}
      {active === "workflow" && <QualificationReviewWorkflow onWorkspaceChange={setWorkspace} role={role} workspace={workspace} />}
      {active === "analytics" && <QualificationAnalytics workspace={workspace} department={analysisDepartment} onDepartmentChange={setAnalysisDepartment}
        formatDate={formatDate} onOpenPlan={plan=>{setSelectedIdpId(plan.id);navigate("idp");}}/>}
      {active === "idp" && <section aria-labelledby="q-page-title-04" className="q-scoped-idp-view">
        <QualificationPageTitle
          actions={role === "hrbp" && !readOnly ? <Button disabled={Boolean(idpBusy) || idpCandidates.length === 0} icon={<Plus size={15} />} onClick={openIdpPicker} variant="secondary">从正式评审创建</Button> : undefined}
          code="04"
          title="发展计划（IDP）"
        />
        <div className="q-review-layout">
          <aside className="q-record-list">
            <header><b>计划记录</b><span>{workspace.idps.length}</span></header>
            {workspace.idps.map((plan) => {
              const employee = workspace.employees.find((item) => plan.source?.type === "talent_assessment" ? item.employeeRecordId === plan.employeeId : item.id === plan.employeeId);
              const progress = plan.actions.length ? Math.round(plan.actions.reduce((sum, action) => sum + action.progress, 0) / plan.actions.length) : 0;
              const title = `${plan.employeeName ?? employee?.name ?? "未知员工"} · ${progress}% 发展计划`;
              return <article className={`q-record-card ${plan.id === selectedIdp?.id ? "active" : ""}`} key={plan.id}>
                <CardButton className="q-record-open" onClick={() => setSelectedIdpId(plan.id)} type="button"><span className={`q-status ${plan.status}`}>{planStatusLabels[plan.status]}</span><b>{title}</b><small>{formatDate(plan.startDate)}—{formatDate(plan.endDate)}</small></CardButton>
              </article>;
            })}
          </aside>
          <section aria-label="发展计划内容" className="q-review-main">
            {selectedIdp ? (() => {
              const review = workspace.reviews.find((item) => item.id === selectedIdp.reviewId) ?? selectedIdp.reviewSnapshot;
              const talentSource = selectedIdp.source?.type === "talent_assessment" ? selectedIdp.source : null;
              const employee = workspace.employees.find((item) => talentSource ? item.employeeRecordId === selectedIdp.employeeId : item.id === selectedIdp.employeeId) ?? selectedIdp.employeeSnapshot;
              const progress = selectedIdp.actions.length ? Math.round(selectedIdp.actions.reduce((sum, action) => sum + action.progress, 0) / selectedIdp.actions.length) : 0;
              const editable = role === "hrbp" && !readOnly && selectedIdp.status !== "completed" && !talentSource;
              return <>
                <header className="q-review-header q-idp-summary-header"><div className="q-idp-summary-copy"><div className="q-idp-summary-kicker"><span className="q-idp-code">{formatIdpSourceCaption(selectedIdp)}</span><span className={`q-status ${selectedIdp.status}`}>{planStatusLabels[selectedIdp.status]}</span></div><h3>{selectedIdp.employeeName ?? employee?.name ?? "未知员工"} · {talentSource ? "人才发展计划" : `${selectedIdp.targetLevel ?? review?.targetLevel ?? "—"} 任职资格发展计划`}</h3><p>{formatDate(selectedIdp.startDate)}—{formatDate(selectedIdp.endDate)} · {selectedIdp.actions.length} 个发展目标</p></div><div className="q-heading-actions q-idp-heading-actions"><div className="q-progress-number"><b>{progress}%</b><span>总体完成</span></div></div></header>
                <div className="q-progress-track"><i style={{ width: `${progress}%` }} /></div>
                {selectedIdp.strategyLabel && <section className="q-idp-strategy-strip"><div><span>计划策略</span><b>{selectedIdp.strategyLabel}</b></div><div><span>对比范围</span><b>{selectedIdp.currentLevel || "—"} → {selectedIdp.comparisonLevel || "—"}</b></div>{selectedIdp.strategyRationale && <p>{selectedIdp.strategyRationale}</p>}</section>}
                <div className="q-idp-goal-list">
                  {selectedIdp.actions.slice(0, 2).map((action, index) => <article className="q-idp-goal-card" key={action.id}>
                    <header><div><span>GOAL {String(index + 1).padStart(2, "0")} · {action.category}</span><input aria-label={`发展目标${index + 1}`} disabled={!editable} onChange={(event) => updateIdpAction(action.id, { title: event.target.value })} value={action.title} /><p>{action.gap}</p></div><span className={`q-status ${action.status}`}>{actionStatusLabels[action.status]}</span></header>
                    <div className="q-idp-goal-meta"><label><span>责任人</span><input disabled={!editable} onChange={(event) => updateIdpAction(action.id, { owner: event.target.value })} value={action.owner} /></label><label><span>截止日期</span><DateInput disabled={!editable} onValueChange={dateValue => updateIdpAction(action.id, { dueDate: dateValue })} type="date" value={action.dueDate} /></label></div>
                    <section aria-label={`${action.title}季度里程碑`} className="q-idp-quarter-grid">
                      {(action.quarters ?? []).map((quarter, quarterIndex) => <article key={quarter.quarter}><header><b>{quarter.quarter}</b><span>阶段里程碑</span></header><label><span>里程碑</span><input disabled={!editable} onChange={(event) => updateIdpAction(action.id, { quarters: action.quarters?.map((item, itemIndex) => itemIndex === quarterIndex ? { ...item, milestone: event.target.value } : item) })} value={quarter.milestone} /></label><label><span>交付物</span><textarea disabled={!editable} onChange={(event) => updateIdpAction(action.id, { quarters: action.quarters?.map((item, itemIndex) => itemIndex === quarterIndex ? { ...item, deliverable: event.target.value } : item) })} value={quarter.deliverable} /></label></article>)}
                      {!action.quarters?.length && <p className="q-idp-legacy-note">暂无季度里程碑</p>}
                    </section>
                    <div className="q-idp-goal-bottom"><label><span>完成标准</span><textarea disabled={!editable} onChange={(event) => updateIdpAction(action.id, { completionStandard: event.target.value })} value={action.completionStandard} /></label><label><span>完成证明 / 备注</span><textarea disabled={!editable} onChange={(event) => updateIdpAction(action.id, { evidence: event.target.value })} value={action.evidence} /></label><div className="q-progress-control"><input aria-label={`${action.title}完成进度`} disabled={!editable} max="100" min="0" onChange={(event) => updateIdpAction(action.id, { progress: Number(event.target.value) })} step="10" type="range" value={action.progress} /><b>{action.progress}%</b></div></div>
                  </article>)}
                  {!selectedIdp.actions.length && <p className="q-idp-legacy-note">当前计划没有可展示的发展目标。</p>}
                </div>
                {editable && <div className="q-form-actions"><Button disabled={idpBusy} onClick={() => void saveIdp(false)} variant="secondary"><Save size={15} />保存修改</Button>{selectedIdp.status === "draft" && <Button disabled={idpBusy} icon={<Check size={15} />} onClick={() => void saveIdp(true)} variant="secondary">发布计划</Button>}</div>}
              </>;
            })() : <div className="q-empty-state"><BookOpenCheck size={30} /><h3>暂无发展计划</h3></div>}
          </section>
        </div>
      </section>}
    </div>
    {idpRunDock}
    <DialogPresence key={active}>{idpPickerOpen ? <QualificationIdpPicker candidates={idpCandidates} onCancel={() => setIdpPickerOpen(false)} onConfirm={launchIdp} open /> :
      standardEditor && role === "hrbp" && !readOnly && <ScopedQualificationStandardEditor access={standardAccess} initialStandard={standardEditor === "new" ? undefined : standardEditor} onClose={() => setStandardEditor(null)} onCreated={(result) => { const versioned = standardEditor !== "new"; setWorkspace(result.workspace); setScopes(result.access?.scopes ?? scopes); setStandardAccess(result.access ?? standardAccess); setStandardEditor(null); setNotice(versioned ? "新版本草稿已创建。" : "标准草稿已创建。"); }} standards={workspace.standards} workspaceVersion={workspace.version} />}</DialogPresence>
  </PageShell>;
}
