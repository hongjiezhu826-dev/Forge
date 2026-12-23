"use client";
import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { useSectionNavigation } from "../navigation/sectionNavigation";
import { Pagination } from '../components/ui/Pagination';

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import {
  ArrowLeft,
  BookOpenCheck,
  Check,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  FileUser,
  LoaderCircle,
  Plus,
  RotateCcw,
  Save,
  Search,
  Info,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from "react";

import { AiSurfaceLifecycle } from "../ai/AiSurfaceLifecycle";
import { supportedMaterialExtensions } from "../workbench/materialReader";
import { useDialogs } from "../components/DialogProvider";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { ForgeStampButton } from "../components/ui/motion/primitives";
import { PageShell } from "../components/ui/PageShell";
import { TalentBreadcrumbs } from "../talent-development/TalentPageShell";
import { SectionHeader } from "../components/ui/SectionHeader";
import { TabLink, Tabs } from "../components/ui/Tabs";
import { useTransientToast } from "../components/ui/useTransientToast";
import { scrollElementIntoView } from "../navigation/workspaceScroll";
import type { OrganizationDirectory } from "../../db/organizationDirectory";
import type { AiRunView } from "../../features/ai/runTypes";
import { isPLevelCode, isQualificationLevelCode, QUALIFICATION_LEVEL_CODES, qualificationLevelFrom } from "./parameters";
import { QualificationCriteriaEditor } from "./QualificationCriteriaEditor";
import { QualificationPageTitle } from "./QualificationPageTitle";
import { extractQualificationMaterial, uploadQualificationAttachment } from "./qualificationAttachmentUpload";
import {
  createQualificationCriteriaDraft,
  qualificationCriteriaForSubmission,
  validateQualificationCriteria,
} from "./standardCriteria";
import { QualificationStandardTree } from "./QualificationDirectoryPanel";
import { QualificationHandoffActions, QualificationStandardDetail, type QualificationHandoffAccess } from "./QualificationStandardDetail";
import { QualificationIdpPicker, type IdpPickerCandidate } from "./QualificationIdpPicker";
import { downloadQualificationStandardPoster as downloadSharedQualificationStandardPoster } from "./qualificationStandardPoster";
import {
  clearQualificationStandardDraft,
  QUALIFICATION_STANDARD_NEW_DRAFT_KEY,
  readQualificationStandardDraft,
  updateQualificationStandardDraft,
  standardFromAiRun,
} from "./qualificationStandardDraftMemory";
import { qualificationCapabilityCodeReferences } from "./standardCodes";
import { deriveIdpStrategy } from "./idpStrategy";
import type {
  AuditEntry,
  IdpAction,
  QualificationEmployee,
  QualificationEntityType,
  QualificationIdp,
  QualificationMaterial,
  QualificationReview,
  QualificationStandard,
  QualificationTrashItem,
  QualificationWorkspaceData,
  Requirement,
} from "./types";
import { QualificationGenerationProvenance, QualificationReviewWorkflow } from "./QualificationReviewWorkflow";
import { hasQualificationOwnerAuthority } from "./accessPolicy";
import { QualificationArchiveTable, QualificationStandardSummary, QualificationUploadDialog } from "./QualificationArchivePanels";
import { QualificationDialog, QualificationEditorSteps, QualificationReadiness, QualificationResult, type QualificationReceipt } from "./QualificationDialogs";
import { QualificationIndicators, QualificationStandardList } from "./QualificationDevelopmentPanels";
import { formatIdpSourceCaption, QualificationPlanActions } from "./QualificationPlanActions";
import { useReportChoice } from "../../lib/client/useReportChoice";
import { QualificationAnalytics } from "./QualificationAnalytics";
import { qualificationModuleAt, qualificationModuleHref, type ModuleId } from "./qualificationLocation";

type EditorKind = "standard" | "standard-version" | "standard-draft" | null;
type QualificationGenerationAction = "standard" | "profile" | "idp";
type QualificationGenerationRequest = {
  action: QualificationGenerationAction;
  draftKey?: string;
  input: Record<string, unknown>;
  source: "provider" | "rules-fallback";
  workspaceVersion: number;
};
type WorkspaceRebase = (latest: QualificationWorkspaceData) => QualificationWorkspaceData | null;
type OwnerWorkspacePatch = {
  standardGroupOrder?: string[];
  standards: QualificationStandard[];
  employees: QualificationEmployee[];
  reviews: QualificationReview[];
  idps: QualificationIdp[];
  trash: QualificationTrashItem[];
  audit: AuditEntry[];
  removed: Partial<Record<"standards" | "employees" | "reviews" | "idps", string[]>>;
  removedTrash: string[];
};


const primaryModules = [
  { id: "standards", label: "任职资格标准" },
  { id: "employees", label: "员工资格档案" },
  { id: "reviews", label: "正式评审流" },
  { id: "idp", label: "发展计划 IDP" },
  { id: "analytics", label: "数据分析" },
] as const;

const generationModules = { standard: "standards", profile: "employees", idp: "idp" } as const;

function subscribeToQualificationLocation(notify: () => void) {
  const events = ["popstate", "hashchange", "forge-workspace-view"];
  for (const event of events) window.addEventListener(event, notify);
  return () => { for (const event of events) window.removeEventListener(event, notify); };
}

function qualificationLocation() { return window.location.search + window.location.hash; }

const entityTypeLabels: Record<QualificationEntityType, string> = {
  standard: "任职资格标准",
  employee: "员工档案",
  review: "资格评审",
  idp: "发展计划（IDP）",
};

function trashItemDetail(item: QualificationTrashItem) {
  if (item.entityType === "standard") return `${item.snapshot.levels.length} 个任职资格档位 · ${item.snapshot.attachments.length} 个附件`;
  if (item.entityType === "employee") return `${item.snapshot.department} · ${item.snapshot.position} · ${item.snapshot.materials.length} 个附件`;
  if (item.entityType === "review") return `申报任职资格 ${item.snapshot.targetLevel} · ${item.snapshot.items.length} 项评审要求`;
  return `${item.snapshot.actions.length} 项发展行动 · ${formatDate(item.snapshot.startDate)}—${formatDate(item.snapshot.endDate)}`;
}

const conclusionLabels: Record<QualificationReview["conclusion"], string> = {
  pending: "待确认", pass: "通过", conditional: "有条件通过", "not-pass": "暂不通过",
};
const planStatusLabels: Record<QualificationIdp["status"], string> = {
  draft: "草稿", active: "进行中", completed: "已完成",
};
function cloneWorkspace(value: QualificationWorkspaceData) { return structuredClone(value); }
function sameSerialized(left: unknown, right: unknown) { return JSON.stringify(left) === JSON.stringify(right); }
function changedWorkspaceItems<T extends { id: string }>(previous: T[], next: T[]) {
  const previousById = new Map(previous.map((item) => [item.id, item]));
  return next.filter((item) => !sameSerialized(previousById.get(item.id), item));
}
function removedWorkspaceIds<T extends { id: string }>(previous: T[], next: T[]) {
  const nextIds = new Set(next.map((item) => item.id));
  return previous.filter((item) => !nextIds.has(item.id)).map((item) => item.id);
}
function trashWorkspaceKey(item: QualificationTrashItem) { return `${item.entityType}:${item.entityId}`; }
function createOwnerWorkspacePatch(previous: QualificationWorkspaceData, next: QualificationWorkspaceData): OwnerWorkspacePatch {
  const previousTrash = new Map(previous.trash.map((item) => [trashWorkspaceKey(item), item]));
  const nextTrashKeys = new Set(next.trash.map(trashWorkspaceKey));
  return {
    ...(sameSerialized(previous.standardGroupOrder, next.standardGroupOrder) ? {} : { standardGroupOrder: next.standardGroupOrder ?? [] }),
    standards: changedWorkspaceItems(previous.standards, next.standards),
    employees: changedWorkspaceItems(previous.employees, next.employees),
    reviews: changedWorkspaceItems(previous.reviews, next.reviews),
    idps: changedWorkspaceItems(previous.idps, next.idps),
    trash: next.trash.filter((item) => !sameSerialized(previousTrash.get(trashWorkspaceKey(item)), item)),
    audit: changedWorkspaceItems(previous.audit, next.audit),
    removed: {
      standards: removedWorkspaceIds(previous.standards, next.standards),
      employees: removedWorkspaceIds(previous.employees, next.employees),
      reviews: removedWorkspaceIds(previous.reviews, next.reviews),
      idps: removedWorkspaceIds(previous.idps, next.idps),
    },
    removedTrash: previous.trash.filter((item) => !nextTrashKeys.has(trashWorkspaceKey(item))).map(trashWorkspaceKey),
  };
}
async function readQualificationJson(response: Response, payloadErrorMessage = "任职资格资料过大，无法一次提交。请刷新后重试；系统会只保存本次变更。") {
  const raw = await response.text();
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    if (response.status === 413 || /payload too large/i.test(raw)) {
      throw new Error(payloadErrorMessage);
    }
    throw new Error(response.ok ? "任职资格服务返回异常，请稍后重试。" : raw.slice(0, 180) || "任职资格服务暂不可用。");
  }
}
function qualificationErrorMessage(value: Record<string, unknown>, fallback: string) {
  return typeof value.error === "string" && value.error.trim() ? value.error : fallback;
}
function objectRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function standardGroupKey(value: string) {
  return value.trim() || "未归类中心 / 部门";
}
function employeeOrganizationLocation(department: string, directory: OrganizationDirectory) {
  const normalizedDepartment = department.trim();
  const target = directory.departments.find((item) => item.status === "active" && item.label === normalizedDepartment);
  const center = target ? directory.centers.find((item) => item.status === "active" && item.id === target.centerId)?.label : "";
  return { center: center || "未归类中心", department: normalizedDepartment || "未归类部门" };
}
function standardOrganizationLocation(standard: QualificationStandard, directory: OrganizationDirectory) {
  const source = standard.jobFamily.trim().replace(/[／|]/g, "/");
  const parts = source.split("/").map((part) => part.trim()).filter(Boolean);
  if(standard.centerId || standard.departmentId || standard.centerName || standard.departmentName) {
    const department=directory.departments.find(option=>(!standard.centerId || option.centerId===standard.centerId) &&
      (standard.departmentId ? option.id===standard.departmentId : option.label===standard.departmentName || parts.includes(option.label)));
    const center=directory.centers.find(option=>option.id===(standard.centerId || department?.centerId));
    return {center:center?.label || standard.centerName || (!standard.centerId && parts.length>1 ? parts[0] : "") || "未归类中心",
      department:department?.label || standard.departmentName || (!standard.departmentId ? parts.slice(1).join(" / ") : "") || "未归类部门"};
  }
  const matchedDepartment = directory.departments.find((item) => item.status === "active" && (source === item.label || parts.includes(item.label)));
  if (matchedDepartment) return employeeOrganizationLocation(matchedDepartment.label, directory);
  return { center: parts[0] || "未归类中心", department: parts.slice(1).join(" / ") || "未归类部门" };
}
function qualificationEntityTitle(workspace: QualificationWorkspaceData, entityType: QualificationEntityType, entityId: string) {
  if (entityType === "standard") {
    const source = workspace.standards.find((item) => item.id === entityId);
    return source ? `${source.position} · ${source.version}` : null;
  }
  if (entityType === "employee") {
    const source = workspace.employees.find((item) => item.id === entityId);
    return source ? `${source.name} · ${source.position}` : null;
  }
  if (entityType === "review") {
    const source = workspace.reviews.find((item) => item.id === entityId);
    if (!source) return null;
    return `${source.employeeSnapshot?.name ?? workspace.employees.find((item) => item.id === source.employeeId)?.name ?? "未知员工"} · ${source.targetLevel} 资格评审`;
  }
  const source = workspace.idps.find((item) => item.id === entityId);
  return source ? `${source.employeeName ?? workspace.employees.find((item) => item.id === source.employeeId)?.name ?? "未知员工"} · 发展计划` : null;
}
function qualificationRelatedCount(workspace: QualificationWorkspaceData, entityType: QualificationEntityType, entityId: string) {
  if (entityType === "standard") return workspace.reviews.filter((item) => item.standardId === entityId).length;
  if (entityType === "employee") return workspace.reviews.filter((item) => item.employeeId === entityId).length + workspace.idps.filter((item) => item.employeeId === entityId).length;
  if (entityType === "review") return workspace.idps.filter((item) => item.reviewId === entityId).length;
  return 0;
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
function normalizeWorkspace(value: unknown): QualificationWorkspaceData | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const source = (record.workspace ?? record.data ?? record) as Record<string, unknown>;
  if (!Array.isArray(source.standards) || !Array.isArray(source.employees)) return null;
  const standards = source.standards as QualificationStandard[];
  const employees = source.employees.map((entry) => {
    const employee = entry as QualificationEmployee;
    return {
      ...employee,
      employeeRecordId: typeof employee.employeeRecordId === "string" && employee.employeeRecordId.trim()
        ? employee.employeeRecordId.trim().slice(0, 160)
        : undefined,
      currentJobLevel: isPLevelCode(employee.currentJobLevel)
        ? employee.currentJobLevel
        : isPLevelCode(employee.currentLevel)
          ? employee.currentLevel
          : "",
      currentLevel: isQualificationLevelCode(employee.currentLevel) || isPLevelCode(employee.currentLevel)
        ? qualificationLevelFrom(employee.currentLevel) : "",
      targetLevel: isQualificationLevelCode(employee.targetLevel) || isPLevelCode(employee.targetLevel)
        ? qualificationLevelFrom(employee.targetLevel) : "",
      qualificationHistory: Array.isArray(employee.qualificationHistory) ? employee.qualificationHistory : [],
    };
  });
  const reviews = Array.isArray(source.reviews) ? source.reviews as QualificationReview[] : [];
  const idps = Array.isArray(source.idps) ? source.idps as QualificationIdp[] : [];
  const activeIds: Record<QualificationEntityType, Set<string>> = {
    standard: new Set(standards.map((item) => item.id)), employee: new Set(employees.map((item) => item.id)),
    review: new Set(reviews.map((item) => item.id)), idp: new Set(idps.map((item) => item.id)),
  };
  const seenTrash = new Set<string>();
  const trash = (Array.isArray(source.trash) ? source.trash as QualificationTrashItem[] : []).filter((item) => {
    if (!activeIds[item.entityType]) return false;
    const key = `${item.entityType}:${item.entityId}`;
    if (activeIds[item.entityType].has(item.entityId) || seenTrash.has(key)) return false;
    seenTrash.add(key); return true;
  });
  const groupKeys = [...new Set(standards.map((item) => standardGroupKey(item.jobFamily)))];
  const requestedOrder = Array.isArray(source.standardGroupOrder) ? source.standardGroupOrder.map(String) : [];
  const standardGroupOrder = [...requestedOrder.filter((item, index) => groupKeys.includes(item) && requestedOrder.indexOf(item) === index), ...groupKeys.filter((item) => !requestedOrder.includes(item))];
  return {
    version: Number(source.version || 1), parameterRevision: Number(source.parameterRevision || 0), standardGroupOrder, standards, employees,
    reviews, idps, trash,
    audit: Array.isArray(source.audit) ? source.audit as QualificationWorkspaceData["audit"] : [],
  };
}

function collectObjectKeys(value: unknown, keys = new Set<string>()) {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectObjectKeys(entry, keys));
    return keys;
  }
  if (!value || typeof value !== "object") return keys;
  const record = value as Record<string, unknown>;
  if (typeof record.objectKey === "string" && record.objectKey) keys.add(record.objectKey);
  Object.values(record).forEach((entry) => collectObjectKeys(entry, keys));
  return keys;
}
function materialFallback(file: { id: string; name: string; mimeType: string; size: number; content: string }) {
  return { id: file.id, name: file.name, size: file.size, type: file.mimeType, status: "needs-review" as const, excerpt: file.content.slice(0, 520), uploadedAt: new Date().toISOString() } satisfies QualificationMaterial;
}
type OrganizationSelectionValue = { centerId: string; departmentId: string; position: string };

function OrganizationSelectionFields({ directory, forStandard = false, initial, onChange }: { directory: OrganizationDirectory; forStandard?: boolean; initial?: { centerId?: string; departmentId?: string; centerName?: string; departmentName?: string; position?: string }; onChange?: (value: OrganizationSelectionValue) => void }) {
  const centers = directory.centers.filter((item) => item.status === "active");
  const resolvedCenterId = initial?.centerId && centers.some((item) => item.id === initial.centerId)
    ? initial.centerId
    : centers.find((item) => item.label === initial?.centerName)?.id ?? "";
  const resolvedDepartmentId = initial?.departmentId && directory.departments.some((item) => item.id === initial.departmentId && item.centerId === resolvedCenterId)
    ? initial.departmentId
    : directory.departments.find((item) => item.status === "active" && item.centerId === resolvedCenterId && item.label === initial?.departmentName)?.id ?? "";
  const [centerId, setCenterId] = useState(resolvedCenterId);
  const [departmentId, setDepartmentId] = useState(resolvedDepartmentId);
  const [position, setPosition] = useState(initial?.position ?? "");
  const departments = directory.departments.filter((item) => item.status === "active" && item.centerId === centerId);
  const center = centers.find((item) => item.id === centerId);
  const department = departments.find((item) => item.id === departmentId);
  return <><label><span>中心 *</span><ChoiceSelect aria-label="中心" name="centerId" placeholder="请选择中心" required value={centerId} options={[{ value: "", label: "请选择中心" }, ...centers.map((item) => ({ value: item.id, label: item.label }))]} onValueChange={(nextCenterId) => { setCenterId(nextCenterId); setDepartmentId(""); setPosition(""); onChange?.({ centerId: nextCenterId, departmentId: "", position: "" }); }} /></label><label><span>部门 *</span><ChoiceSelect aria-label="部门" disabled={!centerId} name="department" placeholder="请选择部门" required value={departmentId} options={[{ value: "", label: "请选择部门" }, ...departments.map((item) => ({ value: item.id, label: item.label }))]} onValueChange={(nextDepartmentId) => { setDepartmentId(nextDepartmentId); setPosition(""); onChange?.({ centerId, departmentId: nextDepartmentId, position: "" }); }} /></label><label><span>岗位 *</span><input disabled={!departmentId} name="position" onChange={(event) => { const nextPosition = event.target.value; setPosition(nextPosition); onChange?.({ centerId, departmentId, position: nextPosition }); }} placeholder="请输入岗位名称" required value={position} /></label>{forStandard && <input name="jobFamily" type="hidden" value={center && department ? `${center.label} / ${department.label}` : ""} />}</>;
}

function standardDraftsFromExtracted(standard: QualificationStandard) {
  const next: Record<string, Requirement[]> = {};
  for (const level of standard.levels) {
    next[level.level] = createQualificationCriteriaDraft(level.level, level.requirements);
  }
  return next;
}

function standardOrganizationPrefill(directory: OrganizationDirectory, jobFamily: string) {
  const centers = directory.centers.filter((item) => item.status === "active");
  const center = centers.find((item) => jobFamily.includes(item.label));
  const department = directory.departments.find((item) => item.status === "active" && (!center || item.centerId === center.id) && jobFamily.includes(item.label));
  return { centerName: center?.label ?? "", departmentName: department?.label ?? "" };
}

function standardOrganizationValue(directory: OrganizationDirectory, standard: QualificationStandard | undefined): OrganizationSelectionValue {
  const names = standardOrganizationPrefill(directory, standard?.jobFamily ?? "");
  const center = directory.centers.find((item) => item.status === "active" && (item.id === standard?.centerId || item.label === standard?.centerName || item.label === names.centerName));
  const department = directory.departments.find((item) => item.status === "active" && item.centerId === center?.id && (item.id === standard?.departmentId || item.label === standard?.departmentName || item.label === names.departmentName));
  return { centerId: center?.id ?? "", departmentId: department?.id ?? "", position: standard?.position ?? "" };
}

const ACTIVE_STANDARD_AI_STATUSES = new Set<AiRunView["status"]>(["queued", "running", "canceling"]);

function validQualificationLevel(value: unknown, fallback: typeof QUALIFICATION_LEVEL_CODES[number]) {
  return typeof value === "string" && isQualificationLevelCode(value) ? value : fallback;
}

function StandardSubmissionForm({ title, description, open = true, onExitComplete, directory, displayName, saving, error, initialStandard, activeAiRun = null, draftKey = QUALIFICATION_STANDARD_NEW_DRAFT_KEY, onCancel, onSubmit, onExtract, submitLabel = "保存草稿" }: { title: string; description?: string; open?: boolean; onExitComplete?: () => void; directory: OrganizationDirectory; displayName: string; saving: boolean; error: string; initialStandard?: QualificationStandard; activeAiRun?: AiRunView | null; draftKey?: string; onCancel: () => void; onSubmit: (form: FormData, files: File[]) => void; onExtract: (files: File[]) => Promise<QualificationStandard | null>; submitLabel?: string; }) {
  const initialLevels = (initialStandard?.levels ?? []).map((item) => item.level).filter((level): level is typeof QUALIFICATION_LEVEL_CODES[number] => isQualificationLevelCode(level));
  const orderedInitialLevels = [...new Set(initialLevels)].sort((left, right) => QUALIFICATION_LEVEL_CODES.indexOf(left) - QUALIFICATION_LEVEL_CODES.indexOf(right));
  const initialMinimum = orderedInitialLevels[0] ?? "L2";
  const initialMaximum = orderedInitialLevels.at(-1) ?? initialMinimum;
  const [memory] = useState(() => readQualificationStandardDraft(draftKey));
  const [step, setStep] = useState(0);
  const [ownerName, setOwnerName] = useState(memory?.ownerName ?? initialStandard?.ownerName ?? displayName);
  const fallbackOrganization = standardOrganizationValue(directory, initialStandard);
  const [organization, setOrganization] = useState<OrganizationSelectionValue>(() => ({
    centerId: memory?.centerId || fallbackOrganization.centerId,
    departmentId: memory?.departmentId || fallbackOrganization.departmentId,
    position: memory?.position || fallbackOrganization.position,
  }));
  const [minimumLevel, setMinimumLevel] = useState(() => validQualificationLevel(memory?.minimumLevel, initialMinimum));
  const [maximumLevel, setMaximumLevel] = useState(() => validQualificationLevel(memory?.maximumLevel, initialMaximum));
  const [extractedLevels, setExtractedLevels] = useState<Array<typeof QUALIFICATION_LEVEL_CODES[number]> | null>(() => {
    const restored = memory?.extractedLevels?.filter(isQualificationLevelCode) ?? [];
    return restored.length ? restored : orderedInitialLevels.length ? orderedInitialLevels : null;
  });
  const [activeLevel, setActiveLevel] = useState(() => validQualificationLevel(memory?.activeLevel, initialMinimum));
  const [drafts, setDrafts] = useState<Record<string, Requirement[]>>(() => Object.keys(memory?.drafts ?? {}).length ? memory!.drafts : initialStandard ? standardDraftsFromExtracted(initialStandard) : {});
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [sourceFileNames, setSourceFileNames] = useState<string[]>(() => memory?.sourceFileNames ?? []);
  const [extracted, setExtracted] = useState<QualificationStandard | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [runKey, setRunKey] = useState(memory?.runKey ?? activeAiRun?.runKey ?? "");
  const [appliedRunKey, setAppliedRunKey] = useState(memory?.appliedRunKey ?? "");
  const [restoredNotice, setRestoredNotice] = useState(() => memory ? "已恢复上次未提交的标准草稿；请继续校对或保存。" : "");
  const appliedRunKeyRef = useRef(memory?.appliedRunKey ?? "");
  const [restoredRun, setRestoredRun] = useState<AiRunView | null>(null);
  const selectedLevels = useMemo(() => {
    if (extractedLevels?.length) return extractedLevels;
    const start = QUALIFICATION_LEVEL_CODES.indexOf(minimumLevel as typeof QUALIFICATION_LEVEL_CODES[number]);
    const end = QUALIFICATION_LEVEL_CODES.indexOf(maximumLevel as typeof QUALIFICATION_LEVEL_CODES[number]);
    return QUALIFICATION_LEVEL_CODES.slice(Math.min(start, end), Math.max(start, end) + 1);
  }, [extractedLevels, maximumLevel, minimumLevel]);
  const visibleLevel = selectedLevels.includes(activeLevel as typeof QUALIFICATION_LEVEL_CODES[number]) ? activeLevel : selectedLevels[0];

  const applyExtractedStandard = useCallback((standard: QualificationStandard, sourceRunKey = "") => {
    const levels = standard.levels
      .map((item) => item.level)
      .filter((level): level is typeof QUALIFICATION_LEVEL_CODES[number] => isQualificationLevelCode(level));
    const ordered = [...new Set(levels)].sort((left, right) => QUALIFICATION_LEVEL_CODES.indexOf(left) - QUALIFICATION_LEVEL_CODES.indexOf(right));
    if (!ordered.length) return false;
    const nextActiveLevel = ordered[0];
    const nextDrafts = standardDraftsFromExtracted(standard);
    setExtractedLevels(ordered);
    setMinimumLevel(ordered[0]);
    setMaximumLevel(ordered.at(-1) ?? ordered[0]);
    setActiveLevel(nextActiveLevel);
    setDrafts(standardDraftsFromExtracted(standard));
    setExtracted(standard);
    const nextOrganization = standardOrganizationValue(directory, standard);
    setOrganization(nextOrganization);
    const effectiveRunKey = sourceRunKey || runKey;
    if (effectiveRunKey) {
      appliedRunKeyRef.current = effectiveRunKey;
      setRunKey(effectiveRunKey);
      setAppliedRunKey(effectiveRunKey);
      updateQualificationStandardDraft(draftKey, {
        centerId: nextOrganization.centerId,
        departmentId: nextOrganization.departmentId,
        position: nextOrganization.position,
        minimumLevel: ordered[0],
        maximumLevel: ordered.at(-1) ?? ordered[0],
        activeLevel: nextActiveLevel,
        extractedLevels: ordered,
        drafts: nextDrafts,
        sourceFileNames,
        runKey: effectiveRunKey,
        appliedRunKey: effectiveRunKey,
      });
    }
    setRestoredNotice(sourceRunKey ? "AI 运行结果已恢复到表单，请校对后保存。" : "");
    return true;
  }, [directory, draftKey, runKey, sourceFileNames]);

  useEffect(() => {
    if (!runKey || runKey === appliedRunKeyRef.current) return;
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      if (!active) return;
      let candidate: AiRunView | null = null;
      try {
        const response = await fetch(`/api/ai-runs?runKey=${encodeURIComponent(runKey)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as { run?: AiRunView };
        candidate = response.ok && payload.run?.runKey === runKey ? payload.run : null;
      } catch {
        candidate = null;
      }
      if (!candidate && activeAiRun?.runKey === runKey) candidate = activeAiRun;
      if (!active || !candidate) return;
      setRestoredRun(candidate);
      if (candidate.status === "succeeded") {
        const standard = standardFromAiRun(candidate);
        if (standard && !applyExtractedStandard(standard, runKey)) setRestoredNotice("AI 已完成，但没有返回可编辑的任职资格等级。");
      } else if (ACTIVE_STANDARD_AI_STATUSES.has(candidate.status)) {
        timer = window.setTimeout(() => { void refresh(); }, 900);
      }
    };
    void refresh();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeAiRun, appliedRunKey, applyExtractedStandard, draftKey, runKey]);

  useEffect(() => {
    const hasContent = Boolean(
      organization.centerId || organization.departmentId || organization.position.trim() || sourceFileNames.length || runKey
      || Object.values(drafts).some((items) => items.some((item) => item.description.trim() || item.code?.trim() || item.name?.trim())),
    );
    if (!hasContent && !memory) return;
    updateQualificationStandardDraft(draftKey, {
      centerId: organization.centerId,
      ownerName,
      departmentId: organization.departmentId,
      position: organization.position,
      minimumLevel,
      maximumLevel,
      activeLevel: visibleLevel,
      extractedLevels,
      drafts,
      sourceFileNames,
      runKey,
      appliedRunKey,
    });
  }, [activeLevel, appliedRunKey, draftKey, drafts, extractedLevels, maximumLevel, memory, minimumLevel, ownerName, organization.centerId, organization.departmentId, organization.position, runKey, sourceFileNames, visibleLevel]);

  function updateMinimumLevel(value: string) {
    const next = value as typeof QUALIFICATION_LEVEL_CODES[number];
    const currentMaximum = QUALIFICATION_LEVEL_CODES.indexOf(maximumLevel as typeof QUALIFICATION_LEVEL_CODES[number]);
    if (QUALIFICATION_LEVEL_CODES.indexOf(next) > currentMaximum) setMaximumLevel(next);
    setExtractedLevels(null);
    setMinimumLevel(next); setActiveLevel(next);
  }
  function updateMaximumLevel(value: string) {
    const next = value as typeof QUALIFICATION_LEVEL_CODES[number];
    const currentMinimum = QUALIFICATION_LEVEL_CODES.indexOf(minimumLevel as typeof QUALIFICATION_LEVEL_CODES[number]);
    if (QUALIFICATION_LEVEL_CODES.indexOf(next) < currentMinimum) setMinimumLevel(next);
    setExtractedLevels(null);
    setMaximumLevel(next); setActiveLevel(next);
  }
  async function extract() {
    if (!sourceFiles.length) return;
    setExtracting(true);
    try {
      const standard = await onExtract(sourceFiles);
      if (!standard) return;
      const latestMemory = readQualificationStandardDraft(draftKey);
      applyExtractedStandard(standard, latestMemory?.runKey || runKey);
    } finally { setExtracting(false); }
  }

  const levelIssues = selectedLevels.flatMap(level => validateQualificationCriteria({
    level, requirements: qualificationCriteriaForSubmission(drafts[level] ?? []),
  }).errors);
  const issues = [
    ...(!organization.centerId || !organization.departmentId ? ["请选择岗位所属的中心和部门。"] : []),
    ...(!organization.position.trim() ? ["请填写岗位名称。"] : []),
    ...(!ownerName.trim() ? ["请填写标准负责人。"] : []), ...levelIssues,
  ];
  return <ModalShell className="q-standard-editor-dialog" size="lg" open={open} onExitComplete={onExitComplete}
    title={title} description={description} onClose={onCancel} busy={saving}
    secondary={<><Button variant="secondary" onClick={onCancel} disabled={saving}>取消</Button>
      {step > 0 && <Button onClick={() => setStep(step - 1)}>上一步</Button>}
      <Button form="q-standard-form" type="submit" value="draft" icon={<Save size={15} />} disabled={saving || extracting}>{submitLabel}</Button></>}
    primary={step < 3 ? <Button key="next" type="button" variant="primary" onClick={() => setStep(step + 1)}>下一步</Button> :
        <Button key="publish" form="q-standard-form" type="submit" value="publish" variant="primary" disabled={Boolean(issues.length) || saving || extracting}>校验并发布</Button>}>
    <form className="q-standard-form" id="q-standard-form" noValidate onSubmit={event => {
    event.preventDefault();
    if (saving) return;
    const publish = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "publish";
    if (publish && issues.length) { setStep(3); return; }
    const form = new FormData(event.currentTarget);
    form.set("publish", String(publish));
    form.set("ownerName", ownerName.trim());
    form.set("minimumLevel", minimumLevel); form.set("maximumLevel", maximumLevel);
    form.set("aiApplied", String(Boolean(extracted || appliedRunKey)));
    selectedLevels.forEach(level => {
      form.append("qualificationLevel", level);
      form.set(`criteria:${level}`, JSON.stringify(qualificationCriteriaForSubmission(drafts[level] ?? [])));
    });
    onSubmit(form, sourceFiles);
  }}>
    <div className="q-standard-form-body">
      <QualificationEditorSteps active={step} onChange={setStep} />
      <div className="q-form-stage" hidden={step !== 0}>
    <OrganizationSelectionFields directory={directory} forStandard initial={{ ...organization, position: organization.position }} key={extracted?.id ?? initialStandard?.id ?? "manual"} onChange={setOrganization} />
        <label><span>标准负责人 *</span><input name="ownerName" value={ownerName} maxLength={160} onChange={event => setOwnerName(event.target.value)} required /></label>
        <div className="q-range-fields"><label><span>任职资格下限 *</span><ChoiceSelect aria-label="任职资格下限" value={minimumLevel} options={QUALIFICATION_LEVEL_CODES.map((level) => ({ value: level, label: level }))} onValueChange={updateMinimumLevel} /></label><label><span>任职资格上限 *</span><ChoiceSelect aria-label="任职资格上限" value={maximumLevel} options={QUALIFICATION_LEVEL_CODES.map((level) => ({ value: level, label: level }))} onValueChange={updateMaximumLevel} /></label></div>
      </div>
      <div className="q-form-stage" hidden={step !== 1}>
    <section className="q-standard-source full"><header><h3>上传任职资格标准文件</h3></header><div><input accept={supportedMaterialExtensions} aria-label="上传任职资格标准文件" multiple onChange={(event) => { const files = Array.from(event.target.files ?? []).slice(0, 5); setSourceFiles(files); setSourceFileNames(files.map((file) => file.name)); setExtracted(null); setExtractedLevels(null); setRestoredNotice(""); }} type="file" /> <Button variant="secondary" className="q-secondary-button" disabled={!sourceFiles.length || extracting} onClick={() => void extract()} type="button">{extracting ? "正在提取…" : "AI 提取并回填"}</Button></div>{(sourceFiles.length > 0 || sourceFileNames.length > 0) && <small>{(sourceFiles.length ? sourceFiles.map((file) => file.name) : sourceFileNames).join(" · ")}{!sourceFiles.length && sourceFileNames.length ? " · 已恢复文件记录，请重新选择文件可再次提取" : ""}</small>}{restoredNotice && <p className="q-standard-memory" role="status">{restoredNotice}</p>}{restoredRun && ACTIVE_STANDARD_AI_STATUSES.has(restoredRun.status) && <p className="q-standard-memory" role="status">AI 后台提取中…</p>}{extracted && <p className="q-standard-extracted">{extracted.position} · {extracted.levels.map((level) => level.level).join(" / ")} · 已回填待校对</p>}</section>
      </div>
      <div className="q-form-stage" hidden={step !== 2}>
    <div className="q-standard-submission-model full"><header><h3>资格条目</h3></header><nav aria-label="切换任职资格等级" className="q-level-editor-tabs">{selectedLevels.map((level) => <CardButton aria-current={visibleLevel === level ? "page" : undefined} className={visibleLevel === level ? "is-active" : ""} key={level} onClick={() => setActiveLevel(level)} type="button">{level}<small>{qualificationCriteriaForSubmission(drafts[level] ?? []).length} 项已填</small></CardButton>)}</nav><QualificationCriteriaEditor level={visibleLevel} onChange={(requirements) => setDrafts((current) => ({ ...current, [visibleLevel]: requirements }))} requirements={drafts[visibleLevel] ?? createQualificationCriteriaDraft(visibleLevel)} /></div>
      </div>
      {step === 3 && <QualificationReadiness issues={issues} description="" />}
      {error && <p className="q-form-error full" role="alert">{error}</p>}
    </div>
  </form></ModalShell>;
}

export function QualificationWorkspace({
  displayName,
  role,
  canUseFormalReview = role === "owner" || role === "department_manager",
  canSetKeyRole,
  canCreateRecruitmentPosition,
  initialSearch = "",
  organizationDirectory,
}: QualificationHandoffAccess & {
  canUseFormalReview?: boolean;
  initialSearch?: string;
  displayName: string;
  role: string;
  organizationDirectory: OrganizationDirectory;
}) {
  const dialogs = useDialogs();
  const ownerAuthority = hasQualificationOwnerAuthority(role);
  const canStartFormalReview = canUseFormalReview && role !== "department_manager";
  const location = useSyncExternalStore(subscribeToQualificationLocation, qualificationLocation, () => initialSearch ? "?" + initialSearch : "");
  const url = new URL("/qualification" + location, "https://forge.local");
  const activeModule = qualificationModuleAt(url, canUseFormalReview);
  const sourceReviewId = activeModule === "idp" ? url.searchParams.get("reviewId") || "" : "";
  const [data, setData] = useState<QualificationWorkspaceData | null>(null);
  const [selectedStandardId, setSelectedStandardId] = useState(() => new URLSearchParams(initialSearch).get("standardId") || "");
  const [summaryId, setSummaryId] = useState("");
  const [standardReturnId, setStandardReturnId] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [uploadFor, setUploadFor] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<QualificationReceipt | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [selectedIdpId, setSelectedIdpId] = useState("");
  const [idpPickerOpen, setIdpPickerOpen] = useState(false);
  const [formalReviewEmployeeId, setFormalReviewEmployeeId] = useState("");
  const [editor, setEditor] = useState<EditorKind>(null);
  const [busy, setBusy] = useState("");
  const [uploadProgress, setUploadProgress] = useState("");
  const [error, setError] = useState("");
  useTransientToast(error, "error", { key: "qualification-workspace-error" });
  const [qualificationRequest, setQualificationRequest] = useState<QualificationGenerationRequest | null>(null);
  const [qualificationRun, setQualificationRun] = useState<AiRunView | null>(null);
  const [qualificationRunBusy, setQualificationRunBusy] = useState(false);
  const [qualificationStartSignal, setQualificationStartSignal] = useState(0);
  const qualificationDockVisible = qualificationRequest && generationModules[qualificationRequest.action] === activeModule;
  const [standardQuery, setStandardQuery] = useState("");
  const [standardCenter, setStandardCenter] = useState("");
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [storedDepartmentFilter, setDepartmentFilter] = useReportChoice("qualificationDepartment");
  const departmentFilter = storedDepartmentFilter || "全部部门";
  const [selectedTrashType, setSelectedTrashType] = useState<QualificationEntityType | null>(null);
  const [collapsedStandardGroups, setCollapsedStandardGroups] = useState<Set<string>>(() => new Set());
  const [collapsedStandardDepartments, setCollapsedStandardDepartments] = useState<Set<string>>(() => new Set());
  const savingRef = useRef(false);
  const standardExtractionResolverRef = useRef<((standard: QualificationStandard | null, runKey?: string) => void) | null>(null);
  const qualificationRunDockRef = useRef<HTMLElement>(null);
  const standardContent = useRef<HTMLElement>(null);

  function setActiveModule(view: ModuleId) {
    if (view === "reviews" && !canUseFormalReview) return;
    const next = qualificationModuleHref(new URL("/qualification" + qualificationLocation(), window.location.origin), view);
    if (next === window.location.pathname + qualificationLocation()) return;
    window.history.pushState(window.history.state, "", next);
    window.dispatchEvent(new Event("forge-workspace-view"));
    setSummaryId(""); setArchiveOpen(false); setUploadFor(null); setReceipt(null);
    if (view !== "reviews") setFormalReviewEmployeeId("");
    setIdpPickerOpen(false);
    if (view === "trash") setSelectedTrashType(null);
  }

  useSectionNavigation("/qualification", value => {
    setActiveModule(qualificationModuleAt({ searchParams: new URLSearchParams({ tab: value }), hash: "" }, canUseFormalReview));
  });

  function followModuleLink(event: MouseEvent<HTMLAnchorElement>, view: ModuleId) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setActiveModule(view);
  }

  function clearIdpEntry() {
    if (!sourceReviewId) return;
    const next = new URL(window.location.href);
    next.searchParams.delete("reviewId");
    window.history.replaceState(window.history.state, "", next.pathname + next.search + next.hash);
    window.dispatchEvent(new Event("forge-workspace-view"));
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/qualification", { cache: "no-store" }).then(async (response) => {
      const json = await readQualificationJson(response);
      if (!response.ok) throw new Error(qualificationErrorMessage(json, "任职资格数据加载失败。"));
      return normalizeWorkspace(json);
    }).then((workspace) => {
      if (!active || !workspace) return;
      setData(workspace); setSelectedEmployeeId(workspace.employees[0]?.id ?? ""); setSelectedIdpId(workspace.idps[0]?.id ?? "");
    }).catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : "任职资格数据加载失败。"));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!qualificationDockVisible || qualificationStartSignal === 0) return;
    const frame = window.requestAnimationFrame(() => {
      scrollElementIntoView(qualificationRunDockRef.current, { behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [qualificationDockVisible, qualificationStartSignal]);

  async function persist(next: QualificationWorkspaceData, message = "修改已保存。", rebase?: WorkspaceRebase) {
    if (savingRef.current) return null;
    savingRef.current = true;
    const previous = data;
    let fallback = previous;
    let candidate = next;
    let patchBase = previous;
    // Use the version carried by the workspace being saved. During a chained
    // action (create a record, then upload its attachment) React state may
    // still point at the pre-create workspace; using that stale closure turns
    // the attachment save into a false optimistic-lock conflict.
    let expectedVersion = next.version ?? data?.version;
    setBusy("saving"); setError(""); setData(candidate);
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await fetch("/api/qualification", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(ownerAuthority && patchBase
            ? { patch: createOwnerWorkspacePatch(patchBase, candidate), expectedVersion }
            : { workspace: candidate, expectedVersion }),
        });
        const json = await readQualificationJson(response);
        if (response.status === 409 && rebase && attempt < 2) {
          const latestResponse = await fetch("/api/qualification", { cache: "no-store" });
          const latestJson = await readQualificationJson(latestResponse);
          const latest = latestResponse.ok ? normalizeWorkspace(latestJson) : null;
          if (!latest) throw new Error(qualificationErrorMessage(latestJson, "无法读取最新任职资格数据，请稍后重试。"));
          fallback = latest;
          const rebased = rebase(latest);
          if (!rebased) {
            setData(latest); dialogs.notify(message, "success"); return latest;
          }
          candidate = rebased;
          patchBase = latest;
          expectedVersion = latest.version;
          setData(candidate);
          continue;
        }
        if (!response.ok) throw new Error(qualificationErrorMessage(json, "保存失败，请稍后重试。"));
        const saved = normalizeWorkspace(json);
        if (!saved) throw new Error("服务端未返回保存后的任职资格记录，请刷新核对。");
        setData(saved); dialogs.notify(message, "success"); return saved;
      }
      throw new Error("任职资格数据连续发生更新，请稍后重试。");
    } catch (cause) {
      setData(fallback); setError(cause instanceof Error ? cause.message : "保存失败，请稍后重试。"); return null;
    } finally {
      savingRef.current = false; setBusy("");
    }
  }
  async function saveQualificationProfile(event: FormEvent<HTMLFormElement>, employee: QualificationEmployee) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(`profile:${employee.id}`); setError("");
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
      const json = await readQualificationJson(response);
      const workspace = response.ok ? normalizeWorkspace(json) : null;
      if (!workspace) throw new Error(qualificationErrorMessage(json, "员工职级与申报认证等级保存失败。"));
      setData(workspace);
      dialogs.notify(`${employee.name}的职级与申报认证等级已保存。`, "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "员工职级与申报认证等级保存失败。");
    } finally {
      setBusy("");
    }
  }
  function launchQualificationGeneration(
    action: QualificationGenerationAction,
    input: Record<string, unknown>,
    workspace: QualificationWorkspaceData | null = data,
    source: QualificationGenerationRequest["source"] = "provider",
    draftKey?: string,
  ) {
    if (!workspace) return false;
    if (qualificationRunBusy) {
      setError("已有任职资格生成任务正在运行，请在任务完成后重试。");
      return false;
    }
    setError("");
    setQualificationRun(null);
    setQualificationRequest({ action, draftKey, input, source, workspaceVersion: workspace.version });
    setQualificationStartSignal((current) => current + 1);
    return true;
  }

  function dismissQualificationRun() {
    standardExtractionResolverRef.current?.(null);
    standardExtractionResolverRef.current = null;
    setQualificationRequest(null);
    setQualificationRun(null);
    setQualificationRunBusy(false);
  }

  async function deliverQualificationResult(run: AiRunView) {
    const output = objectRecord(run.outputSnapshot);
    const result = objectRecord(output?.result);
    const action = String(output?.action ?? qualificationRequest?.action ?? "") as QualificationGenerationAction;
    if (!result || !["standard", "profile", "idp"].includes(action)) {
      setError("AI 已完成运行，但返回结果无法交付到任职资格工具。请使用原输入重试。");
      return;
    }
    if (action === "standard") {
      const standard = result as unknown as QualificationStandard;
      if (!Array.isArray(standard.levels)) {
        setError("AI 未返回可编辑的任职资格等级，请补充材料后重试。");
        standardExtractionResolverRef.current?.(null);
      } else {
        standardExtractionResolverRef.current?.(standard, run.runKey);
        dialogs.notify("AI 提取结果已回填表单，请校对后保存草稿。", "success");
      }
      standardExtractionResolverRef.current = null;
      dismissQualificationRun();
      return;
    }
    if (!data) return;
    const entityId = typeof result.id === "string" ? result.id : "";
    if (!entityId) {
      setError("AI 返回结果缺少业务记录标识，未写入当前工具。");
      return;
    }
    if (action === "idp") {
      const saved = await persistIdp(result as unknown as QualificationIdp, qualificationRequest?.workspaceVersion ?? data.version,
        "AI 发展计划已回填，请校对责任人和截止日期。");
      if (saved) dismissQualificationRun();
      return;
    }
    const next = cloneWorkspace(data);
    const index = next.employees.findIndex((item) => item.id === entityId);
    if (index < 0) { setError("AI 结果对应的员工档案已不存在，未执行回填。"); return; }
    next.employees[index] = { ...next.employees[index], ...result } as QualificationEmployee;
    setSelectedEmployeeId(entityId);
    if (activeModule === "employees") setArchiveOpen(true);
    const saved = await persist(next, "AI 结果已回填员工档案，请继续校对。");
    if (saved) dismissQualificationRun();
  }

  const selectedStandard = data?.standards.find((item) => item.id === selectedStandardId);
  const summary = data?.standards.find(item => item.id === summaryId);
  const selectedEmployee = data?.employees.find((item) => item.id === selectedEmployeeId) ?? data?.employees[0];
  const selectedIdp = sourceReviewId ? data?.idps.find(plan => plan.reviewId === sourceReviewId)
    : data?.idps.find((item) => item.id === selectedIdpId) ?? data?.idps[0];
  const historicalTalentPlan = selectedIdp?.source?.type === "talent_assessment";
  const idpCandidates = data ? availableIdpCandidates(data) : [];
  const handoffCandidate = sourceReviewId ? idpCandidates.find(candidate => candidate.reviewId === sourceReviewId) : undefined;
  const visibleModules = primaryModules.filter((item) => item.id !== "reviews" || canUseFormalReview);
  const activePrimary = visibleModules.find((item) => item.id === activeModule);
  const standardCenters = useMemo(() => [...new Set((data?.standards ?? []).map(
    standard => standardOrganizationLocation(standard, organizationDirectory).center,
  ))].sort((left, right) => left.localeCompare(right, "zh-CN")), [data?.standards, organizationDirectory]);
  const filteredStandards = useMemo(() => {
    const query=standardQuery.trim().toLowerCase(),standards=data?.standards ?? [];
    return standards.filter(item=>{
      const location=standardOrganizationLocation(item,organizationDirectory);
      return (!standardCenter || location.center === standardCenter) &&
        (!query || [location.center,location.department,item.jobFamily,item.position,item.version].join(" ").toLowerCase().includes(query));
    });
  },[data?.standards,organizationDirectory,standardCenter,standardQuery]);
  const standardGroups = useMemo(() => {
    const grouped = new Map<string, Map<string, QualificationStandard[]>>();
    filteredStandards.forEach((item) => {
      const location = standardOrganizationLocation(item, organizationDirectory);
      const departments = grouped.get(location.center) ?? new Map<string, QualificationStandard[]>();
      departments.set(location.department, [...(departments.get(location.department) ?? []), item]);
      grouped.set(location.center, departments);
    });
    const requested = (data?.standardGroupOrder ?? []).map((item) => item.split("/")[0].trim()).filter(Boolean);
    const order = [...requested.filter((key, index) => grouped.has(key) && requested.indexOf(key) === index), ...[...grouped.keys()].filter((key) => !requested.includes(key))];
    return order.map((center) => ({ center, departments: [...(grouped.get(center) ?? new Map<string, QualificationStandard[]>()).entries()].sort(([left], [right]) => left.localeCompare(right, "zh-CN")).map(([department, standards]) => ({ department, standards })) }));
  }, [data?.standardGroupOrder, filteredStandards, organizationDirectory]);
  const [employeeDepartmentFilter, setEmployeeDepartmentFilter] = useState("全部部门");
  const [employeePage, setEmployeePage] = useState(1);
  const filteredEmployees = useMemo(() => { const query = employeeQuery.trim().toLowerCase(); return (data?.employees ?? []).filter((item) => (employeeDepartmentFilter === "全部部门" || item.department === employeeDepartmentFilter) && (!query || `${item.name} ${item.employeeNo ?? ""} ${item.department} ${item.position}`.toLowerCase().includes(query))); }, [data?.employees, employeeDepartmentFilter, employeeQuery]);

  function toggleStandardGroup(group: string) {
    setCollapsedStandardGroups((current) => { const next = new Set(current); if (next.has(group)) next.delete(group); else next.add(group); return next; });
  }
  function toggleStandardDepartment(key: string) {
    setCollapsedStandardDepartments((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }

  async function uploadMaterial(entityId: string, file: File, sourceData = data, generateProfile = true) {
    if (!sourceData) return;
    setBusy("upload-employee"); setUploadProgress("正在准备附件"); setError("");
    try {
      const extraction = await extractQualificationMaterial(file);
      setUploadProgress("正在上传 0%");
      const remote = await uploadQualificationAttachment(file, "employee", entityId, extraction.material.content, (progress) => setUploadProgress(`正在上传 ${progress}%`));
      const fallbackMaterial = materialFallback(extraction.material);
      const material: QualificationMaterial = {
        ...fallbackMaterial,
        id: String(remote.id ?? fallbackMaterial.id),
        name: String(remote.name ?? fallbackMaterial.name),
        size: Number(remote.size ?? fallbackMaterial.size),
        type: String(remote.type ?? fallbackMaterial.type),
        status: String(remote.status) === "failed" ? "failed" : "needs-review",
        excerpt: String(remote.excerpt ?? fallbackMaterial.excerpt),
        objectKey: String(remote.objectKey ?? ""),
        uploadedAt: String(remote.uploadedAt ?? fallbackMaterial.uploadedAt),
      };
      const next = cloneWorkspace(sourceData);
      const employee = next.employees.find((item) => item.id === entityId); if (!employee) throw new Error("没有找到要更新的员工档案。");
      setUploadProgress("附件已上传");
      employee.materials.push(material);
      employee.updatedAt = new Date().toISOString();
      const saved = await persist(next, extraction.extracted
        ? "附件已上传。AI 完成后会自动补入档案空白字段，请直接在员工档案中校对。"
        : "附件已上传，但未能提取到可分析正文；发起评审时系统会标记该材料为证据不足。");
      if (!saved && material.objectKey) {
        await fetch(`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`, { method: "DELETE" }).catch(() => undefined);
      }
      const savedEmployee = saved?.employees.find((item) => item.id === entityId);
      if (saved && savedEmployee && generateProfile && extraction.extracted && extraction.material.content) {
        if (launchQualificationGeneration("profile", {
          employee: savedEmployee,
          text: extraction.material.content,
        }, saved)) dialogs.notify("员工档案 AI 运行已登记；完成后会直接回填空白字段。", "info");
      }
      return saved ? { workspace: saved, content: extraction.material.content, extracted: extraction.extracted } : null;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "附件处理失败，可改用手动填写。"); return null; } finally { setBusy(""); setUploadProgress(""); }
  }

  async function deleteMaterial(entityId: string, material: QualificationMaterial) {
    if (!data || !(await dialogs.confirm({
      title: `删除附件“${material.name}”？`,
      description: "删除后将无法恢复。",
      confirmLabel: "删除附件",
      tone: "danger",
    }))) return;
    const next = cloneWorkspace(data);
    const employee = next.employees.find((item) => item.id === entityId);
    if (!employee) return;
    employee.materials = employee.materials.filter((item) => item.id !== material.id);
    employee.updatedAt = new Date().toISOString();
    const saved = await persist(next, "附件已删除。");
    if (!saved || !material.objectKey || collectObjectKeys(next).has(material.objectKey)) return;
    await fetch(`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`, { method: "DELETE" }).catch(() => undefined);
  }

  async function confirmMaterial(entityId: string, materialId: string) {
    if (!data) return;
    const next = cloneWorkspace(data);
    const material = next.employees.find((item) => item.id === entityId)?.materials.find((item) => item.id === materialId);
    if (!material) return;
    material.status = "ready";
    await persist(next, "已确认归档。");
  }

  function addAudit(next: QualificationWorkspaceData, action: string, entityType: QualificationEntityType, entityId: string, detail: string) {
    next.audit.unshift({ id: `AUD-${crypto.randomUUID()}`, actor: displayName, action, entityType, entityId, detail, createdAt: new Date().toISOString() });
  }

  async function moveToTrash(entityType: QualificationEntityType, entityId: string) {
    if (!data) return;
    const title = qualificationEntityTitle(data, entityType, entityId);
    if (!title) return;
    if (!(await dialogs.confirm({
      title: `将“${title}”移入回收站？`,
      description: "移入后可在回收站恢复。",
      confirmLabel: "移入回收站",
      tone: "danger",
    }))) return;
    const deletedAt = new Date().toISOString();
    const trashId = `QTR-${crypto.randomUUID()}`;
    const buildDeletion: WorkspaceRebase = (workspace) => {
      const currentTitle = qualificationEntityTitle(workspace, entityType, entityId);
      if (!currentTitle) return null;
      const currentRelatedCount = qualificationRelatedCount(workspace, entityType, entityId);
      const currentRelatedNote = currentRelatedCount ? `；${currentRelatedCount} 条关联历史记录保留并继续使用锁定信息` : "";
      const next = cloneWorkspace(workspace);
      const common = { id: trashId, entityId, deletedAt, deletedBy: displayName };
      next.trash = next.trash.filter((item) => item.entityType !== entityType || item.entityId !== entityId);
      if (entityType === "standard") {
        const index = next.standards.findIndex((item) => item.id === entityId); if (index < 0) return null;
        const [snapshot] = next.standards.splice(index, 1);
        next.trash.unshift({ ...common, entityType, title: currentTitle, snapshot });
      } else if (entityType === "employee") {
        const index = next.employees.findIndex((item) => item.id === entityId); if (index < 0) return null;
        const [snapshot] = next.employees.splice(index, 1);
        next.idps.filter((item) => item.employeeId === entityId).forEach((item) => { item.employeeName = snapshot.name; item.employeePosition = snapshot.position; });
        next.trash.unshift({ ...common, entityType, title: currentTitle, snapshot });
      } else if (entityType === "review") {
        const index = next.reviews.findIndex((item) => item.id === entityId); if (index < 0) return null;
        const [snapshot] = next.reviews.splice(index, 1);
        const employee = snapshot.employeeSnapshot ?? next.employees.find((item) => item.id === snapshot.employeeId);
        next.idps.filter((item) => item.reviewId === entityId).forEach((item) => { item.employeeName = employee?.name ?? item.employeeName; item.employeePosition = employee?.position ?? item.employeePosition; item.targetLevel = snapshot.targetLevel; });
        next.trash.unshift({ ...common, entityType, title: currentTitle, snapshot });
      } else {
        const index = next.idps.findIndex((item) => item.id === entityId); if (index < 0) return null;
        const [snapshot] = next.idps.splice(index, 1);
        next.trash.unshift({ ...common, entityType, title: currentTitle, snapshot });
      }
      addAudit(next, "move_to_trash", entityType, entityId, `${currentTitle}${currentRelatedNote}`);
      return next;
    };
    const next = buildDeletion(data);
    if (!next) return;
    const saved = await persist(next, `${entityTypeLabels[entityType]}已移入回收站。`, buildDeletion);
    if (!saved) return;
    if (entityType === "standard") setSelectedStandardId(saved.standards[0]?.id ?? "");
    else if (entityType === "employee") setSelectedEmployeeId(saved.employees[0]?.id ?? "");
    else if (entityType === "idp") setSelectedIdpId(saved.idps[0]?.id ?? "");
  }

  async function restoreTrash(item: QualificationTrashItem) {
    if (!data) return;
    const next = cloneWorkspace(data);
    if (item.entityType === "standard") {
      if (next.standards.some((entry) => entry.id === item.entityId)) { setError("同一标准已经存在，不能重复恢复。"); return; }
      next.standards.unshift(item.snapshot);
    } else if (item.entityType === "employee") {
      if (next.employees.some((entry) => entry.id === item.entityId)) { setError("同一员工档案已经存在，不能重复恢复。"); return; }
      next.employees.unshift(item.snapshot);
    } else if (item.entityType === "review") {
      if (next.reviews.some((entry) => entry.id === item.entityId)) { setError("同一资格评审已经存在，不能重复恢复。"); return; }
      next.reviews.unshift(item.snapshot);
    } else {
      if (next.idps.some((entry) => entry.id === item.entityId)) { setError("同一发展计划已经存在，不能重复恢复。"); return; }
      next.idps.unshift(item.snapshot);
    }
    next.trash = next.trash.filter((entry) => entry.entityType !== item.entityType || entry.entityId !== item.entityId);
    addAudit(next, "restore_from_trash", item.entityType, item.entityId, `恢复：${item.title}`);
    const saved = await persist(next, `${entityTypeLabels[item.entityType]}已恢复。`);
    if (!saved) return;
    if (item.entityType === "standard") setSelectedStandardId(item.entityId);
    else if (item.entityType === "employee") setSelectedEmployeeId(item.entityId);
    else if (item.entityType === "idp") setSelectedIdpId(item.entityId);
  }

  async function purgeTrash(item: QualificationTrashItem) {
    if (!data || !(await dialogs.confirm({
      title: `彻底删除“${item.title}”？`,
      description: "彻底删除后无法恢复。",
      confirmLabel: "彻底删除",
      tone: "danger",
    }))) return;
    const objectKeys = collectObjectKeys(item.snapshot);
    setBusy("purge-trash"); setError("");
    try {
      const response = await fetch("/api/qualification", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trashId: item.id, entityType: item.entityType, entityId: item.entityId }),
      });
      const json = await readQualificationJson(response);
      if (!response.ok) throw new Error(qualificationErrorMessage(json, "彻底删除失败，请刷新后重试。"));
      const saved = normalizeWorkspace(json);
      if (!saved || saved.trash.some((entry) => entry.entityType === item.entityType && entry.entityId === item.entityId)) {
        throw new Error("服务端未确认删除结果，请刷新后重试。");
      }
      setData(saved);
      dialogs.notify(`${entityTypeLabels[item.entityType]}已彻底删除。`, "success");
      const referencedKeys = collectObjectKeys(saved);
      await Promise.all([...objectKeys].filter((key) => !referencedKeys.has(key)).map((key) =>
        fetch(`/api/qualification/files?key=${encodeURIComponent(key)}`, { method: "DELETE" }).catch(() => undefined)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "彻底删除失败，请刷新后重试。");
    } finally {
      setBusy("");
    }
  }

  async function resetQualificationEmployee(employee: QualificationEmployee) {
    if (!data || !employee.employeeRecordId) return;
    const confirmed = await dialogs.confirm({
      title: "复位任职资格",
      description: "将清空当前认证等级、申报等级、资格历史、进行中的 AI 预评和 IDP。",
      confirmLabel: "确认复位",
      cancelLabel: "保留现状",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(`reset:${employee.id}`);
    setError("");
    try {
      const response = await fetch("/api/qualification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_qualification",
          qualificationEmployeeId: employee.id,
          employeeRecordId: employee.employeeRecordId,
          expectedWorkspaceVersion: data.version,
        }),
      });
      const json = await readQualificationJson(response);
      const workspace = response.ok ? normalizeWorkspace(json) : null;
      if (!workspace) throw new Error(qualificationErrorMessage(json, "员工任职资格复位失败。"));
      setData(workspace);
      setSelectedEmployeeId(employee.id);
      dialogs.notify(`${employee.name}的任职资格已复位。`, "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "员工任职资格复位失败。");
    } finally {
      setBusy("");
    }
  }

  async function purgeAllTrash() {
    if (!data?.trash.length || !(await dialogs.confirm({
      title: `彻底删除回收站中的 ${data.trash.length} 条记录？`,
      description: "将永久删除回收站中的记录，操作无法恢复。",
      confirmLabel: "清空回收站",
      tone: "danger",
    }))) return;
    setBusy("purge-all-trash");
    setError("");
    let latest = data;
    let successCount = 0;
    let failureCount = 0;
    const objectKeys = new Set<string>();
    try {
      for (const item of data.trash) {
        try {
          const response = await fetch("/api/qualification", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trashId: item.id, entityType: item.entityType, entityId: item.entityId }),
          });
          const json = await readQualificationJson(response);
          if (!response.ok) throw new Error(qualificationErrorMessage(json, "彻底删除失败。"));
          const saved = normalizeWorkspace(json);
          if (!saved || saved.trash.some((entry) => entry.entityType === item.entityType && entry.entityId === item.entityId)) throw new Error("服务端未确认删除结果。");
          collectObjectKeys(item.snapshot, objectKeys);
          latest = saved;
          successCount += 1;
        } catch {
          failureCount += 1;
        }
      }
      setData(latest);
      const referencedKeys = collectObjectKeys(latest);
      await Promise.all([...objectKeys].filter((key) => !referencedKeys.has(key)).map((key) =>
        fetch(`/api/qualification/files?key=${encodeURIComponent(key)}`, { method: "DELETE" }).catch(() => undefined)));
      if (successCount) dialogs.notify(`已彻底删除 ${successCount} 条任职资格回收记录。`, "success");
      if (failureCount) setError(`${failureCount} 条记录未能删除，已保留在回收站，请刷新后重试。`);
    } finally {
      setBusy("");
    }
  }


  async function extractStandardSource(files: File[]) {
    if (!files.length) return null;
    setBusy("正在读取任职资格标准并提取结构…"); setError("");
    try {
      const extracted = await Promise.all(files.map((file) => extractQualificationMaterial(file)));
      const materials = extracted.filter((item) => item.extracted).map((item) => item.material);
      if (!materials.length) {
        throw new Error("未从所选文件中提取到可读取文字。请上传可复制文字的 PDF、DOCX、XLSX、PPTX、TXT、CSV、JSON、XML、RTF、LOG 或 EML；扫描件请先 OCR。");
      }
      const launched = launchQualificationGeneration("standard", {
        codeReferences: qualificationCapabilityCodeReferences(data?.standards ?? []),
        materials,
        attachments: materials,
        text: materials.map((material) => material.content || material.excerpt || "").join("\n\n"),
      }, data, "provider", editor === "standard-version" && selectedStandard ? `version:${selectedStandard.id}` : QUALIFICATION_STANDARD_NEW_DRAFT_KEY);
      if (!launched) return null;
      dialogs.notify("AI 正在提取任职资格标准，完成后会直接回填当前表单。", "info");
      return await new Promise<QualificationStandard | null>((resolve) => {
        standardExtractionResolverRef.current = resolve;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "任职资格标准提取失败。");
      return null;
    } finally { setBusy(""); }
  }

  function criteriaFromForm(form: FormData, level: string) {
    try {
      const raw = JSON.parse(String(form.get(`criteria:${level}`) ?? "[]")) as unknown;
      if (!Array.isArray(raw)) return [];
      return raw.flatMap((value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const item = value as Record<string, unknown>;
        const category = String(item.category ?? "");
        if (category !== "key-difference" && category !== "key-capability" && category !== "key-contribution") return [];
        const description = String(item.description ?? "").trim();
        if (!description) return [];
        const sourceId = String(item.id ?? "");
        return [{
          id: sourceId && !sourceId.startsWith("DRAFT-") ? sourceId : crypto.randomUUID(),
          category,
          groupCode: String(item.groupCode ?? "").trim(),
          dimension: String(item.dimension ?? "").trim(),
          code: String(item.code ?? "").trim(),
          name: String(item.name ?? "").trim(),
          description,
          evidence: String(item.evidence ?? "").trim(),
        } satisfies Requirement];
      });
    } catch {
      return [];
    }
  }

  function nextStandardVersion(source: QualificationStandard) {
    const parsed = /^V?(\d+)(?:\.(\d+))?$/iu.exec(source.version.trim());
    const major = Number(parsed?.[1] ?? 1);
    const siblingMinors = (data?.standards ?? []).flatMap((standard) => {
      if (standard.position !== source.position || standard.jobFamily !== source.jobFamily) return [];
      const version = /^V?(\d+)(?:\.(\d+))?$/iu.exec(standard.version.trim());
      return Number(version?.[1]) === major ? [Number(version?.[2] ?? 0)] : [];
    });
    return `V${major}.${Math.max(0, ...siblingMinors) + 1}`;
  }
  async function saveStandard(form: FormData) {
    if (!data || savingRef.current) return;
    const base = editor === "standard" ? undefined : selectedStandard;
    if ((editor === "standard-version" && base?.status !== "published") || (editor === "standard-draft" && base?.status !== "draft")) return;
    const publish = form.get("publish") === "true";
    const position = String(form.get("position") ?? "").trim(), ownerName = String(form.get("ownerName") ?? "").trim();
    const center = organizationDirectory.centers.find(item => item.id === form.get("centerId") && item.status === "active");
    const department = organizationDirectory.departments.find(item => item.id === form.get("department") && item.centerId === center?.id && item.status === "active");
    const levels = form.getAll("qualificationLevel").map(String).filter(isQualificationLevelCode).map(level => {
      const original = base?.levels.find(item => item.level === level);
      return { ...original, level, summary: original?.summary || `${position} ${level} 任职资格要求`, requirements: criteriaFromForm(form, level) };
    });
    if (!center || !department || !position || !ownerName || !levels.length || levels.some(level => !level.requirements.length)) {
      setError("请选择中心和部门，填写岗位、标准负责人，并为所选的每个等级至少填写一项要求。"); return;
    }
    if (publish) {
      const problems = levels.flatMap(level => validateQualificationCriteria(level).errors);
      if (problems.length) { setError(problems.join(" ")); return; }
    }
    const positionId = organizationDirectory.positions.find(item => item.centerId === center.id && item.departmentId === department.id && item.label === position && item.status === "active")?.id;
    const versioned = editor === "standard-version" && base;
    const draft = editor === "standard-draft" && base;
    const extracted = form.get("aiApplied") === "true";
    const item: QualificationStandard = {
      ...base, id: draft ? draft.id : `STD-${crypto.randomUUID()}`, centerId: center.id, centerName: center.label,
      departmentId: department.id, departmentName: department.label, position, positionId, ownerName, jobFamily: `${center.label} / ${department.label}`,
      sequenceCode: base?.sequenceCode ?? "P", sequenceName: base?.sequenceName ?? "专业序列",
      version: versioned ? nextStandardVersion(versioned) : (base?.version ?? "V1.0"),
      status: publish ? "published" : "draft", levels, attachments: base?.attachments ?? [], updatedAt: new Date().toISOString(),
      sourceName: versioned ? `基于 ${versioned.version} 创建新版本` : extracted ? "AI 提取后人工确认" : base?.sourceName ?? "手工录入",
      sourceNote: extracted ? "来源文件用于提取，资格条目经人工校对。" : base?.sourceNote,
    };
    const next = cloneWorkspace(data);
    if (draft) next.standards = next.standards.map(standard => standard.id === draft.id ? item : standard);
    else next.standards.unshift(item);
    const title = publish ? "标准版本已发布" : versioned ? "新版本草稿已创建" : draft ? "标准草稿已更新" : "标准草稿已创建";
    addAudit(next, publish ? "publish_standard" : versioned ? "create_standard_version" : draft ? "update_standard" : "create_standard",
      "standard", item.id, `${title} · ${position} · ${item.version}${versioned ? ` · 来源 ${versioned.id}` : ""}`);
    const saved = await persist(next, title + "。");
    const confirmed = saved?.standards.find(standard => standard.id === item.id && standard.status === item.status);
    if (!confirmed) { if (saved) setError("服务端未返回本次保存的标准版本，请刷新核对。"); return; }
    clearQualificationStandardDraft(base ? `${draft ? "draft" : "version"}:${base.id}` : QUALIFICATION_STANDARD_NEW_DRAFT_KEY);
    setEditor(null); setSelectedStandardId(""); setActiveModule("standards");
    setReceipt({ title, rows: [["岗位", confirmed.position], ["版本", confirmed.version], ["状态", publish ? "已发布" : "草稿"]],
      next: { label: "查看标准", action: () => setSummaryId(confirmed.id) } });
  }
  async function publishStandard() {
    if (!data || !selectedStandard) return; const next = cloneWorkspace(data); const item = next.standards.find((entry) => entry.id === selectedStandard.id); if (!item) return;
    const errors = item.levels.flatMap((level) => validateQualificationCriteria(level).errors);
    if (errors.length) {
      setError(`当前草稿不能发布：${errors.slice(0, 3).join(" ")}${errors.length > 3 ? ` 另有 ${errors.length - 3} 项。` : ""}`);
      return;
    }
    item.status = "published"; item.updatedAt = new Date().toISOString();
    const saved = await persist(next, "标准版本已发布。");
    if (saved?.standards.some(standard => standard.id === item.id && standard.status === "published")) {
      setReceipt({ title: "标准版本已发布", rows: [["岗位", item.position], ["生效版本", item.version], ["适用等级", item.levels.map(level => level.level).join(" / ")]] });
    }
  }
  async function exportStandardPoster() {
    if (!selectedStandard) return;
    setBusy("export-standard"); setError("");
    try {
      await downloadSharedQualificationStandardPoster(selectedStandard);
      dialogs.notify("岗位任职资格一图流已导出。", "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "一图流导出失败，请稍后重试。");
    } finally {
      setBusy("");
    }
  }
  function openIdpPicker() {
    if (!data) return;
    clearIdpEntry();
    if (!availableIdpCandidates(data).length) {
      const completed = data.reviews.filter(review => review.status === "completed").length;
      setReceipt({ title: "暂无可创建计划的正式评审", description: "选择一份已完成且尚未建立 IDP 的评审，才能从评审创建计划。",
        rows: [["已有评审结论", `${completed} 份`], ["可用于新计划", "0 份"]],
        next: canUseFormalReview ? { label: "查看正式评审流", action: () => setActiveModule("reviews") } : undefined });
      return;
    }
    setIdpPickerOpen(true);
  }
  async function createIdp(reviewId: string) {
    if (!data) return;
    const review = data.reviews.find((item) => item.id === reviewId);
    if (!review || review.status !== "completed") {
      setError("IDP 只能从已完成的正式评审创建，请重新选择评审记录。");
      return;
    }
    if (data.idps.some((plan) => plan.reviewId === review.id)) {
      setError("该正式评审已经创建过 IDP，无需重复启动。");
      setIdpPickerOpen(false);
      return;
    }
    const employee = data.employees.find((item) => item.id === review.employeeId) ?? review.employeeSnapshot;
    if (!employee) { setError("该正式评审对应的员工档案已不存在，无法创建 IDP。"); return; }
    const standard = review.standardSnapshot ?? data.standards.find((item) => item.id === review.standardId);
    if (!launchQualificationGeneration("idp", { review, employee, standard }, data)) return;
    setIdpPickerOpen(false);
    dialogs.notify(`已选择 ${employee.name} 的已完成评审；发展计划 AI 运行已登记。`, "info");
  }
  function updateIdpAction(actionId: string, patch: Partial<IdpAction>) {
    if (historicalTalentPlan) return;
    if (!data || !selectedIdp) return; const next = cloneWorkspace(data), plan = next.idps.find((item) => item.id === selectedIdp.id), action = plan?.actions.find((item) => item.id === actionId); if (!action) return;
    Object.assign(action, patch); action.progress = Math.max(0, Math.min(100, Number(action.progress || 0))); action.status = action.progress >= 100 ? "completed" : action.dueDate < new Date().toISOString().slice(0, 10) ? "overdue" : action.progress > 0 ? "in-progress" : "not-started";
    if (plan) plan.status = plan.actions.every((item) => item.progress >= 100) ? "completed" : plan.status === "draft" ? "draft" : "active";
    setData(next);
  }
  async function persistIdp(idp: QualificationIdp, expectedWorkspaceVersion: number, message: string) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setBusy("saving"); setError("");
    try {
      const response = await fetch("/api/qualification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_idp", idp, expectedWorkspaceVersion }),
      });
      const json = await readQualificationJson(response);
      if (!response.ok) throw new Error(qualificationErrorMessage(json, "发展计划保存失败。"));
      const saved = normalizeWorkspace(json);
      const savedPlan = saved?.idps.find((plan) => plan.reviewId === idp.reviewId);
      if (!saved || !savedPlan) throw new Error("服务端未返回保存后的发展计划，请刷新核对。");
      setData(saved);
      setSelectedIdpId(savedPlan.id);
      dialogs.notify(message, "success");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "发展计划保存失败。");
      return false;
    } finally {
      savingRef.current = false; setBusy("");
    }
  }
  async function saveIdp(publish = false) {
    if (historicalTalentPlan || !data || !selectedIdp) return;
    if (publish && selectedIdp.actions.some((item) => !item.owner || !item.dueDate || !item.completionStandard)) {
      setError("发布前请补齐每项行动的责任人、截止日期和完成标准。");
      return;
    }
    const plan = publish && selectedIdp.status === "draft" ? { ...selectedIdp, status: "active" as const } : selectedIdp;
    await persistIdp(plan, data.version, publish ? "发展计划已发布，员工可以开始更新进度。" : "计划修改已保存。");
  }


  function startStandard() { setError(""); setEditor("standard"); }
  function showArchive(employee: QualificationEmployee) { setSelectedEmployeeId(employee.id); setArchiveOpen(true); }
  function reviewEmployee(employee: QualificationEmployee) { setFormalReviewEmployeeId(employee.id); setActiveModule("reviews"); }
  const standardFilters = <>
    <label className="q-filter-search"><span className="sr-only">搜索任职资格标准</span><Search aria-hidden="true" size={16} />
      <input type="search" onChange={event => { setStandardQuery(event.target.value); setSelectedStandardId(""); }}
        placeholder="搜索岗位、组织或版本" value={standardQuery} /></label>
    <label className="q-filter-center"><span className="sr-only">按中心筛选</span><ChoiceSelect aria-label="按中心筛选" placeholder="全部中心" value={standardCenter} options={[{ value: "", label: "全部中心" }, ...standardCenters.map(center => ({ value: center, label: center }))]} onValueChange={next => { setStandardCenter(next); setSelectedStandardId(""); }} /></label>
  </>;
  const recycleAction = <ButtonLink href={qualificationModuleHref(url, "trash")} icon={<Trash2 size={16} />}
    onClick={event => followModuleLink(event, "trash")} variant="secondary">回收站</ButtonLink>;
  const tabs = activePrimary
    ? <Tabs className="qualification-tabs qualification-primary-tabs ui-tabs--underline" label="任职资格功能模块"
        onValueChange={value => setActiveModule(value as ModuleId)} value={activeModule}>
        {visibleModules.map(module => <TabLink controls="qualification-view" href={qualificationModuleHref(url, module.id)}
          id={`qualification-tab-${module.id}`} key={module.id} localActivation prefetch={false} value={module.id}>{module.label}</TabLink>)}
      </Tabs>
    : <nav aria-label="任职资格功能模块" className="qualification-tabs qualification-primary-tabs q-primary-links">
        {visibleModules.map(module => <a href={qualificationModuleHref(url, module.id)} key={module.id}
          onClick={event => followModuleLink(event, module.id)}>{module.label}</a>)}
      </nav>;
  const shell = {
    title: "任职资格",
    breadcrumbs: <TalentBreadcrumbs><span aria-current="page">任职资格</span></TalentBreadcrumbs>,
    className: "td-workspace professional-system-shell qualification-shell",
    tabs,
  };
  if (!data) return <PageShell {...shell}
    error={error || undefined}
    loading={<div aria-busy="true" className="q-loading" id="qualification-view"><LoaderCircle aria-hidden="true" className="q-spin" /><b>正在载入任职资格工作台…</b></div>}
  ><span /></PageShell>;

  const departments = ["全部部门", ...new Set(data.employees.map((item) => item.department))];
  const employeePageSize = 20, employeePageCount = Math.max(1, Math.ceil(filteredEmployees.length / employeePageSize)), visibleEmployeePage = Math.min(employeePage, employeePageCount), pagedEmployees = filteredEmployees.slice((visibleEmployeePage - 1) * employeePageSize, visibleEmployeePage * employeePageSize);
  const qualificationRunDock = qualificationRequest ? <section aria-label="任职资格生成运行" aria-busy={qualificationRunBusy || undefined} className="q-ai-run-dock" hidden={!qualificationDockVisible} ref={qualificationRunDockRef}>
    <SectionHeader actions={<>
      <QualificationGenerationProvenance source={qualificationRequest.source} />
      {!qualificationRunBusy && <IconButton label="关闭运行提示" onClick={dismissQualificationRun} variant="quiet"><X size={16} aria-hidden="true" /></IconButton>}
    </>} title="AI 运行" />
    <AiSurfaceLifecycle
      applyTarget={{
        beforeSnapshot: { action: qualificationRequest.action, version: qualificationRequest.workspaceVersion },
        targetId: "self",
        targetType: "qualification-workspace",
        targetVersionBefore: qualificationRequest.workspaceVersion,
      }}
      endpoint="/api/qualification/generate"
      hidePreflight
      launchLabel="登记生成运行"
      onBusyChange={setQualificationRunBusy}
      onResult={(run) => { void deliverQualificationResult(run); }}
      onRunChange={(run) => {
        setQualificationRun(run);
        if (qualificationRequest.action === "standard") updateQualificationStandardDraft(qualificationRequest.draftKey ?? QUALIFICATION_STANDARD_NEW_DRAFT_KEY, { runKey: run.runKey });
        if (qualificationRequest.action === "standard" && ["failed", "canceled", "rejected"].includes(run.status)) {
          standardExtractionResolverRef.current?.(null);
          standardExtractionResolverRef.current = null;
        }
      }}
      preflight={{ ready: true, reason: "" }}
      request={qualificationRequest}
      startSignal={qualificationStartSignal}
      surface="qualification"
    />
    {qualificationRequest.source === "provider" && qualificationRun?.status === "failed" && <div className="q-ai-fallback-action">
      <div><b>服务商运行失败</b><p>可改用规则生成候选结果。</p></div>
      <Button variant="secondary" className="q-secondary-button" onClick={() => {
        setQualificationRequest({ ...qualificationRequest, source: "rules-fallback" });
        setQualificationRun(null);
        setQualificationStartSignal((current) => current + 1);
      }} type="button"><RotateCcw size={15} /> 使用规则生成候选结果</Button>
    </div>}
  </section> : null;

  const archiveBound = Boolean(selectedEmployee?.employeeRecordId);
  const canEditArchive = ownerAuthority && archiveBound;
  let archiveReviewHint: string | undefined;
  if (canStartFormalReview && selectedEmployee) {
    if (!archiveBound) archiveReviewHint = "请从已绑定员工主档的资格档案发起评审。";
    else if (!selectedEmployee.targetLevel) archiveReviewHint = "请先保存本次申报认证等级。";
  }

  const archiveDialog = activeModule === "employees" && archiveOpen && selectedEmployee && uploadFor === null && !receipt && <QualificationDialog title={`${selectedEmployee.name} · 资格档案`} wide onClose={() => setArchiveOpen(false)}
    secondary={<Button variant="secondary" onClick={() => setArchiveOpen(false)}>关闭</Button>}>
    <section aria-label="员工任职资格档案内容" className="q-detail-section q-owner-profile">
      <header>
        <div className="q-owner-profile-identity">
          <span>{[selectedEmployee.employeeNo, selectedEmployee.department].filter(Boolean).join(" · ")}</span>
          <h3>{selectedEmployee.name}</h3>
          <p>{selectedEmployee.position}{!canEditArchive && <> · 当前职级 {selectedEmployee.currentJobLevel || "待补录"} · 当前已认证等级 {selectedEmployee.currentLevel || "未认证"} · 本次申报认证等级 {selectedEmployee.targetLevel || "待补录"}</>}</p>
        </div>
        <div className="q-owner-profile-tools">
          <ActionBar className="q-owner-profile-actions" surface="inline" label="员工资格档案操作">
            <Button disabled={Boolean(busy)} icon={<Upload size={15} />} onClick={() => setUploadFor(selectedEmployee.id)}>上传资料 / AI 提取</Button>
            {canUseFormalReview && !canStartFormalReview && <Button onClick={() => { setFormalReviewEmployeeId(""); setActiveModule("reviews"); }}>查看我的评审任务</Button>}
            {canStartFormalReview && <Button variant="primary" icon={<ShieldCheck size={15} />} disabled={!selectedEmployee.targetLevel || !archiveBound}
              aria-describedby={archiveReviewHint ? "q-owner-profile-review-hint" : undefined} onClick={() => reviewEmployee(selectedEmployee)}>进入正式评审</Button>}
            {canEditArchive && <Button variant="danger" aria-label={`复位${selectedEmployee.name}的任职资格`} disabled={Boolean(busy)} icon={<RotateCcw size={15} />}
              onClick={() => void resetQualificationEmployee(selectedEmployee)}>复位任职资格</Button>}
          </ActionBar>
          {archiveReviewHint && <span className="sr-only" id="q-owner-profile-review-hint">{archiveReviewHint}</span>}
        </div>
      </header>
    {!archiveBound && <div className="q-owner-profile-binding"><div><span>档案来源</span><b>历史未绑定记录</b></div></div>}
    {canEditArchive && <form className="q-owner-profile-form" key={selectedEmployee.id} onSubmit={(event) => void saveQualificationProfile(event, selectedEmployee)}>
      <label><span>当前职级</span><ChoiceSelect aria-label="当前职级" defaultValue={selectedEmployee.currentJobLevel} name="currentJobLevel" placeholder="待补录" options={[{ value: "", label: "待补录" }, ...["P1", "P2", "P3", "P4", "P5", "P6", "P7"].map((level) => ({ value: level, label: level }))]} /></label>
      <dl className="q-owner-profile-certified">
        <dt>当前已认证等级</dt><dd>{selectedEmployee.currentLevel || "未认证"}</dd>
      </dl>
      <label>
        <span>本次申报认证等级</span>
        <ChoiceSelect aria-label="本次申报认证等级" defaultValue={selectedEmployee.targetLevel} key={selectedEmployee.targetLevel} name="targetLevel" placeholder="待补录" options={[{ value: "", label: "待补录" }, ...QUALIFICATION_LEVEL_CODES.map((level) => ({ value: level, label: level }))]} />
      </label>
      <Button variant="primary" disabled={Boolean(busy)} type="submit" icon={busy === `profile:${selectedEmployee.id}` ? <LoaderCircle className="q-spin" size={15} /> : <Save size={15} />}>保存档案</Button>
    </form>}
    <div className="q-profile-sections">
      <section className="full"><h4>档案摘要</h4><ReadableText text={selectedEmployee.summary || "暂无摘要，请上传材料或手动补充。"} /></section>
      <section><h4>任职与项目经历</h4><ul>{selectedEmployee.experiences.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.experiences.length && <li>暂无记录</li>}</ul></section>
      <section><h4>业绩与成果</h4><ul>{selectedEmployee.achievements.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.achievements.length && <li>暂无记录</li>}</ul></section>
      <section><h4>学习与认证</h4><ul>{selectedEmployee.certifications.map((item) => <li key={item}>{item}</li>)}{!selectedEmployee.certifications.length && <li>暂无记录</li>}</ul></section>
      <section className="full"><h4>任职资格记录</h4><div className="q-file-list">{selectedEmployee.qualificationHistory.map((record) => <article key={record.id}><ClipboardCheck size={16} /><div><b>{record.position} · {record.level}</b><small>{conclusionLabels[record.conclusion]} · {record.standardVersion} · {record.reviewer}</small></div><span>{formatDate(record.decidedAt)}</span></article>)}{!selectedEmployee.qualificationHistory.length && <div className="q-empty-inline">暂无已完成的任职资格评审记录。</div>}</div></section>
      <section className="full"><h4>附件与 AI 提取</h4><div className="q-file-list">{selectedEmployee.materials.map((material) => <article key={material.id}><FileText size={16} /><div><b>{material.name}</b><small>{Math.max(1, Math.round(material.size / 1024))} KB · {material.status === "needs-review" ? "AI 提取待确认" : material.status === "ready" ? "已确认归档" : "识别失败"}</small></div><span>{formatDate(material.uploadedAt)}</span><ActionBar className="q-file-actions" surface="inline" label="附件操作" secondary={<>{material.status === "needs-review" && <Button onClick={() => void confirmMaterial(selectedEmployee.id, material.id)} type="button"><Check size={13} /> 确认提取</Button>}{material.objectKey && <><a href={`/api/qualification/files?preview=1&key=${encodeURIComponent(material.objectKey)}`} rel="noreferrer" target="_blank"><Eye size={13} /> 预览</a><a href={`/api/qualification/files?key=${encodeURIComponent(material.objectKey)}`}><Download size={13} /> 下载</a></>}</>} danger={<Button variant="danger" className="is-danger" onClick={() => void deleteMaterial(selectedEmployee.id, material)} type="button"><Trash2 size={13} /> 删除</Button>} /></article>)}{!selectedEmployee.materials.length && <div className="q-empty-inline">暂无材料，可上传简历、述职、项目复盘或证书。</div>}</div></section>
    </div>
  </section></QualificationDialog>;
  const idpDialog = (idpPickerOpen || handoffCandidate) && <QualificationIdpPicker
      candidates={idpCandidates}
      initialReviewId={handoffCandidate?.reviewId}
      onCancel={() => { clearIdpEntry(); setIdpPickerOpen(false); }}
      onConfirm={(reviewId) => { clearIdpEntry(); void createIdp(reviewId); }}
      open
    />;
  const summaryDialog = summary && activeModule === "standards" && <QualificationStandardSummary standard={summary} location={standardOrganizationLocation(summary, organizationDirectory)}
      people={data.employees} reviews={data.reviews} onClose={() => setSummaryId("")}
      onDetail={() => { setSelectedStandardId(summary.id); setSummaryId(""); window.requestAnimationFrame(() => standardContent.current?.querySelector<HTMLElement>("[data-qualification-standard-heading]")?.focus()); }} />;
  const uploadDialog = uploadFor !== null && activeModule === "employees" && <QualificationUploadDialog employees={data.employees} initialEmployee={uploadFor} fixedEmployee={archiveOpen} busy={Boolean(busy)}
      progress={uploadProgress} onClose={() => setUploadFor(null)} onUpload={async (id, file) => {
        const result = await uploadMaterial(id, file);
        if (!result) return false;
        const person = result.workspace.employees.find(employee => employee.id === id);
        if (!person) return false;
        setSelectedEmployeeId(person.id);
        setReceipt({ title: "资格材料已上传", rows: [["员工", [person.name, person.employeeNo || person.id, person.department].filter(Boolean).join(" · ")], ["文件", file.name], ["材料正文", result.extracted ? "已提取，待确认" : "未能提取，可下载原件"]],
          next: { label: "查看员工资格档案", action: () => showArchive(person) } });
        return true;
      }} />;
  const receiptDialog = receipt && <QualificationResult result={receipt} onClose={() => setReceipt(null)} />;
  const editorDialog = editor &&
      <StandardSubmissionForm
        title={editor === "standard-version" ? "编辑并新建版本" : editor === "standard-draft" ? "编辑标准草稿" : "新建任职资格标准"}
        activeAiRun={qualificationRequest?.action === "standard" ? qualificationRun : null} directory={organizationDirectory}
        displayName={displayName} saving={Boolean(busy)} error={error}
        draftKey={editor !== "standard" && selectedStandard ? `${editor === "standard-draft" ? "draft" : "version"}:${selectedStandard.id}` : QUALIFICATION_STANDARD_NEW_DRAFT_KEY}
        initialStandard={editor === "standard" ? undefined : selectedStandard} onCancel={() => setEditor(null)} onExtract={extractStandardSource}
        onSubmit={form => void saveStandard(form)} submitLabel={editor === "standard-version" ? "保存新版本草稿" : "保存草稿"} />;
  return <PageShell {...shell}>
    <div className="professional-workspace-layout q-layout-full">
      <section className="professional-workspace-main q-main">
        <div className="q-workspace-body" id="qualification-view" role={activePrimary ? "tabpanel" : undefined}
          aria-labelledby={activePrimary ? `qualification-tab-${activeModule}` : undefined}>
          {activeModule === "analytics" && <QualificationIndicators workspace={data} formalReview={canUseFormalReview} />}
          {activeModule === "standards" && <section aria-labelledby="q-page-title-01">
            <h2 id="q-page-title-01" className="sr-only">任职资格标准</h2>
            <nav className="q-standards-toolbar" aria-label="岗位标准筛选">{standardFilters}
              <div className="q-toolbar-actions">
                <Button icon={<Plus size={16} />} onClick={startStandard} variant="primary">新建标准</Button>
                {recycleAction}
              </div>
            </nav>
            {data.standards.length > 0 && <details className="q-catalog-directory"><summary>按组织浏览岗位目录</summary>
              <nav aria-label="中心、部门与岗位筛选"><QualificationStandardTree groups={standardGroups} selectedId={selectedStandard?.id}
                collapsedCenters={collapsedStandardGroups} collapsedDepartments={collapsedStandardDepartments}
                onToggleCenter={toggleStandardGroup} onToggleDepartment={toggleStandardDepartment}
                onSelect={item => { setSelectedStandardId(item.id); window.requestAnimationFrame(() => standardContent.current?.querySelector<HTMLElement>("[data-qualification-standard-heading]")?.focus()); }} /></nav>
            </details>}
            <div className="q-standard-catalog">
              <section aria-label="任职资格标准内容" className="q-standard-content-panel" ref={standardContent}>
                {selectedStandard ? <>
                  <Button className="q-return-to-list" icon={<ArrowLeft size={15} />} onClick={() => {
                    setStandardReturnId(selectedStandard.id);
                    setSelectedStandardId("");
                    window.requestAnimationFrame(() => {
                      const triggers = standardContent.current?.querySelectorAll<HTMLElement>("[data-standard-id]");
                      const trigger = Array.from(triggers ?? []).find(item => item.dataset.standardId === selectedStandard.id);
                      (trigger ?? standardContent.current?.querySelector<HTMLElement>(".q-standard-summary-list h3"))?.focus();
                      setStandardReturnId("");
                    });
                  }} size="small" variant="quiet">返回标准列表</Button>
                <QualificationStandardDetail
                  location={standardOrganizationLocation(selectedStandard, organizationDirectory)}
                  primaryAction={selectedStandard.status === "draft" && <><Button onClick={() => { setError(""); setEditor("standard-draft"); }}>编辑草稿</Button><ForgeStampButton label="发布版本" ariaLabel="发布版本" stampedLabel="已发布" sealText="发" holdDurationMs={800} allowClickConfirm loading={busy === "save"} onConfirm={publishStandard} /></>}
                  actions={<>
                    <QualificationHandoffActions standard={selectedStandard} canSetKeyRole={canSetKeyRole} canCreateRecruitmentPosition={canCreateRecruitmentPosition} />
                    <Button variant="secondary" icon={<Download size={16}/>} disabled={busy === "export-standard"} onClick={() => void exportStandardPoster()} type="button">{busy === "export-standard" ? "正在生成" : "导出一图流"}</Button>
                    {selectedStandard.status === "published" && <Button variant="secondary" icon={<FileText size={16}/>} onClick={() => { setError(""); setEditor("standard-version"); }} type="button">编辑并新建版本</Button>}
                  </>}
                  dangerAction={<Button variant="danger" className="q-danger-button" icon={<Trash2 size={16}/>} onClick={() => void moveToTrash("standard", selectedStandard.id)} type="button">删除</Button>}
                  standard={selectedStandard}
                />
                </> : <QualificationStandardList resumeId={standardReturnId} key={JSON.stringify([standardCenter, standardQuery])} standards={filteredStandards} employees={data.employees} reviews={data.reviews}
                  emptyAction={standardQuery || standardCenter ? <Button onClick={() => { setStandardQuery(""); setStandardCenter(""); }}>清除筛选</Button>
                    : <Button onClick={startStandard}>创建第一份标准</Button>}
                  onSelect={setSummaryId}
                  locationOf={standard => standardOrganizationLocation(standard, organizationDirectory)} />}
              </section>
            </div>
          </section>}

          {activeModule === "employees" && <section aria-labelledby="q-page-title-02">
            <h2 className="sr-only" id="q-page-title-02">员工职业生涯档案</h2>
            <div className="q-archive-toolbar">
              <label className="q-archive-search"><span>查找员工</span><input type="search" placeholder="姓名、工号、岗位或部门" onChange={event => { setEmployeeQuery(event.target.value); setEmployeePage(1); }} value={employeeQuery} /></label>
              <label className="q-archive-department"><span>部门</span><ChoiceSelect aria-label="部门" value={employeeDepartmentFilter} options={departments.map(department => ({ value: department, label: department }))} onValueChange={next => { setEmployeeDepartmentFilter(next); setEmployeePage(1); }} /></label>
              <div className="q-toolbar-actions"><Button disabled={!data.employees.length} icon={<Upload size={16} />} variant="primary"
                onClick={() => setUploadFor(filteredEmployees.length === 1 ? filteredEmployees[0].id : "")}>上传资料 / AI 提取</Button>{recycleAction}</div>
            </div>
            {pagedEmployees.length ? <QualificationArchiveTable employees={pagedEmployees} reviews={data.reviews} canStartReview={canStartFormalReview}
              onSelect={showArchive} onReview={reviewEmployee} onRemove={employee => void moveToTrash("employee", employee.id)} /> :
              <div className="q-empty-state"><FileUser size={26} /><h3>{data.employees.length ? "没有符合条件的员工" : "暂无员工资格档案"}</h3>
                {data.employees.length > 0 && <Button onClick={() => { setEmployeeQuery(""); setEmployeeDepartmentFilter("全部部门"); setEmployeePage(1); }}>清除筛选</Button>}</div>}
            {employeePageCount > 1 && <Pagination label="人员档案分页" summary={`共 ${filteredEmployees.length} 人 · 每页 ${employeePageSize} 条`} page={visibleEmployeePage} pageCount={employeePageCount} onPageChange={setEmployeePage} />}
          </section>}

          {activeModule === "reviews" && canUseFormalReview && <QualificationReviewWorkflow initialEmployeeId={formalReviewEmployeeId} onStandards={() => setActiveModule("standards")} onEmployees={() => setActiveModule("employees")} onWorkspaceChange={setData} recycleAction={recycleAction} role={role} workspace={data} />}

          {activeModule === "idp" && <section aria-labelledby="q-page-title-04">
            <QualificationPageTitle actions={<><Button variant="primary" disabled={Boolean(busy)} icon={<Plus size={16} />} onClick={openIdpPicker}>从正式评审创建</Button>{recycleAction}</>}
              code="04" title="发展计划（IDP）" />
            {!idpCandidates.length && <p className="q-action-note"><Info size={16} />当前没有可用于新计划的正式评审。</p>}
            {sourceReviewId && !handoffCandidate && !selectedIdp && <div className="q-action-note" role="status">
              当前记录没有可用的评审结论或发展计划。<Button size="small" onClick={clearIdpEntry}>查看计划列表</Button>
            </div>}
            <div className={data.idps.length ? "q-review-layout" : "q-idp-empty-layout"}>
              {data.idps.length > 0 && <aside aria-label="计划记录" className="q-record-list">
                <header><b>计划记录</b><span>{data.idps.length}</span></header>
                {data.idps.map((plan) => {
                  const employee = data.employees.find((item) => plan.source?.type === "talent_assessment"
                    ? item.employeeRecordId === plan.employeeId : item.id === plan.employeeId);
                  const progress = plan.actions.length ? Math.round(plan.actions.reduce((sum, action) => sum + action.progress, 0) / plan.actions.length) : 0;
                  const title = `${plan.employeeName ?? employee?.name ?? "未知员工"} · ${progress}% 发展计划`;
                  return <article className={`q-record-card ${plan.id === selectedIdp?.id ? "active" : ""}`} key={plan.id}>
                    <CardButton className="q-record-open" onClick={() => { clearIdpEntry(); setSelectedIdpId(plan.id); }} type="button">
                      <span className={`q-status ${plan.status}`}>{planStatusLabels[plan.status]}</span>
                      <b>{title}</b><small>{formatDate(plan.startDate)}—{formatDate(plan.endDate)}</small>
                    </CardButton>
                    {plan.source?.type !== "talent_assessment" && <IconButton tooltip={false} tone="danger" label={`将${title}移入回收站`}
                      className="q-record-delete" onClick={() => void moveToTrash("idp", plan.id)} title="移入回收站" type="button"><Trash2 aria-hidden="true" size={15} /></IconButton>}
                  </article>;
                })}
              </aside>}
              {selectedIdp ? (() => {
                const trashedReview = data.trash.find((item) => item.entityType === "review" && item.entityId === selectedIdp.reviewId);
                const review = data.reviews.find((item) => item.id === selectedIdp.reviewId) ?? (trashedReview?.snapshot as QualificationReview | undefined);
                const trashedEmployee = data.trash.find((item) => item.entityType === "employee" && item.entityId === selectedIdp.employeeId);
                const employee = data.employees.find((item) => historicalTalentPlan ? item.employeeRecordId === selectedIdp.employeeId : item.id === selectedIdp.employeeId)
                  ?? review?.employeeSnapshot ?? (trashedEmployee?.snapshot as QualificationEmployee | undefined);
                const progress = selectedIdp.actions.length ? Math.round(selectedIdp.actions.reduce((sum, action) => sum + action.progress, 0) / selectedIdp.actions.length) : 0;
                return <div className="q-review-main q-idp-detail-main">
                  <header className="q-review-header q-idp-summary-header">
                    <div className="q-idp-summary-copy">
                      <div className="q-idp-summary-kicker">
                        <span className="q-idp-code">{formatIdpSourceCaption(selectedIdp)}</span>
                        <span className={`q-status ${selectedIdp.status}`}>{planStatusLabels[selectedIdp.status]}</span>
                      </div>
                      <h3>{selectedIdp.employeeName ?? employee?.name ?? "未知员工"} · {historicalTalentPlan ? "人才发展计划" : `${selectedIdp.targetLevel ?? review?.targetLevel ?? "—"} 任职资格发展计划`}</h3>
                      <p>{formatDate(selectedIdp.startDate)}—{formatDate(selectedIdp.endDate)} · {selectedIdp.actions.length} 项核心行动</p>
                    </div>
                    <div className="q-heading-actions q-idp-heading-actions"><div className="q-progress-number"><b>{progress}%</b><span>总体完成</span></div></div>
                  </header>
                  <div className="q-progress-track"><i style={{ width: `${progress}%` }} /></div>
                  <QualificationPlanActions actions={selectedIdp.actions} disabled={selectedIdp.status === "completed" || historicalTalentPlan} update={updateIdpAction} />
                  <div className="q-form-actions q-idp-footer-actions">
                    <Button variant="secondary" className="q-secondary-button" disabled={Boolean(busy) || historicalTalentPlan} onClick={() => void saveIdp(false)} type="button"><Save size={15} /> 保存修改</Button>
                    {selectedIdp.status === "draft" && !historicalTalentPlan && <Button variant="primary" className="q-primary-button" disabled={Boolean(busy)} onClick={() => void saveIdp(true)} type="button"><Check size={15} /> 发布计划</Button>}
                  </div>
                </div>;
              })() : <div className="q-empty-state q-idp-empty-state">
                <BookOpenCheck size={30} aria-hidden="true" /><h3>暂无发展计划</h3>
                {canUseFormalReview && <Button onClick={() => setActiveModule("reviews")}>查看正式评审流</Button>}
              </div>}
            </div>
          </section>}

          {activeModule === "trash" && <section aria-labelledby="q-page-title-06">
            <QualificationPageTitle actions={<Button variant="danger" className="q-danger-button" disabled={!data.trash.length || Boolean(busy)} onClick={() => void purgeAllTrash()} type="button"><Trash2 size={14} /> 清空回收站</Button>} code="06" title="任职资格回收站" />
            <div aria-label="回收站分类" className="q-metric-strip q-trash-metrics" role="tablist">{(["standard", "employee", "review", "idp"] as QualificationEntityType[]).map((entityType) => <CardButton aria-selected={selectedTrashType === entityType} className={selectedTrashType === entityType ? "active" : ""} key={entityType} onClick={() => setSelectedTrashType(entityType)} role="tab" type="button"><span>{entityTypeLabels[entityType]}</span><b>{data.trash.filter((item) => item.entityType === entityType).length}</b></CardButton>)}</div>
            {selectedTrashType && <section className="q-trash-detail-section" aria-labelledby="q-trash-detail-title"><header><div><span>{entityTypeLabels[selectedTrashType]}</span><h3 id="q-trash-detail-title">已删除记录</h3></div><Button variant="secondary" className="q-secondary-button" onClick={() => setSelectedTrashType(null)} type="button">返回分类</Button></header><div className="q-table-wrap"><table className="q-table"><thead><tr><th>记录</th><th>详情</th><th>移入时间</th><th>操作人</th><th aria-label="操作" /></tr></thead><tbody>{data.trash.filter((item) => item.entityType === selectedTrashType).map((item) => <tr key={item.id}><td><b>{item.title}</b><small>{entityTypeLabels[item.entityType]}</small></td><td>{trashItemDetail(item)}</td><td>{formatDate(item.deletedAt)}</td><td>{item.deletedBy}</td><td><ActionBar className="q-trash-row-actions" surface="inline" label="回收站记录操作" secondary={<Button variant="secondary" className="q-secondary-button" onClick={() => void restoreTrash(item)} type="button"><RotateCcw size={14} /> 恢复</Button>} danger={<Button variant="danger" className="q-danger-button" onClick={() => void purgeTrash(item)} type="button"><Trash2 size={14} /> 彻底删除</Button>} /></td></tr>)}{!data.trash.some((item) => item.entityType === selectedTrashType) && <tr><td colSpan={5}><div className="q-empty-inline">该分类暂时没有已删除记录。</div></td></tr>}</tbody></table></div></section>}
            {!data.trash.length && !selectedTrashType && <div className="q-empty-state q-trash-empty"><Trash2 size={30} /><h3>回收站是空的</h3></div>}
          </section>}

          {activeModule === "analytics" && <QualificationAnalytics department={departmentFilter} formatDate={formatDate} recycleAction={recycleAction}
            onDepartmentChange={setDepartmentFilter} onOpenPlan={plan => { setSelectedIdpId(plan.id); setActiveModule("idp"); }} workspace={data} />}
        </div>
        {qualificationRunDock}
      </section>
    </div>
    <DialogPresence key={activeModule}>{receiptDialog || editorDialog || uploadDialog || archiveDialog || summaryDialog || idpDialog || null}</DialogPresence>
  </PageShell>;
}
