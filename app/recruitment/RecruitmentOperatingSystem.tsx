"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { RecruitmentPositionDescription } from "./PositionDescription";
import { tenantStorageKey } from "../../lib/client/tenantStorage";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import Link from "next/link";
import { HR_ASSESSMENT_FIELDS } from "../../lib/recruitment/hrAssessment";
import { assessmentList, downloadAssessmentHtml } from "../../lib/recruitment/assessmentExport";
import { qualificationLevelEstimate } from "../../lib/recruitment/qualificationLevelEstimate";
import { CompanyContextAssessment } from "./CompanyContextAssessment";
import { MatchRatingAssessment } from "./MatchRatingAssessment";
import { HiredApplicationHistory } from "./HiredApplicationHistory";
import { CandidateWorkflow } from "./CandidateWorkflow";
import { candidateCardRecords, candidatePositionCategories, positionsWithoutApplication, recruitmentWorkspaceApiHref, unavailableCandidateMessage } from "./candidateCardRecords";
import { ApplicationOperator, CandidateApplicationForm, eligibleTalent } from "./CandidateApplicationForm";
import { DailyInterviews, PositionActivitySummary } from "./RecruitmentDailyPanels";
import { RecruitmentAnalytics, RecruitmentFunnelSummary } from "./RecruitmentAnalytics";
import { useSectionNavigation } from "../navigation/sectionNavigation";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import { RecruitmentPositionTable } from "./RecruitmentPositionTable";
import { activeRecruitmentApplications, needsApplicants, positionActivity } from "./positionActivity";
import { timestampMs } from "./recruitmentTime";
import { RecruitmentDocumentPreview } from "./RecruitmentDocumentPreview";
import { InterviewMeetingLink, INTERVIEW_MEETING_URL_ERROR } from "./InterviewMeetingLink";
import { normalizeInterviewMeetingUrl } from "../../lib/recruitment/interviewMeeting";
import { RecruitmentRecommendation, RecommendationDetailDrawer, loadScheduleReceipt, loadApplicationAvailability } from './RecruitmentRecommendation';
import { feedbackLinkNotice, interviewerName, isMyInterviewerRef, outstandingFeedbackMode } from './interviewerIdentity';
import { INTERVIEW_DECISION_LABELS } from '../../lib/recruitment/interviewEvaluation';
import { analysisHasOutput, beijingDate, applicationNextActions, applicationPosition, canScheduleApplication, professionalRecruitmentAccess, type ApplicationNextAction } from './applicationNextAction';
import { applicationHref, interviewHref } from './applicationLinks';
import { ResumeExtractionReport } from "./ResumeExtractionReport";
import { hasSavedAnalysisReport, latestSavedAnalysisReport, ResumeAnalysisHistory } from "./ResumeAnalysisHistory";
import { CeramicListSkeleton, HoverTrackList, SpotlightCard } from "../components/ui/motion/primitives";
import { RecruitmentIntakeInvite } from './RecruitmentIntakeInvite';
import {RoleStandardSummary} from '../qualification/RoleStandardSummary';
import { RecruitmentIntakeReview } from './RecruitmentIntakeReview';
import { candidateRegistrations, RegistrationHistory, talentRoleLabel } from './RecruitmentExternalRegistration';
import { FIRST_APPLICATION_VERSION } from '../../lib/recruitmentIntake/schema';
import './recruitment-library.css';
import { RecruitmentOfferDelivery } from './RecruitmentOfferDelivery';
import { RecruitmentStandaloneOffer, type StandaloneOfferCreated } from './RecruitmentStandaloneOffer';
import { offlineResultLabels, canRecordEmployerHire, canRecordOfflineResult, type OfflineResult } from "../../lib/recruitment/offlineResult";
import { OfflineResultForm } from "./OfflineResultForm";
import { RecruitmentArrival, ArrivalReceipt, type RecruitmentHandoff } from './RecruitmentArrival';
import { RecruitmentBackgroundCheck } from './RecruitmentBackgroundCheck';
import { OnboardingHandoverTrigger } from './OnboardingHandoverDrawer';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowUpRight, UserRound, Download, Printer, Search, ListFilter, BriefcaseBusiness, ChevronDown, ChevronRight, ClipboardCheck, Ellipsis, FileText, FileUp, Mail, Plus, Sparkles, Trash2, Upload, UsersRound, RefreshCw, RotateCcw, X, Save, Check, Eye, Pencil, Star } from "lucide-react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import { useAiRunDock } from "../ai/AiRunDockProvider";
import { providerPhaseLabel } from "../../features/ai/runLabels";
import { activeUserRole, type UserRole } from "../auth/roles";
import { useDialogs } from "../components/DialogProvider";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink } from "../components/ui/Button";
import { CardButton } from "../components/ui/CardButton";
import { Dialog, DialogPresence, Drawer, ModalShell, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { PositionGroupDisclosure } from "./PositionGroupDisclosure";
import { InterviewEvaluationDetails, InterviewEvaluationDrawer } from "./InterviewEvaluationDrawer";
import { Menu, MenuItem } from "../components/ui/Menu";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { Popover } from "../components/ui/Popover";
import { SectionHeader } from "../components/ui/SectionHeader";
import { SplitPaneWorkspace } from "../components/ui/SplitPaneWorkspace";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { firstTalentPage, readTalentDirectoryRoute, writeTalentDirectoryRoute, type TalentDirectoryLocation, type TalentDirectoryRoute } from "./talentDirectoryRoute";
import { Checkbox, Switch } from "../components/ui/SelectionControls";
import { StatusTag } from "../components/ui/StatusTag";
import { Tab, Tabs } from "../components/ui/Tabs";
import { Pagination } from "../components/ui/Pagination";
import { Disclosure } from "../components/ui/Disclosure";
import { useSiteMotion } from "../components/ui/Motion";
import { cancelContentTransition, transitionContent } from "../../lib/client/contentTransitions";
import { useTransientToast } from "../components/ui/useTransientToast";
import { FeishuResumeInbox } from "../specialists/FeishuResumeInbox";
import type { RecruitmentLibraryRecord } from "../specialists/specialistTypes";
import { extractProjectMaterial } from "../workbench/materialReader";
import type { OrganizationDirectory } from "../../db/organizationDirectory";
import type { AvailableRecruitmentRoleStandard } from "../../lib/recruitment/positionStandardBinding";
import { createLatestRequestCoordinator } from "../../lib/client/latestRequest.mjs";
import { createVisibilityPoller } from "../../lib/client/visibilityPoller.mjs";
import {
  EMPTY_RECRUITMENT_WORKSPACE,
  offerSummaryLabels,
  positionStatusLabels,
  type ApplicationStage,
  type RecruitmentAIAnalysis,
  type RecruitmentApiResponse,
  type RecruitmentApplication,
  type RecruitmentCandidate,
  type RecruitmentDocument,
  type RecruitmentInterview,
  type RecruitmentPosition,
  type RecruitmentRecycleItem,
  type RecruitmentRequisition,
  type RecruitmentRole,
  type RecruitmentView,
  type RecruitmentWorkspace,
} from "./recruitmentTypes";

const views: Array<{ id: RecruitmentView; label: string }> = [
  { id: "dashboard", label: "今日工作" },
  { id: "applications", label: "候选人" },
  { id: "interviews", label: "面试管理" },
  { id: "offers", label: "OFFER与背调" },
  { id: "talents", label: "人才库" },
  { id: "jobs", label: "岗位库" },
  { id: "inbox", label: "简历收件箱" },
  { id: "analytics", label: "数据分析" },
  { id: "recycle", label: "回收站" },
];
const personalViews:RecruitmentView[]=["applications","interviews","jobs"];
const interviewViews:RecruitmentView[]=["interviews"];
const departmentViews:RecruitmentView[]=["dashboard","applications","interviews","offers","talents","jobs","analytics"];
function RecruitmentViewNavigation({view,navigate,allowed}:{view:RecruitmentView;navigate:(next:RecruitmentView)=>void;allowed?:RecruitmentView[]}) {
  return <Tabs className="recruitment-tabs ui-tabs--underline" label="招聘核心工作导航" onValueChange={v => navigate(v as RecruitmentView)} value={view}>
    {views.filter(({id}) => !allowed || allowed.includes(id)).map(({id,label}) =>
      <Tab key={id} value={id} actionId={"recruitment-view-"+id}
        aria-haspopup={id === "recycle" && view !== "recycle" ? "dialog" : undefined}
        onClick={id === "recycle" && view !== "recycle" ? event => {
          // Opening a portal keeps this view selected, so there is no tab content to animate.
          event.preventDefault();
          event.currentTarget.focus();
          navigate(id);
        } : undefined}>{label}</Tab>)}
  </Tabs>;
}

const stages: Array<{ id: ApplicationStage; label: string }> = [
  { id: "screening", label: "简历筛选中" },
  { id: "interview", label: "面试中" },
  { id: "interview_passed", label: "面试通过" },
  { id: "offer", label: offlineResultLabels.offer },
  { id: "accepted", label: "已录用 / 待入职" },
];

const stageLabels: Record<ApplicationStage, string> = {
  new: "简历筛选中",
  screening: "简历筛选中",
  interview: "面试中",
  interview_passed: "面试通过",
  offer: offlineResultLabels.offer,
  accepted: "已录用 / 待入职",
  hired: offlineResultLabels.hired,
  rejected: "已淘汰",
  withdrawn: "候选人退出",
  talent_pool: "备选",
};

const talentLibraryMarkerStages: ApplicationStage[] = ["rejected", "withdrawn", "talent_pool"];

const applicationNextStages: Record<ApplicationStage, ApplicationStage[]> = {
  new: ["screening", "rejected", "withdrawn", "talent_pool"],
  screening: ["interview", "rejected", "withdrawn", "talent_pool"],
  interview_passed: ["offer", "rejected", "withdrawn", "talent_pool"],
  interview: ["offer", "rejected", "withdrawn", "talent_pool"],
  offer: ["accepted", "rejected", "withdrawn", "talent_pool"],
  accepted: ["hired", "withdrawn"],
  hired: [],
  rejected: ["screening"],
  withdrawn: ["screening"],
  talent_pool: ["screening"],
};

type InterviewDisplayState = { key: "scheduled" | "rejected" | "passed" | "completed" | "in_progress" | "on_hold"; label: string };

function interviewDisplayState(workspace: RecruitmentWorkspace, interview: RecruitmentInterview): InterviewDisplayState {
  if (interview.status === "cancelled") return { key: "rejected", label: "已取消" };
  if (interview.status !== "completed") {
    const start = Date.parse(interview.scheduledAt), now = Date.now();
    const label = !Number.isFinite(start) || now < start ? "已安排" : now < start + interview.durationMinutes * 60_000 ? "进行中" : "待确认结束";
    return { key: label === "已安排" ? "scheduled" : "in_progress", label };
  }
  const feedback = workspace.feedback.filter((item) => item.interviewId === interview.id);
  if (!feedback.length) return interview.feedbackComplete ? { key: "completed", label: "已完成 · 反馈已齐" } : { key: "in_progress", label: "已完成 · 待反馈" };
  if (!interview.feedbackComplete) return { key: "in_progress", label: "已完成 · 待补充反馈" };
  const recommendations = feedback.map((item) => item.recommendation);
  if (recommendations.includes("reject")) return { key: "rejected", label: "已完成 · 不通过" };
  if (recommendations.includes("hold")) return { key: "on_hold", label: "已完成 · 待定" };
  if (recommendations.includes("pass")) return { key: "passed", label: "已完成 · 通过" };
  if (recommendations.some((item) => item === "no" || item === "strong_no")) return { key: "rejected", label: "已完成 · 建议淘汰" };
  if (recommendations.some((item) => item === "yes" || item === "strong_yes")) return { key: "passed", label: "已完成 · 建议推进" };
  if (recommendations.some((item) => item === "qualified")) return { key: "passed", label: "已完成 · 合格" };
  return { key: "completed", label: "已完成" };
}

const decisionLabels: Record<string, string> = {
  employer_hire: "公司决定录用",
  recommend_hire: "拟录用",
  advance: "进入下一轮",
  offer: "发放录用通知书",
  hire: "确认录用 / 待入职",
  onboard: "确认最终入职",
  reject: "不再推进",
  hold: "暂缓",
  talent_pool: "备选",
};

const feedbackRecommendationLabels: Record<string, string> = {
  ...INTERVIEW_DECISION_LABELS,
  strong_yes: "强烈建议推进",
  yes: "建议推进",
  qualified: "合格",
  uncertain: "证据不足",
  no: "不建议推进",
  strong_no: "明确不建议",
};

function array<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function recruitmentRoles(value: unknown): RecruitmentRole[] {
  const allowed = new Set<RecruitmentRole>(["hrbp", "recruiter", "recruitment_lead"]);
  return array<unknown>(value).flatMap((item) => {
    const role = typeof item === "string" ? item : item && typeof item === "object" && "role" in item ? (item as { role?: unknown }).role : "";
    return typeof role === "string" && allowed.has(role as RecruitmentRole) ? [role as RecruitmentRole] : [];
  }).filter((item, index, items) => items.indexOf(item) === index);
}

function normalizeAnalysis(item: RecruitmentAIAnalysis): RecruitmentAIAnalysis {
  const rawReviewStatus = String(item.reviewStatus ?? "pending");
  const reviewStatus = rawReviewStatus === "accept"
    ? "accepted"
    : rawReviewStatus === "revise" || rawReviewStatus === "revised"
    ? "accepted_with_edits"
    : rawReviewStatus === "overturn" || rawReviewStatus === "reject" || rawReviewStatus === "overruled"
      ? "overturned"
      : item.reviewStatus;
  return { ...item, reviewStatus } as RecruitmentAIAnalysis;
}

function normalizeWorkspace(value: Partial<RecruitmentWorkspace> | undefined, fallbackRole: UserRole, fallbackUsername: string): RecruitmentWorkspace {
  const source = value ?? {};
  const currentUser = source.currentUser && typeof source.currentUser === "object" ? source.currentUser : undefined;
  const requisitions = array<RecruitmentRequisition>(source.requisitions).map((item) => ({
    ...item,
    positionId: item.positionId || "",
    businessUnit: item.businessUnit || "",
    department: item.department || "",
    businessReason: item.businessReason || "",
    jobProfile: item.jobProfile || (item.jobProfilePayload ? JSON.stringify(item.jobProfilePayload, null, 2) : ""),
  }));
  const applications = array<RecruitmentApplication>(source.applications).map((item) => ({
    ...item,
    stage: item.currentStage || item.stage || "new",
  }));
  return {
    ...EMPTY_RECRUITMENT_WORKSPACE,
    ...source,
    username: typeof source.username === "string" ? source.username : currentUser?.username || fallbackUsername,
    accountRole: activeUserRole(source.accountRole ?? currentUser?.systemRole ?? fallbackRole),
    readOnly: Boolean(source.readOnly || ["visitor", "department_manager"].includes(activeUserRole(fallbackRole)) || ["visitor", "department_manager"].includes(activeUserRole(source.accountRole ?? currentUser?.systemRole ?? fallbackRole))),
    recruitmentRoles: recruitmentRoles(source.recruitmentRoles),
    recruitmentMemberships: array(source.recruitmentMemberships),
    people: array(source.people),
    requisitions,
    positions: array<RecruitmentPosition>(source.positions),
    assignments: array(source.assignments),
    jobs: array(source.jobs),
    candidates: array(source.candidates),
    applications,
    stageEvents: array(source.stageEvents),
    interviews: array(source.interviews),
    feedback: array(source.feedback),
    decisions: array(source.decisions),
    documents: array(source.documents),
    analyses: array<RecruitmentAIAnalysis>(source.analyses).map(normalizeAnalysis),
    candidateArchives: array(source.candidateArchives),
    recycleItems: array(source.recycleItems),
    legacyRecords: array(source.legacyRecords),
  };
}

function dateLabel(value: string | undefined) {
  if (!value) return "待确认";
  const time = timestampMs(value);
  return Number.isFinite(time)
    ? new Date(time).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" })
    : value;
}

function snapshotTime(value: string | undefined) {
  const time = timestampMs(value);
  return Number.isFinite(time) ? time : 0;
}

function daysSince(value: string | undefined, referenceTime: number) {
  if (!value || !referenceTime) return 0;
  const time = timestampMs(value);
  return Number.isFinite(time) ? Math.max(0, Math.floor((referenceTime - time) / 86_400_000)) : 0;
}

function durationLabel(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "进行中 / 未完成";
  if (value < 1_000) return "不足 1 秒";
  const seconds = Math.round(value / 1_000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${seconds % 60} 秒`;
}

function fileSize(value: number) {
  if (!value) return "大小未知";
  return value < 1_048_576 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / 1_048_576).toFixed(1)} MB`;
}

function formText(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

function isView(value: string | null): value is RecruitmentView {
  return value === "inbox" || views.some((item) => item.id === value);
}

export function recruitmentStatusTone(status: string): "neutral" | "draft" | "info" | "success" | "warning" | "danger" {
  if (["reject", "rejected", "failed", "error", "blocked", "no", "strong_no"].includes(status)) return "danger";
  if (["open", "running", "in_progress"].includes(status)) return "info";
  if (["hold", "needs_review", "clarification", "on_hold", "offer", "submitted", "uncertain"].includes(status)) return "warning";
  if (["pass", "approved", "completed", "passed", "confirmed", "hired", "accepted", "applied", "audited", "active", "merged", "succeeded", "yes", "strong_yes", "qualified"].includes(status)) return "success";
  if (status === "draft" || status === "pending_review") return "draft";
  return "neutral";
}

function queueTimeLabel(at: string, now: number, category: string) {
  const elapsed = now - timestampMs(at);
  if (!Number.isFinite(elapsed) || !at) return "";
  if (elapsed < 0 || category === "round") return compactDateLabel(at);
  const hours = Math.floor(elapsed / 3_600_000);
  const duration = hours >= 24 ? Math.floor(hours / 24) + " 天" : hours ? hours + " 小时" : "不足 1 小时";
  return (category === "resume" ? "最早一份已等 " : "已等待 ") + duration;
}

function compactDateLabel(value: string | undefined) {
  if (!value) return "待确认";
  const time = timestampMs(value);
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai" }).format(new Date(time))
    : value;
}

function analysisFailureTarget(workspace: RecruitmentWorkspace, analysis: RecruitmentAIAnalysis): { view: RecruitmentView; params: Record<string, string> } {
  if (analysis.ownerType === "requisition") return { view: "jobs", params: { jobId: workspace.requisitions.find(item => item.id === analysis.ownerId)?.positionId || "" } };
  if (analysis.ownerType === "application") return { view: "applications", params: { applicationId: analysis.ownerId } };
  if (analysis.ownerType === "candidate") return { view: "talents", params: { candidateId: analysis.ownerId } };
  if (analysis.ownerType === "job") return { view: "jobs", params: { jobId: analysis.ownerId } };
  const interview = workspace.interviews.find((item) => item.id === analysis.ownerId);
  return { view: "interviews", params: interview ? { applicationId: interview.applicationId, interviewId: interview.id } : {} };
}

type SuggestedInterviewDraft = import('../../lib/recruitment/recommendationTypes').SuggestedInterviewDraft;
type OpenApplicationAction = (action: ApplicationNextAction, draft?: SuggestedInterviewDraft) => void;
type ScheduledRoundDraft = { applicationId:string; applicationVersion?:number; availability:string; interviewerUsernames?:string[]; roundNumber?:number; afterInterviewId?:string };
type LoadWorkspace = (quiet?: boolean, upstreamSignal?: AbortSignal) => Promise<void>;
type RecruitmentPollError = { message: string; recoverable: true };
const RECRUITMENT_WORKSPACE_KEY = "recruitment:workspace";
function requestError(caught: unknown, fallback: string) {
  return caught instanceof Error ? caught.message : fallback;
}
function isAbortError(caught: unknown) {
  return caught instanceof Error && caught.name === "AbortError";
}

export function RecruitmentOperatingSystem({ accountRole, companyName, organizationDirectory, personalAccess, readOnlyAccess = false, suppressReadOnlyBanner = false, username }: { accountRole: UserRole; companyName?: string; organizationDirectory: OrganizationDirectory; personalAccess?: "assignment" | "interview"; readOnlyAccess?: boolean; suppressReadOnlyBanner?: boolean; username: string }) {
  const allowedViews = personalAccess === "interview" ? interviewViews : personalAccess === "assignment" ? personalViews
    : accountRole === "department_manager" ? departmentViews : undefined;
  const motion = useSiteMotion();
  const workflowDialogs=useDialogs();
  const { registerRun: registerAiRun } = useAiRunDock();
  const [workspace, setWorkspace] = useState(() => normalizeWorkspace(undefined, accountRole, username));
  const [receivedAt, setReceivedAt] = useState(() => Date.now());
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const acceptWorkspace = useCallback((incoming: Partial<RecruitmentWorkspace>) => {
    const next = normalizeWorkspace(incoming, accountRole, username);
    setWorkspace(readOnlyAccess ? {...next,readOnly:true} : next);
    setReceivedAt(Date.now());
    setWorkspaceLoaded(true);
  }, [accountRole, username,readOnlyAccess]);
  const [view, setView] = useState<RecruitmentView>("dashboard");
  const recycle = useOverlayQueryParam("recycle");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState<RecruitmentPollError | null>(null);
  const [notice, setNotice] = useState("");
  const [legacyRequisitionId, setLegacyRequisitionId] = useState("");
  const [selectedApplicationId, setSelectedApplicationId] = useState("");
  const [firstInterviewLink, setFirstInterviewLink] = useState("");
  const [receiptQuery, setReceiptQuery] = useState("");
  const [selectedInterviewRouteId, setSelectedInterviewRouteId] = useState("");
  const [interviewTask, setInterviewTask] = useState("");
  const [offerTarget,setOfferTarget] = useState<{id:string;version:number}>();
  const [arrivalId,setArrivalId] = useState('');
  const [offlineArrival,setOfflineArrival] = useState(false);
  const [hireReview,setHireReview] = useState<''|'incomplete'|'revoked'>('');
  const [reviewArrivalRoster,setReviewArrivalRoster] = useState(false);
  const [handoff,setHandoff] = useState<{person:string;record?:RecruitmentHandoff} | null>(null);
  const arrival = workspace.applications.find(a=>a.id===arrivalId && (offlineArrival ? canRecordOfflineResult(a.stage,'hired') : a.stage==='accepted'));
  const arrivalPosition = applicationPosition(workspace,arrival);
  const arrivalRequisition = arrival && workspace.requisitions.find(r=>r.id===arrival.requisitionId);
  const [firstDraft, setFirstDraft] = useState<ScheduledRoundDraft | null>(null);
  const nextActions = useMemo(() => applicationNextActions(workspace), [workspace]);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [documentDrawer,setDocumentDrawer]=useState(false);
  const [drawerPreview,setDrawerPreview]=useState(false);
  const openedQueueInThisPage=useRef(false);
  const [documentDrafts]=useState(()=>new Map<string,DocumentTextDraft>());
  const [talentQuery, setTalentQuery] = useState("");
  const [talentRoute,setTalentRoute]=useState<TalentDirectoryRoute>(firstTalentPage);
  const lastTalentLocation=useRef<(TalentDirectoryLocation & {scope:string})|null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [positionCreateLink, setPositionCreateLink] = useState<{ standardId?: string } | null>(null);
  const canOpenPositionCreateLink = workspaceLoaded && !loading && !personalAccess && professionalRecruitmentAccess(workspace);
  const [requestCoordinator] = useState(createLatestRequestCoordinator);
  const loadRef = useRef<LoadWorkspace>(async () => {});
  const pollerRef = useRef<ReturnType<typeof createVisibilityPoller> | null>(null);
  const mountedRef = useRef(false);
  const hasActiveAnalysis = workspace.analyses.some((item) => item.status === "queued" || item.status === "running" || item.status === "canceling");
  const hasPendingCalendar = workspace.interviews.some((item) => item.feishuCalendar?.status === "pending" || item.feishuCalendar?.status === "syncing"
    || (view === 'interviews' && item.id === selectedInterviewRouteId && ['failed','unbound'].includes(item.feishuCalendar?.status || '')));
  const pollingEnabled = (hasActiveAnalysis || hasPendingCalendar) && !busy && !loading;
  const pollingEnabledRef = useRef(pollingEnabled);
  const pollingIntervalRef = useRef(2_000);

  const load = useCallback<LoadWorkspace>(async (quiet = false, upstreamSignal) => {
    if (!mountedRef.current) return;
    const lease = requestCoordinator.begin(RECRUITMENT_WORKSPACE_KEY, upstreamSignal);
    if (!quiet) {
      pollingEnabledRef.current = false;
      pollerRef.current?.syncNow();
      setLoading(true);
      setError("");
      setPollError(null);
    }
    try {
      const candidateId = new URLSearchParams(window.location.search).get("candidateId");
      const { response, data } = await fetchForgeJson<RecruitmentApiResponse>(recruitmentWorkspaceApiHref(candidateId), {
        cache: "no-store",
        signal: lease.signal,
      });
      if (!response.ok) throw new Error(data.error || "招聘工作台读取失败。");
      if (!requestCoordinator.isCurrent(lease, RECRUITMENT_WORKSPACE_KEY)) return;
      if (!data.workspace) throw new Error("招聘工作台未返回数据，请重试。");
      acceptWorkspace(data.workspace);
      setPollError(null);
    } catch (caught) {
      if (lease.signal.aborted || !requestCoordinator.isCurrent(lease, RECRUITMENT_WORKSPACE_KEY) || isAbortError(caught)) return;
      if (quiet && upstreamSignal) throw caught;
      setError(requestError(caught, "招聘工作台读取失败。"));
    } finally {
      if (!quiet && mountedRef.current && requestCoordinator.isCurrent(lease, RECRUITMENT_WORKSPACE_KEY)) setLoading(false);
    }
  }, [acceptWorkspace, requestCoordinator]);

  useEffect(() => {
    loadRef.current = load;
    pollingEnabledRef.current = pollingEnabled;
    pollingIntervalRef.current = hasActiveAnalysis ? 2_000 : 15_000;
  }, [load, pollingEnabled, hasActiveAnalysis]);

  const hasDatedHold=workspace.decisions.some(d=>d.outcome==='hold' && d.followUpOn);
  useEffect(()=>{
    if (!hasDatedHold || !workspace.generatedAt) return;
    const reference=beijingDate(workspace.generatedAt);
    const refreshDay=()=>{if (document.visibilityState==='visible' && beijingDate(Date.now())!==reference) void loadRef.current(true);};
    const elapsed=(Date.now()+8*3_600_000)%86_400_000;
    const timer=window.setTimeout(refreshDay,86_400_000-elapsed+100);
    document.addEventListener('visibilitychange',refreshDay);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',refreshDay);};
  },[hasDatedHold,workspace.generatedAt]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  useEffect(() => {
    mountedRef.current = true;
    const poller = createVisibilityPoller({
      intervalMs: 2_000,
      enabled: () => pollingEnabledRef.current,
      isVisible: () => document.visibilityState === "visible",
      run: (signal: AbortSignal) => loadRef.current(true, signal),
      onError: (caught: unknown) => {
        if (mountedRef.current) setPollError({ message: requestError(caught, "招聘工作台轮询失败。"), recoverable: true });
      },
      setTimer: (callback: () => void, delay: number) => window.setTimeout(callback, Math.max(delay, pollingIntervalRef.current)),
      clearTimer: (timer: number) => window.clearTimeout(timer),
    });
    pollerRef.current = poller;
    const visibilityChanged = () => poller.visibilityChanged();
    document.addEventListener("visibilitychange", visibilityChanged);
    poller.start();
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", visibilityChanged);
      poller.stop();
      pollerRef.current = null;
      requestCoordinator.invalidate();
    };
  }, [requestCoordinator]);

  useEffect(() => {
    pollerRef.current?.syncNow();
  }, [pollingEnabled]);

  useEffect(() => {
    const syncLocation = () => {
      setFirstDraft(null);
      const url = new URL(window.location.href);
      setFirstInterviewLink(url.searchParams.get("view") === "applications" && url.searchParams.get("action") === "schedule-first" ? url.searchParams.get("applicationId") || "" : "");
      if (window.location.hash === "#resume-inbox" && !allowedViews) {
        setView("inbox");
        window.history.replaceState({}, "", `${url.pathname}?view=inbox`);
        return;
      }
      const next = url.searchParams.get("view");
      const requested = next === "requisitions" ? "jobs" : isView(next) ? next : "dashboard";
      const focusedCandidate = requested === "talents" && Boolean(url.searchParams.get("candidateId"));
      const nextView = allowedViews && !allowedViews.includes(requested) && !focusedCandidate ? allowedViews[0] : requested;
      setView(nextView);
      if (nextView !== "jobs") setPositionCreateLink(null);
      if (next === "jobs" && nextView === "jobs" && url.searchParams.get("action") === "create" && canOpenPositionCreateLink) {
        setPositionCreateLink({ standardId: url.searchParams.get("standardId") ?? undefined });
        url.searchParams.delete("action");
        url.searchParams.delete("standardId");
        window.history.replaceState(window.history.state, "", url);
      }
      setLegacyRequisitionId(next === "requisitions" ? url.searchParams.get("requisitionId") ?? "" : "");
      setReceiptQuery(url.searchParams.has("recommendationId") ? url.search : "");
      setSelectedApplicationId(url.searchParams.get("applicationId") ?? "");
      setSelectedInterviewRouteId(url.searchParams.get("interviewId") ?? "");
      setInterviewTask(url.searchParams.get("task") ?? "");
      setOfferTarget(url.searchParams.has('offerId') ? {id:url.searchParams.get('offerId')!,version:Number(url.searchParams.get('offerVersion'))} : undefined);
      setSelectedDocumentId(url.searchParams.get("documentId") ?? "");
      setDocumentDrawer(Boolean(openedQueueInThisPage.current && url.searchParams.has("documentId") && window.history.state?.recruitmentQueueDepth));
      setDrawerPreview(false);
      if(next==="dashboard" && !url.searchParams.has("documentId") && openedQueueInThisPage.current && window.history.state?.recruitmentQueueFocus) window.requestAnimationFrame(restoreRecruitmentQueuePosition);
      setSelectedCandidateId(url.searchParams.get("candidateId") ?? "");
      setTalentRoute(readTalentDirectoryRoute(url.searchParams));
      setTalentQuery(next === "talents" ? url.searchParams.get("q") ?? window.history.state?.talentLibrarySearch ?? "" : "");
      setSelectedJobId(url.searchParams.get("jobId") ?? "");
    };
    syncLocation();
    window.addEventListener("popstate", syncLocation);
    window.addEventListener("hashchange", syncLocation);
    return () => {
      window.removeEventListener("popstate", syncLocation);
      window.removeEventListener("hashchange", syncLocation);
    };
  }, [allowedViews, canOpenPositionCreateLink]);

  useEffect(() => {
    if (loading || new URL(window.location.href).searchParams.get("view") !== "requisitions") return;
    const positionId = workspace.requisitions.find(item => item.id === legacyRequisitionId)?.positionId || "";
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("view", "jobs");
    if (positionId) url.searchParams.set("jobId", positionId);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }, [legacyRequisitionId, loading, workspace.requisitions]);

  function browseTalents(next:TalentDirectoryLocation, replace=false) {
    const url = new URL(window.location.href);
    if(url.searchParams.get("view")!=="talents")return;
    writeTalentDirectoryRoute(url,next);
    if(next.candidateId!==url.searchParams.get("candidateId"))url.searchParams.delete("applicationId");
    // An automatic preview of the first row must not turn a directory URL into a profile link.
    if (!next.candidateId) url.searchParams.delete("candidateId");
    else if (!replace || url.searchParams.has("candidateId")) url.searchParams.set("candidateId", next.candidateId);
    if(next.query!==talentQuery)url.searchParams.delete("q");
    const state={...window.history.state,talentLibrarySearch:next.query};
    if(replace || url.href===window.location.href)window.history.replaceState(state,"",url);
    else window.history.pushState(state,"",url);
    setTalentQuery(next.query);setTalentRoute({category:next.category,page:next.page});setSelectedCandidateId(next.candidateId);
    lastTalentLocation.current={...next,scope:tenantStorageKey("recruitment-library")+":"+workspace.username};
  }

  useEffect(() => {
    if (!firstInterviewLink || loading || error || view !== "applications" || selectedApplicationId !== firstInterviewLink) return;
    let cancelled = false;
    queueMicrotask(() => {
      const url = new URL(window.location.href);
      if (cancelled || url.searchParams.get("action") !== "schedule-first" || url.searchParams.get("applicationId") !== firstInterviewLink) return;
      url.searchParams.delete("action");
      window.history.replaceState(window.history.state, "", url);
      const app = workspace.applications.find(item => item.id === firstInterviewLink);
      const next = nextActions.get(firstInterviewLink);
      if (app && next?.kind === "schedule" && canScheduleApplication(workspace,app)) {
        setFirstDraft({applicationId:app.id,applicationVersion:app.version ?? 1,availability:""});
        return;
      }
      setFirstInterviewLink("");
      if (!app || !["screening","interview"].includes(app.stage)) return;
      const round = workspace.interviews.filter(item=>item.applicationId===app.id && item.status!=="cancelled")
        .sort((a,b)=>a.roundNumber-b.roundNumber || a.scheduledAt.localeCompare(b.scheduledAt))[0];
      if (round) {
        window.history.replaceState(window.history.state, "", interviewHref(app.id,round.id,url.searchParams.get("candidateId") || undefined));
        setSelectedInterviewRouteId(round.id);
        setInterviewTask("");
        setView("interviews");
      }
    });
    return () => {cancelled = true;};
  }, [firstInterviewLink,loading,error,view,selectedApplicationId,workspace,nextActions]);

  function finishCreatingApplication(id?: string) {
    if (!id && window.history.state?.recruitmentCreateOrigin) {
      // Close before the draft key changes. The history traversal completes asynchronously.
      setInterviewTask("");
      window.history.back();
      return;
    }
    navigate("applications", id ? {applicationId:id} : {}, undefined, true);
  }

  function navigate(next: RecruitmentView, params: Record<string, string> = {}, source?: HTMLElement, replace = false) {
    if (allowedViews && !allowedViews.includes(next)) return;
    if (!params.candidateId && selectedCandidateId && ["applications", "interviews", "offers"].includes(next) &&
      workspace.applications.some(app => app.id === params.applicationId && app.candidateId === selectedCandidateId)) {
      params = { ...params, candidateId: selectedCandidateId };
    }
    const update = () => {
    setFirstInterviewLink("");
    setFirstDraft(null);
    setHandoff(null);
    if (next !== "jobs") setPositionCreateLink(null);
    setArrivalId("");
    setError("");
    const url = new URL(window.location.href);
    const talentScope=tenantStorageKey("recruitment-library")+":"+workspace.username;
    if(view==="talents" && next!=="talents")lastTalentLocation.current={...talentRoute,query:talentQuery,candidateId:selectedCandidateId,scope:talentScope};
    const remembered=next==="talents" && view!=="talents" && !Object.keys(params).length &&
      lastTalentLocation.current?.scope===talentScope ? lastTalentLocation.current:null;
    url.hash = "";
    url.search = "";
    url.searchParams.set("view", next);
    const search = next==="talents" && view==="talents" ? talentQuery : remembered?.query || "";
    const directory=next==="talents" && view==="talents"?talentRoute:remembered||firstTalentPage;
    if(next==="talents")writeTalentDirectoryRoute(url,directory);
    if(remembered?.candidateId)url.searchParams.set("candidateId",remembered.candidateId);
    setTalentRoute({category:directory.category,page:directory.page});
    setTalentQuery(search);
    Object.entries(params).forEach(([key, value]) => value && url.searchParams.set(key, value));
    const historyState:Record<string,unknown> = next==='applications' && view==='applications' ? {recruitmentCandidateFilters:window.history.state?.recruitmentCandidateFilters} : {};
    if (next === "applications" && params.task === "create-application") historyState.recruitmentCreateOrigin = true;
    const openingQueueFile=Boolean(next==="dashboard" && params.documentId && view==="dashboard" && (!selectedDocumentId || documentDrawer));
    if(openingQueueFile){
      if(!selectedDocumentId){
        window.history.replaceState({...window.history.state,recruitmentQueueFocus:params.documentId,recruitmentQueueScroll:window.scrollY},"");
      }
      openedQueueInThisPage.current=true;
      historyState.recruitmentQueueDepth=1;
    }
    if(replace || (documentDrawer && openingQueueFile))window.history.replaceState(historyState,"",`${url.pathname}${url.search}`);
    else window.history.pushState(search ? { talentLibrarySearch: search } : historyState, "", `${url.pathname}${url.search}`);
    window.dispatchEvent(new Event("forge-workspace-view"));
    setDocumentDrawer(openingQueueFile);
    setDrawerPreview(false);
    setView(next);
    setLegacyRequisitionId("");
    setReceiptQuery("");
    setSelectedApplicationId(params.applicationId ?? "");
    setSelectedInterviewRouteId(params.interviewId ?? "");
    setInterviewTask(params.task ?? "");
    setOfferTarget(params.offerId ? {id:params.offerId,version:Number(params.offerVersion)} : undefined);
    setSelectedDocumentId(params.documentId ?? "");
    setSelectedCandidateId(params.candidateId ?? remembered?.candidateId ?? "");
    setSelectedJobId(params.jobId ?? "");
    };
    const detailSelector = next === "talents" ? ".ros-talent-library-layout .ros-detail-panel" : next === "jobs" ? ".ros-position-master-detail .ros-detail-panel" : next === "recycle" ? ".ros-process-recycle .ros-detail-panel" : "";
    const previousId=next==='talents'?selectedCandidateId:next==='jobs'?selectedJobId:selectedApplicationId;
    const nextId=params.candidateId??params.jobId??params.applicationId??'';
    if (!source || next !== view || !detailSelector || previousId===nextId) { update(); return; }
    const detail = () => document.querySelector<HTMLElement>(detailSelector);
    const opening = Boolean(params.candidateId || params.jobId || params.applicationId);
    const previous = detail();
    const enabled = motion.enabled && motion.getInputMode() === "pointer";
    if (next === "jobs" && opening && previous) {
      transitionContent({
        kind: "detail",
        direction: 1,
        update: enabled && !motion.reducedMotion ? () => flushSync(update) : update,
        enabled,
        reducedMotion: motion.reducedMotion,
        entryOnly: true,
        region: detail,
      });
      return;
    }
    transitionContent({kind:"detail",direction:opening?1:-1,update,enabled,reducedMotion:motion.reducedMotion,
      source:opening?source:previous,title:(opening?source:previous)?.querySelector<HTMLElement>("h2,h3,b")??null,
      region:()=>opening?detail():source,targetTitle:()=>(opening?detail():source)?.querySelector<HTMLElement>("h2,h3,b")??null,
    });
  }

  function openNextAction(action: ApplicationNextAction, draft?:SuggestedInterviewDraft) {
    const { applicationId, interviewId } = action;
    const application = workspace.applications.find(a=>a.id===applicationId);
    if (action.kind === 'schedule' || action.kind==='schedule_next') {
      if (application && canScheduleApplication(workspace, application)) {
        const following=action.kind==='schedule_next' ? application.nextInterview : undefined;
        if (action.kind==='schedule_next' && (!following || following.previousInterviewId!==interviewId)) return;
        setError('');
        setFirstDraft({applicationId,applicationVersion:application.version ?? 1,availability:draft?.availableTime ?? '',interviewerUsernames:draft?.interviewerUsernames,roundNumber:following?.roundNumber ?? 1,afterInterviewId:following?.previousInterviewId});
      }
    } else if (action.kind === 'offline_accept' && application?.stage==='offer' && application.legacyOfferDispatch) {
      const eventId=application.legacyOfferDispatch.eventId;
      void (async()=>{
        const evidence=await workflowDialogs.prompt({title:'记录候选人线下接受',description:`${candidateName(workspace,application.candidateId)} · ${applicationPositionName(workspace,application)}`,
          inputLabel:'候选人答复凭据',placeholder:'例如：本人邮件回复的日期和确认内容',required:true,confirmLabel:'记录已接受'});
        if (!evidence?.trim()) return;
        if (canScheduleApplication(workspace,application)) await act('transition_application',{id:applicationId,toStage:'accepted',version:application.version,legacyOfferEventId:eventId,
          reason:'已核对候选人线下接受答复',evidence:evidence.trim(),idempotencyKey:crypto.randomUUID()},'已记录线下接受，等待实际到岗。');
        else if(application.canDecide && !workspace.readOnly) await act('create_decision',{applicationId,outcome:'hire',expectedVersion:application.version,legacyOfferEventId:eventId,
          rationale:'已核对候选人线下接受答复',evidence:evidence.trim()},'已记录线下接受，等待实际到岗。');
      })();
    } else if (action.kind === 'arrival' || action.kind === 'offline_arrival') {
      setOfflineArrival(action.kind === 'offline_arrival');
      setError('');setReviewArrivalRoster(false);setHireReview('');setArrivalId(applicationId);
    } else if (action.kind === 'offer') {
      navigate('offers', {applicationId,offerId:action.offerId || '',offerVersion:action.offerVersion ? String(action.offerVersion) : '',task:action.prepareOffer ? 'prepare':''});
    } else if (action.kind==='application') {
      navigate('applications',{applicationId});
    } else if (interviewId || action.kind==='decision') {
      const task = action.kind === 'feedback' || action.kind === 'decision' ? action.kind : '';
      navigate('interviews', {applicationId, interviewId:interviewId || '', task});
    }
  }

  function closeInterviewTask() {
    if (!interviewTask) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('task');
    window.history.replaceState(window.history.state, '', url);
    setInterviewTask('');
  }

  async function refreshWorkspaceAfterMutation(timeoutMs = 15_000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      await load(true, controller.signal);
    } catch {
      // Mutation already committed; avoid locking the page if follow-up refresh times out.
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function act(action: string, payload: Record<string, unknown> = {}, success = "操作已保存。") {
    if ((workspace.readOnly && action !== "submit_feedback") || busy) return null;
    requestCoordinator.invalidate(RECRUITMENT_WORKSPACE_KEY);
    setBusy(action);
    setError("");
    setPollError(null);
    setNotice("");
    const actionController = new AbortController();
    const actionTimeout = window.setTimeout(() => actionController.abort(), 25_000);
    try {
      const endpoint = action === "update_document_text" ? "/api/recruitment-os/files"
        : recruitmentWorkspaceApiHref(action === "delete_document" ? selectedCandidateId : undefined);
      const body = action === "update_document_text" ? payload : { action, ...payload };
      const { response, data } = await fetchForgeJson<RecruitmentApiResponse>(endpoint, {
        method: action === "update_document_text" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: actionController.signal,
      });
      window.clearTimeout(actionTimeout);
      if (!response.ok) {
        if (action === "transition_application" && payload.toStage === "hired") {
          if (data.code === "BG_CHECK_INCOMPLETE_CONFIRM_REQUIRED") setHireReview("incomplete");
          if (data.code === "BG_CHECK_REVOKED_BLOCKED") setHireReview("revoked");
        }
        if (action === "transition_application" && payload.toStage === "hired" && data.code === "HIRE_ROSTER_IDENTITY_REVIEW") setReviewArrivalRoster(true);
        if (response.status === 409 && (action === "schedule_interview" || action === "create_application" || action === "set_candidate_position_link")) {
          await refreshWorkspaceAfterMutation();
        }
        throw new Error(data.error || "操作没有完成。");
      }
      const connectedRunKey = response.status === 202
        && data.run
        && typeof data.run === "object"
        && !Array.isArray(data.run)
        && typeof (data.run as Record<string, unknown>).runKey === "string"
        ? String((data.run as Record<string, unknown>).runKey)
        : "";
      if (connectedRunKey) {
        registerAiRun(connectedRunKey);
        void fetchForgeJson<RecruitmentApiResponse>("/api/ai-runs/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runKey: connectedRunKey }),
        }).then(({ response: executionResponse, data: executionData }) => {
          if (!executionResponse.ok) throw new Error(executionData.error || "实时执行连接暂不可用，任务已保留，请稍后查看状态。");
          return loadRef.current(true);
        }).catch((caught) => {
          if (mountedRef.current) setError(requestError(caught, "实时执行连接已中断，任务已保留，请稍后查看状态。"));
        });
      }
      if (!mountedRef.current) return null;
      if (action === "delete_document") requestCoordinator.invalidate(RECRUITMENT_WORKSPACE_KEY);
      if (data.workspace) acceptWorkspace(data.workspace);
      else if (action === "delete_document" && data.warning === "workspace_refresh_failed") {
        const { id } = data.item as { id: string };
        setWorkspace(current => ({ ...current, documents: current.documents.filter(document => document.id !== id) }));
      }
      if (action !== "delete_document") await refreshWorkspaceAfterMutation();
      if (!mountedRef.current) return null;
      if (action === 'transition_application' && payload.toStage === 'hired') {
        const applicant = workspace.applications.find(a=>a.id===payload.id);
        setHandoff({person:applicant ? candidateName(workspace,applicant.candidateId) : '候选人',record:data.handoff});
      }
      const reused=action==="create_application" && data.item && typeof data.item==="object" &&
        "reusedPositionApplication" in data.item && data.item.reusedPositionApplication===true;
      const push = action === "complete_interview" ? data.feishuEvaluationPush : undefined;
      const pushMessage = push
        ? push.sent > 0 && push.failed === 0
          ? `本轮面试已结束，已向 ${push.sent} 位评估人推送飞书反馈卡片。`
          : push.sent > 0 && push.failed > 0
            ? `本轮面试已结束，已推送 ${push.sent} 张飞书反馈卡片，另有 ${push.failed} 位推送失败。`
            : push.failed > 0
              ? "本轮面试已结束，飞书反馈卡片推送失败，请评估人在网页填写。"
              : ""
        : "";
      setNotice(reused ? "此人已有该岗位的申请，已复用原申请记录。" :
        pushMessage || data.message || (response.status === 202 ? "AI 任务已进入队列。" : success));
      return data.item ?? data.run ?? true;
    } catch (caught) {
      if (mountedRef.current) {
        const message = isAbortError(caught)
          ? "请求响应超时，请稍后刷新页面确认结果。"
          : caught instanceof Error ? caught.message : "操作没有完成。";
        setError(message);
      }
      return null;
    } finally {
      window.clearTimeout(actionTimeout);
      if (mountedRef.current) setBusy("");
    }
  }

  async function upload(ownerType: RecruitmentDocument["ownerType"], ownerId: string, file: File, preparedMaterial?: Awaited<ReturnType<typeof extractProjectMaterial>>) {
    if (workspace.readOnly || busy) return null;
    requestCoordinator.invalidate(RECRUITMENT_WORKSPACE_KEY);
    setBusy(`upload-${ownerType}-${ownerId}`);
    setError("");
    setPollError(null);
    try {
      const body = new FormData();
      body.set("entityType", ownerType);
      body.set("entityId", ownerId);
      if (ownerType==="candidate" && !ownerId) body.set("mode","talent-resume-import");
      body.set("documentType", ownerType === "interview" ? "transcript" : ownerType === "candidate" ? "resume" : "supporting_material");
      body.set("file", file);
      let extractionError = "";
      try {
        const material = preparedMaterial ?? await extractProjectMaterial(file);
        body.set("extractedText", material.content);
        body.set("locations", JSON.stringify(material.locations));
      } catch (caught) {
        extractionError = caught instanceof Error ? caught.message : "附件中没有提取到可读文字";
        body.set("extractedText", "");
        body.set("locations", "[]");
        body.set("extractionError", extractionError);
      }
      if (!mountedRef.current) return null;
      const response = await fetch("/api/recruitment-os/files", { method: "POST", body });
      const data = await response.json().catch(() => ({})) as RecruitmentApiResponse;
      if (!response.ok) throw new Error(data.error || "附件上传失败。");
      if (!mountedRef.current) return null;
      if (data.workspace) acceptWorkspace(data.workspace);
      await refreshWorkspaceAfterMutation();
      if (!mountedRef.current) return null;
      const item = data.item && typeof data.item === "object" ? data.item as RecruitmentDocument : null;
      setNotice(item?.reusedResume ? "这份简历已经导入，已打开对应人才档案。" : extractionError
        ? `附件原件已保存，但自动读取失败：${extractionError}。请展开“附件原文”，粘贴可读文字并保存后再运行 AI。`
        : "附件已保存。");
      return item;
    } catch (caught) {
      if (mountedRef.current) setError(caught instanceof Error ? caught.message : "附件上传失败。");
      return null;
    } finally {
      if (mountedRef.current) setBusy("");
    }
  }

  function selectView(next: RecruitmentView) {
    if (next === view || (allowedViews && !allowedViews.includes(next))) return;
    if (next === "recycle") {
      cancelContentTransition();
      recycle.open("1");
    } else navigate(next);
  }
  useSectionNavigation("/recruitment", value => {
    if (isView(value) && value !== view && (!allowedViews || allowedViews.includes(value))) navigate(value);
  });
  const visibleError = error || pollError?.message || "";
  const hired = workspace.applications.find(application => application.id === selectedApplicationId && application.stage === "hired"
    && (view === "applications" || (view === "talents" && application.candidateId === selectedCandidateId)));
  function openTalentApplication(applicationId: string) {
    const item = workspace.applications.find(application => application.id === applicationId);
    if (item?.stage === "hired") navigate("talents", { candidateId: item.candidateId, applicationId });
    else navigate("applications", { applicationId });
  }
  const showReadOnlyBanner = workspace.readOnly && !suppressReadOnlyBanner;
  useTransientToast(arrival && hireReview ? "" : visibleError, "error", { key: "recruitment-workspace-error" });
  useTransientToast(notice, "success", { key: "recruitment-workspace-notice" });
  const Shell=view==="dashboard" && selectedDocumentId && !documentDrawer ? AttachmentPageShell : PageShell;
  const closeDocumentDrawer=()=>{if(!busy){if(drawerPreview)setDrawerPreview(false);else window.history.back();}};
  return (
    <Shell
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator />{view === "dashboard" ? <span aria-current="page">招聘工作台</span> : <><Link href="/recruitment">招聘工作台</Link><BreadcrumbSeparator /><span aria-current="page">{views.find(v => v.id === view)?.label}</span></>}</>}
      className="recruitment-shell"
      tabs={<RecruitmentViewNavigation view={view === "talents" && personalAccess ? personalAccess === "interview" ? "interviews" : "applications" : view} navigate={selectView} allowed={allowedViews}/>}
      title="招聘工作台"
    >
      <section className="recruitment-os ui-form-scope" data-busy={busy ? "true" : undefined}>
        {busy && <div aria-live="polite" className="ros-process-indicator" role="status"><i aria-hidden="true" /><span>{busy === "extract_document" ? "正在登记字段提取任务…" : busy === "analyze" ? "正在登记 AI 证据分析任务…" : busy === "schedule_interview" ? "正在保存面试安排…" : busy === "complete_interview" ? "正在结束面试并推送评分卡片…" : busy === "delete_interview" ? "正在删除面试…" : busy === "submit_feedback" ? "正在提交面试评估…" : "正在处理当前操作…"}</span></div>}

        {showReadOnlyBanner && <div className="ros-access-boundary"><b>只读模式</b><span>{workspace.accountRole === "department_manager" ? "可查看已分配中心 / 部门内的岗位、简历、AI 分析、面试、录用通知书与到岗全流程；只有被安排为本轮面试官时，才能提交本人独立反馈。" : "当前账号只能查看已授权招聘资料，所有保存、阶段迁移、分析和删除操作均已禁用。"}</span></div>}
        {pollError && !error && <div className="ros-retry-action"><Button icon={<RefreshCw size={16} strokeWidth={1.8}/>}  onClick={() => { setPollError(null); void load(); }} size="small">重试</Button></div>}


        <div data-motion-region="tab">{loading ? <LoadingState /> : !workspaceLoaded ? <section className="rw-load-error" role="alert"><h2>暂时无法读取招聘工作台</h2><p>{error || "请重试加载岗位和申请。"}</p><Button icon={<RefreshCw size={16}/>} onClick={() => void load()}>重新加载</Button></section> : <>
          {view==="dashboard" && (!selectedDocumentId || documentDrawer) && <Dashboard receivedAt={receivedAt} workspace={workspace} navigate={navigate} nextActions={nextActions} onOpenAction={openNextAction} busy={busy}/>}
          <DialogPresence>{view==="dashboard" && Boolean(selectedDocumentId) && documentDrawer && <Drawer open size="xl" motion="smooth" ariaLabel="附件核对" className="ros-review-drawer recruitment-os" closeOnBackdrop={!busy} closeOnEscape={!busy} onClose={closeDocumentDrawer}>
            <OverlayHeader title="附件核对" deepLinkHref={"/recruitment?view=dashboard&documentId="+encodeURIComponent(selectedDocumentId)} deepLinkLabel="打开完整页面" onClose={closeDocumentDrawer} closeDisabled={Boolean(busy)}/>
            <OverlayBody><DocumentReview workspace={workspace} documentId={selectedDocumentId} navigate={navigate} act={act} busy={busy} drafts={documentDrafts} drawer={{expanded:drawerPreview,setExpanded:setDrawerPreview}}/></OverlayBody>
          </Drawer>}</DialogPresence>
          {view==="dashboard" && selectedDocumentId && !documentDrawer && <DocumentReview workspace={workspace} documentId={selectedDocumentId} navigate={navigate} act={act} busy={busy} drafts={documentDrafts}/>}
          {view === "applications" && <ApplicationWorkspace onFinishCreate={finishCreatingApplication} createRequested={interviewTask === "create-application"} onRequestCreate={() => navigate("applications", {task:"create-application"})} nextActions={nextActions} onOpenAction={openNextAction} receiptQuery={receiptQuery} workspace={workspace} selectedId={firstInterviewLink ? "" : selectedApplicationId} onSelect={(id) => navigate("applications", { applicationId: id })} act={act} busy={busy} error={error} />}
          {view === "interviews" && <InterviewWorkspace task={interviewTask} onTaskClose={closeInterviewTask} workspace={workspace} selectedInterviewRouteId={selectedInterviewRouteId} selectedApplicationId={selectedApplicationId} onSelectApplication={(id) => navigate("interviews", { applicationId: id })} onSelectInterview={(applicationId, interviewId) => navigate("interviews", { applicationId, interviewId })} onOffer={(id) => navigate("offers", { applicationId: id })} act={act} upload={upload} busy={busy} />}
          {view === "offers" && <OfferWorkspace act={act} prepareRequested={interviewTask==='prepare'} target={offerTarget} busy={busy} onChanged={() => void load(true)} workspace={workspace} selectedApplicationId={selectedApplicationId} navigate={navigate} />}
          {view === "analytics" && <RecruitmentAnalytics workspace={workspace} navigate={navigate} />}
          {view === "talents" && personalAccess && <ScopedCandidateDetail workspace={workspace} candidateId={selectedCandidateId} personalAccess={personalAccess} navigate={navigate}/>}
          {view === "talents" && !personalAccess && <TalentLibrary query={talentQuery} error={error} route={talentRoute} onBrowse={browseTalents} companyName={companyName} workspace={workspace} nextActions={nextActions} selectedId={selectedCandidateId} onSelect={(id, source) => navigate("talents", { candidateId: id }, source)} onSelectApplication={openTalentApplication} onRefresh={() => load(true)} act={act} upload={upload} busy={busy} />}
          {view === "recycle" && <ResumeRecycleBin workspace={workspace} selectedId={selectedApplicationId} onSelect={(id, source) => navigate("recycle", { applicationId: id }, source)} act={act} busy={busy} />}
          {view === "jobs" && <JobLibrary organizationDirectory={organizationDirectory} workspace={workspace} selectedId={selectedJobId || workspace.requisitions.find(item => item.id === legacyRequisitionId)?.positionId || ""} positionCreateLink={positionCreateLink} onCloseCreateLink={() => setPositionCreateLink(null)} onSelect={(id, source) => navigate("jobs", { jobId: id }, source)} onSelectApplication={(id) => navigate("applications", { applicationId: id })} act={act} busy={busy} />}
          {view === "inbox" && <InboxWorkspace workspace={workspace} role={accountRole} refresh={() => void load(true)} onOpenTalent={id => navigate("talents", { candidateId: id })} onOpenApplication={id => navigate("applications", { applicationId: id })} />}
        </>}</div>
        <DialogPresence>{recycle.value === "1" && !allowedViews && view !== "recycle" && !loading && workspaceLoaded &&
          <ResumeRecycleBin workspace={workspace} drawerClose={recycle.close} act={act} busy={busy}/>}</DialogPresence>
        <DialogPresence>{hired && !arrivalId && !handoff && <HiredApplicationHistory key={hired.id} workspace={workspace} item={hired}
          ownerName={ownerDisplayName(workspace, hired.ownerUsername)}
          title={candidateName(workspace, hired.candidateId) + " × " + applicationPositionName(workspace, hired)}
          dateLabel={dateLabel} decisionLabels={decisionLabels} onClose={() => {
            if (view === "talents") navigate("talents", { candidateId: hired.candidateId });
            else navigate("applications");
          }}>
          <section><ApplicationStageHistory workspace={workspace} applicationId={hired.id} /></section>
        </HiredApplicationHistory>}</DialogPresence>
        {handoff && <ArrivalReceipt person={handoff.person} handoff={handoff.record} onClose={()=>setHandoff(null)}/>}
        {arrival && <RecruitmentArrival hireReview={hireReview} canOverride={['owner','hrvp'].includes(workspace.accountRole)} offline={offlineArrival} key={arrival.id + ":" + arrival.version} application={arrival} person={candidateName(workspace,arrival.candidateId)} position={applicationPositionName(workspace,arrival)}
          center={arrivalPosition?.businessUnit || arrivalRequisition?.businessUnit || ''} department={arrivalPosition?.department || arrivalRequisition?.department || ''}
          directory={organizationDirectory} busy={Boolean(busy)} error={error} reviewRoster={reviewArrivalRoster}
          resetRoster={()=>{setReviewArrivalRoster(false);setError("");}} save={act} onClose={()=>{setArrivalId('');setError('');}}/>}
        {firstDraft && <CreateInterview key={firstDraft.applicationId} workspace={workspace} applicationId={firstDraft.applicationId}
          act={act} busy={busy} error={error} firstDraft={firstDraft} initialAvailability={firstDraft.availability} autoOpen
          onDismiss={() => {setFirstDraft(null);setFirstInterviewLink("");}} onSaved={interviewId => navigate('interviews',{applicationId:firstDraft.applicationId, interviewId})}/>}
        <RecommendationDetailDrawer />
      </section>
    </Shell>
  );
}

function AttachmentPageShell({children}:React.ComponentProps<typeof PageShell>) {
  return <main className="ui-page-shell recruitment-shell recruitment-shell--review">{children}</main>;
}

function restoreRecruitmentQueuePosition(){
  const state=window.history.state;
  if(!state?.recruitmentQueueFocus)return;
  const rows=[...document.querySelectorAll<HTMLElement>("[data-queue-row]")].filter(row=>!row.closest("[hidden]"));
  const target=rows.find(row=>row.dataset.queueRow==="document-"+state.recruitmentQueueFocus) || rows[0] || document.querySelector<HTMLElement>(".ros-today-heading h2");
  target?.focus({preventScroll:true});
  if(state.recruitmentQueueScroll>0)window.scrollTo(0,state.recruitmentQueueScroll);
}

function LoadingState() {
  return <section className="rw-loading" aria-busy="true">
    <CeramicListSkeleton rows={4} label="正在加载招聘工作台" />
  </section>;
}

const analysisPhases = new Map([
  ["queued", "等待执行"], ["preparing", "整理材料"], ["reasoning", "分析证据"],
  ["validating", "校验结果"], ["saving", "保存报告"],
]);

function analysisPhaseLabel(phase = "", retry = false) {
  const provider = providerPhaseLabel(phase);
  if (provider) return provider;
  const label = analysisPhases.get(phase);
  if (retry) return label ? `正在重新分析 · ${label}` : "正在重新分析";
  return label || "正在分析";
}

function analysisRecordedElapsed(item: RecruitmentAIAnalysis) {
  const started = timestampMs(item.queuedAt || item.startedAt || item.createdAt);
  const active = item.status === "queued" || item.status === "running" || item.status === "canceling";
  const recordedThrough = active ? Date.now() : timestampMs(item.completedAt || item.heartbeatAt || item.startedAt || item.queuedAt || item.createdAt);
  return Number.isFinite(started) && Number.isFinite(recordedThrough) ? Math.max(0, recordedThrough - started) : null;
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: React.ReactNode }) {
  return <div className="ros-empty"><h3>{title}</h3><p>{detail}</p>{action}</div>;
}

type DocumentTextDraft={text:string;base:string};
type DocumentDrawerState={expanded:boolean;setExpanded:(value:boolean)=>void};
function DocumentReview({ workspace, documentId, navigate, act, busy,drafts,drawer }: { workspace: RecruitmentWorkspace; documentId: string; navigate: (view: RecruitmentView, params?: Record<string, string>) => void; act: ActionFn; busy: string;drafts:Map<string,DocumentTextDraft>;drawer?:DocumentDrawerState }) {
  const item = workspace.documents.find(document => document.id === documentId);
  const next = workspace.documents.find(document => document.status === "needs_review" && document.id !== documentId);
  const interview = item?.ownerType === "interview" ? workspace.interviews.find(round => round.id === item.ownerId) : undefined;
  const application = item?.ownerType === "application" ? workspace.applications.find(entry => entry.id === item.ownerId) : interview ? workspace.applications.find(entry => entry.id === interview.applicationId) : undefined;
  const candidate = item?.ownerType === "candidate" ? workspace.candidates.find(entry => entry.id === item.ownerId) : application ? workspace.candidates.find(entry => entry.id === application.candidateId) : undefined;
  const positionId = item?.ownerType === "job" ? item.ownerId : item?.ownerType === "requisition" ? workspace.requisitions.find(entry => entry.id === item.ownerId)?.positionId : undefined;
  const position = workspace.positions.find(entry => entry.id === positionId);
  const ownerLabel = interview ? `${candidate?.name || "候选人"} · ${interview.roundName}` : application ? `${candidate?.name || "候选人"} · ${applicationPositionName(workspace, application)}` : candidate ? candidate.name : position ? position.title : "所属记录不可用";
  const target: { view: RecruitmentView; params: Record<string, string> } | null = interview && application ? { view: "interviews", params: { applicationId: application.id, interviewId: interview.id } } : application ? { view: "applications", params: { applicationId: application.id } } : candidate ? { view: "talents", params: { candidateId: candidate.id } } : position ? { view: "jobs", params: { jobId: position.id } } : null;
  const heading=useRef<HTMLHeadingElement>(null), previousDocument=useRef(documentId);
  useEffect(()=>{
    if(previousDocument.current!==documentId){heading.current?.focus();previousDocument.current=documentId;}
  },[documentId]);
  const relatedApplications=candidate && !application ? workspace.applications.filter(a=>a.candidateId===candidate.id && (applicationPosition(workspace,a) || workspace.requisitions.some(r=>r.id===a.requisitionId))) : [];
  const documentKey=[typeof document==="undefined"?"":document.documentElement.dataset.forgeAccountGroup,workspace.username,workspace.accountRole,documentId].join("|");
  const backToQueue=()=>{
    const depth=window.history.state?.recruitmentQueueDepth;
    if(Number.isSafeInteger(depth) && depth>0 && depth<window.history.length) window.history.go(-depth); else navigate("dashboard");
  };
  return <section className={"ros-page ros-review"+(drawer?.expanded?" ros-review--enlarged":"")}>
    {!drawer && <nav className="ros-review-breadcrumb" aria-label="附件导航"><Button variant="quiet" size="small" aria-label="返回今日工作" icon={<ArrowLeft size={15}/>} onClick={backToQueue}>招聘工作台 · 今日工作</Button><ChevronRight size={13} aria-hidden="true"/><h2>附件核对</h2></nav>}
    {item ? <>
      <header className="ros-review-heading"><div className="ros-file-mark" aria-hidden="true"><FileText size={26}/></div><div>
        <h1 ref={heading} tabIndex={-1}>{item.fileName}</h1>
        <div className="ros-review-meta"><StatusTag status={recruitmentStatusTone(item.status)}>{documentStatusLabel(item.status)}</StatusTag><span>{item.fileName.split(".").length>1 ? item.fileName.split(".").pop()?.toUpperCase() : "附件"}</span><span>{fileSize(item.size)}</span>{item.updatedAt && <time dateTime={item.updatedAt}>更新于 {dateLabel(item.updatedAt)}</time>}</div>
      </div></header>
      <div className="ros-review-records">{target ? <Button variant="quiet" size="small" icon={candidate?<UserRound size={15}/>:<BriefcaseBusiness size={15}/>} aria-label="查看所属记录" title={ownerLabel} onClick={()=>navigate(target.view,target.params)}><span>所属记录：{ownerLabel}</span><ArrowUpRight aria-hidden="true" size={13}/></Button> : <span>所属记录：{ownerLabel}</span>}
        {application && candidate && <Button variant="quiet" size="small" icon={<UserRound size={15}/>} onClick={()=>navigate("talents",{candidateId:candidate.id})}>{candidate.name}</Button>}
        {application && interview && <Button variant="quiet" size="small" icon={<BriefcaseBusiness size={15}/>} onClick={()=>navigate("applications",{applicationId:application.id})}>{applicationPositionName(workspace,application)}</Button>}
        {relatedApplications.map(a=><Button key={a.id} variant="quiet" size="small" icon={<BriefcaseBusiness size={15}/>} onClick={()=>navigate("applications",{applicationId:a.id})}>{applicationPositionName(workspace,a)}</Button>)}
      </div>
      <div key={documentKey} className="ros-review-work"><DocumentCard review workspace={workspace} item={item} act={act} busy={busy} drafts={drafts} onNext={next ? ()=>navigate("dashboard",{documentId:next.id}) : undefined}/><RecruitmentDocumentPreview item={item} sameLayer={drawer}/></div>
    </> : <EmptyState title="附件不可用" detail="该附件不存在或当前账号无法查看。" />}
  </section>;
}

function subscribeQueueSize(notify: () => void) {
  window.addEventListener("resize",notify);
  return () => window.removeEventListener("resize",notify);
}

type QueueRow = {id: string; title: string; owner?: string; fact: string; at: string; label: string; category: ApplicationNextAction["kind"] | "document" | "resume" | "analysis" | "aging"; age: number; priority: number; open: () => void};

const queueFilters = [
  ["interview","面试"], ["document","材料"], ["decision","待决策"],
  ["feedback","待反馈"], ["offer","录用"], ["aging","超期"],
] as const;
type QueueFilter = typeof queueFilters[number][0];

function queueCategory(kind: QueueRow["category"]): QueueFilter {
  switch (kind) {
    case "schedule": case "schedule_next": case "round": case "transcript": return "interview";
    case "feedback": return "feedback";
    case "document": case "resume": case "analysis": return "document";
    case "application": case "tracking": case "decision": return "decision";
    case "offer": case "arrival": case "offline_accept": case "offline_arrival": return "offer";
    case "aging": return "aging";
  }
}


function QueueEntry({row, now, busy, grouped=false}: {row: QueueRow; now: number; busy: boolean; grouped?: boolean}) {
  const time = queueTimeLabel(row.at, now, row.category);
  const details = [row.owner && "经办人 " + row.owner, row.age >= 7 && "阶段停留 " + row.age + " 天"].filter(Boolean).join(" · ");
  return <Button data-queue-row={row.id} variant="quiet" disabled={busy} onClick={row.open}>
    <span className="ros-queue-copy" data-queue-kind={row.category}>
      <span className="rw-queue-main">
        <b title={row.title}>{grouped && row.category === "document" ? row.title.replace(/待人工确认$/, "") : row.title}</b>
        {!grouped && row.category !== "resume" && <small title={row.fact}>{row.fact}</small>}
      </span>
      <span className="rw-queue-meta">
        {time && <span>{time}</span>}
        {details && <small>{details}</small>}
      </span>
      <strong>{grouped ? <span className="sr-only">{row.label}</span> : row.label}<ChevronRight aria-hidden="true" size={16}/></strong>
    </span>
  </Button>;
}

function QueueGroup({rows, now, busy, size}: {rows: QueueRow[]; now: number; busy: boolean; size:number}) {
  const [start,setStart] = useState(0);
  const first = rows[0];
  const total = rows.length;
  const count = Math.ceil(total / size);
  const page = Math.min(Math.floor(start / size) + 1, count);
  const offset = (page - 1) * size;
  const wait = queueTimeLabel(first.at, now, first.category).replace(/^已等待 /, "最长等待 ");
  return <Disclosure className="rw-queue-group" label={<>
    <span className="rw-queue-caption"><b>{first.label}</b><StatusTag>{total} {first.category === "document" ? "份" : "项"}</StatusTag></span>
    <span className="rw-queue-meta">{wait}</span>
  </>}>
    {rows.slice(offset, offset + size).map(row => <QueueEntry key={row.id} row={row} now={now} busy={busy} grouped />)}
    {count > 1 && <Pagination label={first.label + "分页"} page={page} pageCount={count} disabled={busy}
      summary={`第 ${offset + 1}–${Math.min(offset + size,total)} 项，共 ${total} 项`} onPageChange={n => setStart((n-1)*size)}/>}
  </Disclosure>;
}

const queueCapacity = () => window.innerWidth < 768 ? 3 : window.innerHeight < 800 ? 8 : 10;

function Dashboard({ workspace, navigate, nextActions, onOpenAction, busy, receivedAt }: {
  receivedAt: number;
  workspace: RecruitmentWorkspace; navigate: (view: RecruitmentView, params?: Record<string, string>) => void;
  nextActions: Map<string, ApplicationNextAction>; onOpenAction: OpenApplicationAction; busy: string;
}) {
  const [requestedFilter, setQueueFilter] = useState<QueueFilter | undefined>(() => {
    if (typeof window === "undefined") return;
    const saved = window.history.state?.recruitmentQueueFilter;
    return queueFilters.find(([id]) => id === saved)?.[0];
  });
  useEffect(()=>{
    const state=window.history.state;
    if(!state?.recruitmentQueueFocus)return;
    const frame=window.requestAnimationFrame(restoreRecruitmentQueuePosition);
    return ()=>window.cancelAnimationFrame(frame);
  },[]);
  const filterQueue=(value:QueueFilter)=>{setQueueFilter(value);window.history.replaceState({...window.history.state,recruitmentQueueFilter:value},"");};
  const activeApps = useMemo(() => activeRecruitmentApplications(workspace), [workspace]);
  const positions = useMemo(() => positionActivity(workspace, activeApps), [workspace, activeApps]);
  const activePositions = workspace.positions.filter(item => item.status === "active");
  const [referenceTime, setReferenceTime] = useState(() => (snapshotTime(workspace.generatedAt) || receivedAt) + Date.now() - receivedAt);
  useEffect(() => {
    const snapshot = snapshotTime(workspace.generatedAt) || receivedAt;
    let timer = 0;
    const tick = () => {
      const now = snapshot + Date.now() - receivedAt;
      setReferenceTime(now);
      timer = window.setTimeout(tick, 60_000 - (now % 60_000));
    };
    const syncVisibleTime = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "hidden") timer = window.setTimeout(tick, 0);
    };
    syncVisibleTime();
    document.addEventListener("visibilitychange", syncVisibleTime);
    return () => {window.clearTimeout(timer);document.removeEventListener("visibilitychange",syncVisibleTime);};
  }, [workspace.generatedAt, receivedAt]);
  const agingApps = activeApps.filter((item) => daysSince(item.stageEnteredAt, referenceTime) >= 7);
  const professional = professionalRecruitmentAccess(workspace);
  const mailScope = tenantStorageKey("recruitment-mail") + ":" + workspace.username;
  const [mailQueue, setMailQueue] = useState<{scope:string; total:number | null; oldest:string} | null>(null);
  const [mailRevision, setMailRevision] = useState(0);
  const personalMail = mailQueue?.scope === mailScope ? mailQueue : null;
  useEffect(() => {
    if (!professional) return;
    const controller = new AbortController();
    fetch("/api/recruitment-mail?view=personal-queue", {signal: controller.signal, cache:"no-store"})
      .then(response => response.ok ? response.json() as Promise<{queue?: {total:number; oldest:string} | null}> : null)
      .then(data => {
        if (!controller.signal.aborted) setMailQueue(data?.queue && Number.isInteger(data.queue.total)
          ? {scope:mailScope,total:data.queue.total,oldest:data.queue.oldest} : {scope:mailScope,total:null,oldest:""});
      }).catch(() => { if (!controller.signal.aborted) setMailQueue({scope:mailScope,total:null,oldest:""}); });
    return () => controller.abort();
  }, [professional, mailScope, workspace.generatedAt, mailRevision]);
  const collaborator = workspace.interviews.some(i => i.interviewers.some(name => isMyInterviewerRef(workspace,name)));
  const persona = professional ? '招聘协作' : collaborator ? '面试协作者' : '只读查看';
  const pendingDocuments = workspace.documents.filter(item => item.status === 'needs_review');
  const failedAnalyses = workspace.analyses.filter(item => item.status === 'failed');
  const queue: QueueRow[] = [];
  for (const app of activeApps) {
    const action = nextActions.get(app.id);
    const age = daysSince(app.stageEnteredAt, referenceTime);
    const title = `${candidateName(workspace, app.candidateId)} · ${applicationPositionName(workspace, app)}`;
    const owner = ownerDisplayName(workspace, app.ownerUsername);
    if (action?.mine) {
      const appointmentSoon = action.kind === 'round' && timestampMs(action.at) <= referenceTime + 86_400_000;
      queue.push({id:app.id, title, owner, fact:action.fact, at:action.at, label:action.label, category:action.kind, age,
        priority:appointmentSoon ? 0 : action.kind === 'feedback' ? 1 : action.kind === 'round' ? 3 : 2, open:() => onOpenAction(action)});
    } else if (age >= 7 && professional && !action && app.stage === 'new') {
      queue.push({id:app.id, title, owner, fact:stageLabel(app.stage), at:app.stageEnteredAt, label:'查看候选人流程', category:'aging', age, priority:3,
        open:() => navigate('applications', {applicationId:app.id})});
    }
  }
  const latestFailedAnalysis = [...failedAnalyses].sort((a,b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))[0];
  if (professional && latestFailedAnalysis) {
    const target = analysisFailureTarget(workspace, latestFailedAnalysis);
    queue.push({id:'failed-ai', title:`${failedAnalyses.length} 个 AI 任务失败`, fact:'查看错误原因和原记录', at:latestFailedAnalysis.updatedAt, label:'查看失败任务', category:'analysis', age:0, priority:3, open:() => navigate(target.view,target.params)});
  }
  if (professional) for (const doc of pendingDocuments) {
    queue.push({id:'document-' + doc.id, title:`${doc.fileName}待人工确认`, fact:'待核对提取字段', at:doc.updatedAt, label:'核对附件', category:'document', age:0, priority:3,
      open:() => navigate('dashboard',{documentId:doc.id})});
  }
  if (professional && personalMail && personalMail.total !== null && personalMail.total > 0) {
    queue.push({id:"personal-inbox", title:personalMail.total + " 份简历待处理", fact:"当前账号可办理的简历", at:personalMail.oldest, label:"核对简历", category:"resume", age:daysSince(personalMail.oldest,referenceTime), priority:2,
      open:() => navigate("inbox", {queue:"mine"})});
  }
  queue.sort((a,b) => a.priority - b.priority || snapshotTime(a.at) - snapshotTime(b.at) || a.id.localeCompare(b.id));
  const interviewQueue = queue.filter(row => queueCategory(row.category) === "interview" || row.category === "feedback");
  const feedbackCount = queue.filter(row => row.category === 'feedback').length;
  const arrivals = activeApps.filter(app => app.stage === "accepted").length;
  const queueFilter = requestedFilter ?? (queue.length ? queueCategory(queue[0].category) : "interview");
  const visibleRows = queueFilter === "interview" ? interviewQueue : queue.filter(row =>
    queueFilter === "aging" ? row.age >= 7 : queueCategory(row.category) === queueFilter);

  const groups = new Map<string, QueueRow[]>();
  for (const row of visibleRows) {
    const key = row.category === "round" ? `round:${row.id}` : `${row.category}:${row.label}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key,[row]);
  }
  const pageSize = useSyncExternalStore(subscribeQueueSize,queueCapacity,()=>10);
  const [queueStart, setQueueStart] = useState(() => typeof window === "undefined" ? 0 : Number(window.history.state?.recruitmentQueueStart) || 0);
  const pageCount = Math.max(1, Math.ceil(groups.size / pageSize));
  const page = Math.min(pageCount, Math.floor(queueStart / pageSize) + 1);
  const first = (page-1)*pageSize;
  if (first !== queueStart) setQueueStart(first);
  useEffect(() => {
    window.history.replaceState({...window.history.state, recruitmentQueueStart:first}, "");
  }, [first]);
  const selectPage = (value: number) => {
    setQueueStart((value-1)*pageSize);
  };
  const filterTasks = (value: QueueFilter) => { selectPage(1); filterQueue(value); };
  return <section className="ros-dashboard ros-page rw-dashboard">
    <header className="ros-today-heading sr-only"><h2 tabIndex={-1}>今日工作</h2><p>{workspace.currentUser?.displayName || workspace.username} · {persona}</p></header>
    <div className="rw-priority-grid">
      <section className="ros-my-queue rw-panel" aria-label="需要我推进" data-motion-scope="recruitment-queue">
        <header className="rw-queue-heading">
          <div className="rw-queue-title"><h3>需要我推进</h3>
            <StatusTag status={visibleRows.length ? "warning" : "neutral"}>
              {visibleRows.length} 项
            </StatusTag>
            {queueFilter === "aging" && <small>阶段停留满 7 天</small>}
          </div>
          <div className="ros-queue-filters" role="group" aria-label="待办筛选">
            {queueFilters.map(([id,label]) =>
              <Button key={id} variant="quiet" size="small" aria-label={id === "interview" ? "筛选面试" : label} aria-pressed={queueFilter === id} onClick={() => filterTasks(id)}>{label}</Button>)}
          </div>
        </header>
        {visibleRows.length ? <ul className="rw-queue-list" data-motion-region="page">{[...groups].slice(first,first+pageSize).map(([key,rows]) =>
          <li key={rows.length === 1 ? rows[0].id : queueFilter + ":" + key}>
            {rows.length === 1 ? <QueueEntry row={rows[0]} now={referenceTime} busy={Boolean(busy)} />
              : <QueueGroup rows={rows} now={referenceTime} busy={Boolean(busy)} size={pageSize} />}
          </li>
        )}</ul> : <p className="rw-empty-copy">{queue.length ? "当前筛选下没有待办。" : professional && personalMail?.total == null ? "当前没有其他流程待办。" : "当前没有需要你推进的事项。"}</p>}
        {((queueFilter === "document" && professional) || pageCount > 1) && <footer className="rw-queue-footer">
          {queueFilter === "document" && professional && <div className="rw-queue-mail">
            {!personalMail && <small role="status">正在读取个人邮箱待办…</small>}
            {personalMail?.total === null && <span>个人邮箱待办未能读取。<Button variant="quiet" size="small" onClick={() => setMailRevision(value => value + 1)}>重读待办</Button></span>}
            <Button size="small" variant="quiet" icon={<Mail size={16}/>} onClick={() => navigate("inbox", {queue:"open"})}>处理待办简历</Button>
          </div>}
          {pageCount > 1 && <Pagination label="待办分页" summary={`第 ${first+1}–${Math.min(first+pageSize,groups.size)} 组，共 ${groups.size} 组`} page={page} pageCount={pageCount} onPageChange={selectPage}/>}
        </footer>}
      </section>
      <aside className="rw-today-aside" aria-label="今日安排与招聘进展">
      <DailyInterviews positionFor={application => applicationPositionName(workspace, application)} workspace={workspace} at={referenceTime} timestamp={timestampMs} onAll={() => navigate("interviews")} onRound={round => navigate("interviews", {applicationId:round.applicationId,interviewId:round.id})}/>
      <div role="group" aria-label="招聘进展概览" className="ros-kpis ui-kpi-strip">
      <Button onClick={() => navigate("jobs")} type="button"><span className="ros-kpi-copy"><span>已启用岗位</span><b>{activePositions.length}</b><small>可招聘空缺 {activePositions.reduce((count,p) => count + p.availableHeadcount, 0)} 人</small></span></Button>
      <Button onClick={() => navigate("applications")} type="button"><span className="ros-kpi-copy"><span>活跃申请</span><b>{activeApps.length}</b><small>{agingApps.length} 项阶段停留 ≥ 7 天</small></span></Button>
      <Button onClick={() => filterTasks('interview')}><span className="ros-kpi-copy"><span>面试待办</span><b>{interviewQueue.length}</b><small>{interviewQueue.filter(row => ['schedule','schedule_next'].includes(row.category)).length} 项待排期 · {feedbackCount} 项我的待反馈</small></span></Button>
      <Button onClick={() => navigate("applications", {stage:"accepted"})}><span className="ros-kpi-copy"><span>待入职</span><b>{arrivals}</b><small>已录用，待确认实际到岗</small></span></Button>
      </div>
      </aside>
    </div>
    <div className="rw-secondary-grid">
      <PositionActivitySummary rows={positions} onAll={() => navigate("jobs")} onOpen={id => navigate("jobs", {jobId:id})}/>
      <RecruitmentFunnelSummary workspace={workspace} onOpen={() => navigate("analytics")}/>
    </div>
  </section>;
}

function PageTitle({ title, action }: { code: string; title: string; detail?: string; action?: React.ReactNode }) {
  return <SectionHeader actions={action} className="ros-page-title" title={title} />;
}

type ActionFn = (action: string, payload?: Record<string, unknown>, success?: string) => Promise<unknown>;
type UploadFn = (ownerType: RecruitmentDocument["ownerType"], ownerId: string, file: File, preparedMaterial?: Awaited<ReturnType<typeof extractProjectMaterial>>) => Promise<RecruitmentDocument | null>;

function ApplicationWorkspace({ workspace, selectedId, onSelect, act, busy, error, receiptQuery, nextActions, onOpenAction, createRequested, onRequestCreate, onFinishCreate }: {
  workspace: RecruitmentWorkspace; selectedId: string; onSelect: (id: string, source?: HTMLElement) => void;
  act: ActionFn; busy: string; error: string; receiptQuery: string; nextActions: Map<string, ApplicationNextAction>;
  onOpenAction: OpenApplicationAction; createRequested: boolean; onRequestCreate: () => void; onFinishCreate: (id?: string) => void;
}) {
  const dialogs = useDialogs();
  const draftChanged = useRef(false);
  const [draftSession, setDraftSession] = useState(0);
  const scope = tenantStorageKey(workspace.username + ":" + workspace.accountRole);
  useEffect(() => { draftChanged.current = false; }, [selectedId, createRequested, scope]);
  function leaveTask(id = "") {
    draftChanged.current = false;
    setDraftSession(session => session + 1);
    if (createRequested) onFinishCreate(id || undefined);
    else onSelect(id);
  }
  async function closeTask() {
    if (busy) return;
    if (draftChanged.current && !(await dialogs.confirm({
      title: "放弃未保存的修改？", description: "关闭后将清除本次填写的内容。", confirmLabel: "放弃修改", tone: "danger",
    }))) return;
    leaveTask();
  }
  const selected = workspace.applications.find(item => item.id === selectedId && item.stage !== "hired");
  return <section className="ros-page ros-candidate-page">
    {selectedId && !workspace.applications.some(item => item.id === selectedId) && <EmptyState title="申请不可用" detail="该申请不存在或当前账号无法查看。" />}
    <CandidateWorkflow workspace={workspace} stages={stages} selectedId={selectedId} busy={Boolean(busy)}
      onSelect={onSelect} nextActions={nextActions} onOpenAction={onOpenAction} onCreate={onRequestCreate} />
    <DialogPresence>{createRequested && !workspace.readOnly && <CreateApplication open key={scope + ":" + draftSession} title="新建应聘申请" error={error} closeOnBackdrop={false} workspace={workspace} busy={busy} onCancel={() => void closeTask()} onDirty={() => { draftChanged.current = true; }}
        onOpenExisting={leaveTask} act={async (action, payload, success) => {
          const value = await act(action, payload, success);
          if (value) {
            const result = value as {id?: string; item?: {id?: string}};
            leaveTask(result.id || result.item?.id);
          }
          return value;
        }} />}</DialogPresence>
    <DialogPresence>{selected && <Drawer key={`${scope}:${selected.id}:${draftSession}`} motion="smooth" open ariaLabel="候选人流程" className="ros-application-drawer" closeOnBackdrop={false} closeOnEscape={!busy} onClose={() => void closeTask()}>
      <OverlayHeader title="候选人流程" onClose={() => void closeTask()} closeDisabled={Boolean(busy)}/>
      <OverlayBody>
      {error && <p role="alert" className="ros-error">{error}</p>}
      <div onChangeCapture={event => {
        const target = event.target as HTMLElement;
        if (!target.closest(".ros-recommendation-dialog") && !(target instanceof HTMLSelectElement && target.value === "recommend_resume")) draftChanged.current = true;
      }}>
        <ApplicationDetail key={selected.id} next={nextActions.get(selected.id)} onOpenAction={onOpenAction} receiptQuery={receiptQuery}
          onDirty={() => { draftChanged.current = true; }}
          workspace={workspace} item={selected} busy={busy} act={async (...args) => {
            const result = await act(...args);
            if (result && args[0] === "transition_application") draftChanged.current = false;
            return result;
          }} />
      </div>
      </OverlayBody>
    </Drawer>}</DialogPresence>
  </section>;
}

function CreateApplication(props: { workspace: RecruitmentWorkspace; act: ActionFn; busy: string; positionId?: string; candidateId?: string;
  open?: boolean; onExitComplete?: () => void; title: string; error?: string; closeOnBackdrop?: boolean;
  onCancel: () => void; onOpenExisting?: (id: string) => void; onDirty?: () => void;
}) {
  const scope = tenantStorageKey([props.workspace.username, props.workspace.accountRole, props.candidateId, props.positionId].join(":"));
  return <CandidateApplicationForm key={scope} {...props} stageLabel={stageLabel} positionName={applicationPositionName}
    positions={props.workspace.positions.filter(position => canExecutePosition(props.workspace, position))} />;
}

function ApplicationDetail({ workspace, item, act, busy, receiptQuery, next, onOpenAction, onDirty }: {
  next?: ApplicationNextAction; onOpenAction: OpenApplicationAction; onDirty?: () => void; receiptQuery: string; workspace: RecruitmentWorkspace; item: RecruitmentApplication; act: ActionFn; busy: string }) {
  const dialogs = useDialogs();
  const openReceipt = useRef<(draft: SuggestedInterviewDraft) => void>(() => {});
  const receiptAction = next && (next.kind === 'schedule' || next.kind === 'schedule_next') && canScheduleApplication(workspace, item) ? next : undefined;
  useEffect(() => {
    openReceipt.current = time => { if (receiptAction) onOpenAction(receiptAction,time); };
  }, [receiptAction, onOpenAction]);
  const [panel, setPanel] = useState("next");
  const [nextStage, setNextStage] = useState<ApplicationStage | "screening_rejected" | "">("");
  const [receiptError, setReceiptError] = useState("");
  const canSchedule = Boolean(receiptAction);
  useEffect(() => {
    if (!receiptQuery || !canSchedule) return;
    const params = new URLSearchParams(receiptQuery);
    const recommendationId = params.get("recommendationId"), recipientId = params.get("recipientId");
    if (!recommendationId || !recipientId || params.get("applicationId") !== item.id) return;
    const controller = new AbortController();
    loadScheduleReceipt(item.id, recommendationId, recipientId, controller.signal)
      .then(time => { if (!controller.signal.aborted) { setReceiptError(""); openReceipt.current(time); } })
      .catch(error => { if (!controller.signal.aborted) setReceiptError(error instanceof Error ? error.message : "回执读取失败。"); });
    return () => controller.abort();
  }, [item.id, receiptQuery, canSchedule]);
  const [offlineResult,setOfflineResult] = useState<Exclude<OfflineResult,"hired"> | "">("");
  const canRecordResult = (result: OfflineResult) => {
    const nativeOffer = item.offer && !["revoked", "rejected"].includes(item.offer.status);
    return !workspace.readOnly && (item.canDecide ?? professionalRecruitmentAccess(workspace))
      && canRecordOfflineResult(item.stage, result) && (!nativeOffer || result === "hired" && item.offer?.status === "accepted");
  };
  const canRejectScreening = (item.stage === "new" || item.stage === "screening") && professionalRecruitmentAccess(workspace);
  async function submitStage() {
    if (!nextStage) return;
    const immediateRecycle = nextStage === "screening_rejected";
    const toStage = immediateRecycle ? "rejected" : nextStage;
    const note = await dialogs.prompt(immediateRecycle ? {
      title: "推进到“简历筛选不通过”",
      description: "确认后将标记为已淘汰并进入淘汰库。",
      inputLabel: "不通过依据（必填）",
      confirmLabel: "确认简历筛选不通过",
      placeholder: "例如：核心岗位经历或必备技能与岗位要求不匹配",
      required: true,
    } : {
      title: `推进到“${stageLabel(toStage)}”`,
      description: "",
      inputLabel: "阶段变化依据（必填）",
      confirmLabel: `确认进入${stageLabel(toStage)}`,
      placeholder: "例如：业务面证据已齐，下一步安排终面",
      required: true,
    });
    if (!note) return;
    const result = await act("transition_application", {
      id: item.id, toStage, reason: immediateRecycle ? "简历筛选不通过：" + note : note,
      evidence: note, ...(immediateRecycle ? { immediateRecycle } : {}),
      idempotencyKey: crypto.randomUUID(), version: item.version, recruiterUsername: workspace.username,
    }, immediateRecycle ? "候选人已标记为简历筛选不通过，并进入淘汰库。" : `候选人已进入“${stageLabel(toStage)}”。`);
    if (result) setNextStage("");
  }
  const candidate = workspace.candidates.find((entry) => entry.id === item.candidateId);
  return <section className="ros-application-detail" data-motion-scope="application-detail"><header><div><h3>{candidate?.name || "候选人待确认"} × {applicationPositionName(workspace, item)}</h3><p>{stageLabel(item.stage)} · 经办人 {ownerDisplayName(workspace, item.ownerUsername)}</p></div><div className="ros-editor-actions"><RecordMoreActions disabled={workspace.readOnly || Boolean(busy)} name="申请" deleteLabel="删除申请" onDelete={() => void (async () => { if (await dialogs.confirm({ title: "删除这条应聘申请？", description: "删除后暂不支持自助恢复；人才档案和其他岗位申请保留。", confirmLabel: "删除申请", tone: "danger" })) await act("delete_application", { id: item.id }, "应聘申请已删除。"); })()}/></div></header>
    {candidate?.status === "pending_review" && <section className="ros-talent-review ros-talent-review--decision"><div><h4>确认候选人是否入库</h4></div><div><Button icon={<Check size={16} strokeWidth={1.8}/>}  className="approve" variant="secondary" disabled={workspace.readOnly || Boolean(busy)} onClick={() => void act("promote_candidate", { id: candidate.id }, "候选人已确认进入人才库。")}>确认加入人才库</Button><Button className="danger" variant="danger" disabled={workspace.readOnly || Boolean(busy)} onClick={() => void (async () => { if (!(await dialogs.confirm({ title: "不加入人才库并淘汰？", description: "本岗位申请将结束，候选人不会进入正式人才库。", confirmLabel: "不入库并淘汰", tone: "danger" }))) return; await act("transition_application", { id: item.id, toStage: "rejected", reason: "人工复核后不进入人才库", evidence: "人工复核后不进入人才库", idempotencyKey: crypto.randomUUID(), version: item.version }, "申请已淘汰。"); await act("archive_candidate", { id: candidate.id }, "候选人记录已归档。"); })()}>不入库并淘汰</Button></div></section>}
    <Tabs label="候选人详情分区" value={panel} onValueChange={setPanel}><Tab value="evidence">分析与证据</Tab><Tab value="next">下一步</Tab><Tab value="history">阶段历史</Tab></Tabs>
    <div data-motion-region="tab"><div className="ros-application-grid ros-application-grid--focused" hidden={panel === "evidence"}>
      <section className="ros-stage-panel" hidden={panel !== "next"}>
        <SectionHeader title="阶段与下一步" />
        {next && <div className="ros-detail-next"><p>{next.fact}</p><div className="ros-title-actions">{(item.stage === "accepted" || item.stage === "hired" || item.offer?.status === "accepted") && <OnboardingHandoverTrigger applicationId={item.id} disabled={workspace.readOnly || Boolean(busy)} />}{next.label && next.kind!=='application' && <Button variant="primary" disabled={Boolean(busy)} onClick={() => onOpenAction(next)}>{next.label}</Button>}</div></div>}
        {!next && (item.stage === "accepted" || item.stage === "hired" || item.offer?.status === "accepted") && <div className="ros-detail-next"><p>已接受录用，可发送入职交接知会。</p><OnboardingHandoverTrigger applicationId={item.id} disabled={workspace.readOnly || Boolean(busy)} /></div>}
        <div className="ros-stage-actions">
          <RecruitmentRecommendation applicationId={item.id} candidateName={candidate?.name || '候选人'} positionTitle={applicationPositionName(workspace, item)} disabled={workspace.readOnly || Boolean(busy)} onSchedule={canSchedule ? time => openReceipt.current(time) : undefined} renderTrigger={openRecommendation => <Field label="下一阶段"><ChoiceSelect aria-label="选择应聘申请下一步" disabled={workspace.readOnly || Boolean(busy)} placeholder="选择下一步…" value={offlineResult ? "offline_" + offlineResult : nextStage} options={[
            { value: "", label: "选择下一步…" },
            { value: "recommend_resume", label: "推荐简历" },
            ...applicationNextStages[item.stage].filter(stage => stage !== 'offer' && stage !== 'hired' && stage !== 'accepted').flatMap(stage => [
              ...(stage === "rejected" && canRejectScreening ? [{ value: "screening_rejected", label: "简历筛选不通过" }] : []),
              { value: stage, label: stageLabel(stage) },
            ]),
            ...(Object.keys(offlineResultLabels) as OfflineResult[]).map(result => ({ value: "offline_" + result, label: offlineResultLabels[result], group: "补录线下结果", disabled: !canRecordResult(result) })),
          ]} onValueChange={(value) => { if (value === 'recommend_resume') { openRecommendation(); return; }
            onDirty?.();
            if (value === "offline_hired") {
              setOfflineResult(""); setNextStage("");
              onOpenAction({kind:"offline_arrival",applicationId:item.id,label:"已入职",fact:"",at:item.stageEnteredAt,mine:true});
            } else if (value === "offline_interview_passed" || value === "offline_offer") {
              setNextStage(""); setOfflineResult(value === "offline_offer" ? "offer" : "interview_passed");
            } else {
              setOfflineResult(""); setNextStage(value as typeof nextStage);
            } }} /></Field>} />
          {receiptError && <p role="alert">{receiptError}</p>}
          {offlineResult && <OfflineResultForm key={[item.id,item.version,offlineResult].join(":")} result={offlineResult} disabled={!canRecordResult(offlineResult) || Boolean(busy)}
            onSave={async (occurredOn,evidence,idempotencyKey) => {
              const saved = await act("transition_application", {id:item.id,toStage:offlineResult,version:item.version,recordSource:"offline",occurredOn,evidence,idempotencyKey}, "已保存线下结果。");
              if (saved) setOfflineResult("");
            }}/>}
          {!offlineResult && <><ApplicationOperator workspace={workspace} />
          <ActionBar label="阶段推进操作" className="ros-stage-submit"><Button icon={<Check size={16} strokeWidth={1.8}/>} variant="primary" disabled={workspace.readOnly || Boolean(busy) || !nextStage || !workspace.username} onClick={() => void submitStage()} type="button">确认推进</Button></ActionBar></>}
        </div>
      </section>
      <section hidden={panel !== "history"}><ApplicationStageHistory workspace={workspace} applicationId={item.id} /></section>
    </div>
    {panel === "evidence" && <section className="ros-application-evidence">
      <ResumeAnalysisHistory key={item.id} title="匹配度分析" emptyText="暂无岗位分析记录。" ownerType="application" ownerId={item.id} refresh={workspace.generatedAt} latestOnly
        action={hasHistory=><Button icon={<RefreshCw size={16}/>} className="ros-ai-action" variant="secondary" disabled={workspace.readOnly || Boolean(busy)} onClick={() => void act("analyze", { analysisType: "application_match", subjectType: "application", subjectId: item.id, applicationId: item.id, requisitionId: item.requisitionId }, "岗位匹配分析已进入队列。")}>{hasHistory ? "重新分析匹配度" : "开始匹配分析"}</Button>}>
        {rows=><AnalysisHistory workspace={workspace} act={act} analyses={rows} busy={busy} readOnly={workspace.readOnly} paged latestOnly/>}
      </ResumeAnalysisHistory>
    </section>}</div>
  </section>;
}

function interviewPositionIssue(status: RecruitmentApplication["interviewPositionStatus"]) {
  if (!status || status === "active") return "";
  return "该岗位" + (status === "archived" ? "已归档" : status === "unlinked" ? "尚未关联" : "尚未启用") + "，关联已启用的岗位后可排期。";
}

function InterviewWorkspace({ workspace, selectedApplicationId, selectedInterviewRouteId, onSelectApplication, onSelectInterview, onOffer, act, upload, busy, task, onTaskClose }: {
  task:string; onTaskClose:() => void; workspace: RecruitmentWorkspace; selectedApplicationId: string; selectedInterviewRouteId: string; onSelectApplication: (id: string) => void; onSelectInterview: (applicationId: string, interviewId: string) => void; onOffer: (id: string) => void; act: ActionFn; upload: UploadFn; busy: string }) {
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [decisionSession, setDecisionSession] = useState(0);
  const application = selectedApplicationId ? workspace.applications.find((item) => item.id === selectedApplicationId) ?? null : workspace.applications.find((item) => item.stage === "interview") ?? null;
  const interviews = application ? workspace.interviews.filter((item) => item.applicationId === application.id && item.status !== "cancelled").sort((a, b) => a.roundNumber - b.roundNumber || a.scheduledAt.localeCompare(b.scheduledAt)) : [];
  const selectedInterview = selectedInterviewRouteId ? interviews.find((item) => item.id === selectedInterviewRouteId) : interviews[0];
  const applicationPositionRecord = application ? applicationPosition(workspace, application) : undefined;
  const positionIssue = interviewPositionIssue(application?.interviewPositionStatus ?? applicationPositionRecord?.status);
  const showSchedule = Boolean(application && ["screening", "interview"].includes(application.stage));
  const applicationReq = application ? workspace.requisitions.find((r) => r.id === application.requisitionId) : undefined;
  const applicationJob = application && !applicationPositionRecord && !applicationReq ? workspace.jobs.find((j) => j.requisitionId === application.requisitionId) : undefined;
  const applicationOrg = [applicationPositionRecord?.businessUnit || applicationReq?.businessUnit || applicationJob?.businessUnit, applicationPositionRecord?.department || applicationReq?.department || applicationJob?.department].filter(Boolean).join(" / ");
  return <section className="ros-page"><PageTitle code="03" title="面试管理" action={application ? <div className="ros-title-actions">
    {showSchedule && <CreateInterview applicationId={application.id} workspace={workspace} act={act} busy={busy}
      positionIssueId={positionIssue ? "interview-current-position-issue" : undefined} />}
    {!["rejected","withdrawn","talent_pool"].includes(application.stage)&&<Button variant="secondary" disabled={Boolean(busy)} onClick={() => setDecisionOpen(true)}>录用决策</Button>}
  </div> : undefined} />
    <div className="ros-interview-workspace">
      <InterviewApplicationPicker workspace={workspace} selectedId={application?.id || ""} onSelect={onSelectApplication} onHistorySelect={onSelectInterview}
        unavailableRound={Boolean(selectedInterviewRouteId && !selectedInterview)} busy={Boolean(busy)} />
      <div className="ros-interview-stage">
        {!application ? <EmptyState title={selectedApplicationId ? "申请不可用" : "暂无待面试申请"} detail={selectedApplicationId ? "该申请不存在或当前账号无法查看。" : "可从候选人卡片安排首轮面试。"} /> : <div className="ros-interview-layout" data-motion-scope="interview-rounds">
          <section className="ros-interview-stage-header">
            <header className="ros-interview-stage-summary">
              <PersonAvatar name={candidateName(workspace, application.candidateId)} size="sm" />
              <div className="ros-interview-stage-summary__copy">
                <strong>{candidateName(workspace, application.candidateId)}</strong>
                <span>{applicationPositionName(workspace, application)}{applicationOrg ? ` · ${applicationOrg}` : ""}</span>
              </div>
              <StatusTag status={application.stage === "accepted" || application.stage === "interview_passed" ? "success" : application.stage === "interview" ? "warning" : "neutral"}>{stageLabel(application.stage)}</StatusTag>
            </header>
            {showSchedule && positionIssue &&
              <p className="ros-interview-position-reason" id="interview-current-position-issue" role="status">{positionIssue}</p>}
            {interviews.length > 0 && <div className="ros-interview-switcher-shell"><Tabs className="ros-interview-switcher ui-tabs--underline" label="面试轮次" onValueChange={id => onSelectInterview(application.id, id)} value={selectedInterview?.id || ""}>{interviews.map((interview) => { const state = interviewDisplayState(workspace, interview); return <Tab controls={`interview-panel-${interview.id}`} key={interview.id} value={interview.id}><span className="ros-interview-tab-copy"><i>{interview.roundNumber}</i><b>{interview.roundName}</b><small>{state.label}</small></span></Tab>; })}</Tabs></div>}
          </section>
          <section>{selectedInterview ? <InterviewCard key={selectedInterview.id} openFeedback={task === "feedback"} onFeedbackClose={onTaskClose} workspace={workspace} item={selectedInterview} act={act} upload={upload} busy={busy} /> : <EmptyState title={selectedInterviewRouteId ? "指定面试轮次不可用" : "尚未安排面试"} detail={selectedInterviewRouteId ? "该轮次已删除、取消或当前账号无法查看。" : ""} />}</section>
        </div>}
      </div>
    </div>
    <DialogPresence>{(decisionOpen || task === "decision") && application && <DecisionDrawer open key={`${application.id}:${decisionSession}`} workspace={workspace} application={application} act={act} busy={busy} onClose={() => {setDecisionSession(value => value + 1);setDecisionOpen(false);onTaskClose();}} onOffer={() => onOffer(application.id)} />}</DialogPresence>
  </section>;
}

// Keep the original post-interview list. Backfill other earlier rounds only with
// both reviewers' scorecards. From Dec 16 (Shanghai), completion itself is enough.
const interviewHistoryStart=Date.parse('2026-12-16T00:00:00+08:00');
function scoredByBothRoles(workspace:RecruitmentWorkspace,roundId:string){
  const scored=workspace.feedback.filter(f=>f.interviewId===roundId&&f.submittedAt&&f.evaluation&&f.evaluation.mode!=='decision');
  return scored.some(hr=>['hr','combined','legacy'].includes(hr.evaluation!.mode)&&scored.some(other=>
    other.interviewerUsername.toLowerCase()!==hr.interviewerUsername.toLowerCase()&&
    ['interviewer','combined','legacy'].includes(other.evaluation!.mode)));
}

export function InterviewApplicationPicker({workspace,selectedId,onSelect,onHistorySelect,busy,unavailableRound}:{
  onHistorySelect?:(applicationId:string,roundId:string)=>void;
  workspace:RecruitmentWorkspace; selectedId:string; onSelect:(id:string)=>void; busy:boolean; unavailableRound?:boolean;
}) {
  const [query,setQuery]=useState("");
  const inputRef=useRef<HTMLInputElement>(null);
  const resultsRef=useRef<HTMLDivElement>(null);
  const normalize=(value:string)=>value.toLocaleLowerCase().replace(/\s+/gu,"");
  const term=normalize(query);
  const latestRounds=new Map<string,RecruitmentInterview>();
  const historyRounds=new Map<string,RecruitmentInterview>();
  for(const round of workspace.interviews) {
    if(round.status==="cancelled") continue;
    const previous=latestRounds.get(round.applicationId);
    if(!previous || round.roundNumber>previous.roundNumber || (round.roundNumber===previous.roundNumber && round.scheduledAt>previous.scheduledAt)) {
      latestRounds.set(round.applicationId,round);
    }
    if(round.status!=="completed")continue;
    if(!(timestampMs(round.completedAt)>=interviewHistoryStart)&&!scoredByBothRoles(workspace,round.id))continue;
    const past=historyRounds.get(round.applicationId);
    if(!past||round.roundNumber>past.roundNumber||(round.roundNumber===past.roundNumber&&round.scheduledAt>past.scheduledAt)){
      historyRounds.set(round.applicationId,round);
    }
  }
  const history = workspace.applications.filter(item =>
    historyRounds.has(item.id)||(["interview_passed", "offer", "accepted", "hired"].includes(item.stage) && latestRounds.has(item.id)));
  const selectedHistoryId = history.some(item => item.id === selectedId && item.stage!=="interview") ? selectedId : "";
  const [previousHistoryId, setPreviousHistoryId] = useState(selectedHistoryId);
  const [showHistory, setShowHistory] = useState(Boolean(selectedHistoryId));
  if (selectedHistoryId !== previousHistoryId) {
    setPreviousHistoryId(selectedHistoryId);
    if (selectedHistoryId) setShowHistory(true);
  }
  const eligible = showHistory ? history : workspace.applications.filter(item => item.stage === "interview");
  const matches=eligible.map(item=>{
    const position=applicationPosition(workspace,item);
    const req=workspace.requisitions.find(r=>r.id===item.requisitionId);
    const job=(!position && !req) ? workspace.jobs.find(j=>j.requisitionId===item.requisitionId) : undefined;
    const name=candidateName(workspace,item.candidateId), title=applicationPositionName(workspace,item);
    const organization=[position?.businessUnit || req?.businessUnit || job?.businessUnit, position?.department || req?.department || job?.department].filter(Boolean).join(" / ");
    const latest=(showHistory?historyRounds.get(item.id):undefined)??latestRounds.get(item.id), state=latest && interviewDisplayState(workspace,latest);
    const roundLabel=latest ? "第 "+latest.roundNumber+" 轮" : "";
    const roundText=latest?.roundName?.startsWith(roundLabel) ? latest.roundName : [roundLabel,latest?.roundName].filter(Boolean).join(" · ");
    const status=state?.label || (unavailableRound && item.id===selectedId ? "关联轮次不可用" : "尚未安排面试");
    const tone=state?.key==="rejected" ? "danger" : state?.key==="passed" ? "success" :
      !latest || status.includes("待") ? "waiting" : "progress";
    return {id:item.id,name,title,organization,roundText,status,tone,
      search:normalize([name,title,organization,roundText,status,stageLabel(item.stage)].filter(Boolean).join(" "))};
  }).filter(row=>row.search.includes(term));
  function focusOption(key:string) {
    const buttons=Array.from(resultsRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []);
    if(!buttons.length) return false;
    const current=buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next=key==="Home" ? 0 : key==="End" ? buttons.length-1 : key==="ArrowDown" ? Math.min(current+1,buttons.length-1) : Math.max(current-1,0);
    buttons[next].focus();
    return true;
  }
  return <section className="ros-interview-picker-panel" aria-label="面试候选人">
    <header className="ros-interview-picker-head">
      <h3>面试候选人</h3>
      <p className="ros-interview-picker-count" role="status">{matches.length ? (term ? "匹配 " : "共 ")+matches.length+" 人" : term ? "没有匹配的应聘申请" : showHistory ? "暂无历史面试记录" : "暂无待面试候选人"}</p>
    </header>
    <div className="ros-interview-picker-views" role="group" aria-label="面试范围">
      <Button variant="quiet" size="small" aria-pressed={!showHistory} disabled={busy} onClick={() => setShowHistory(false)}>面试中</Button>
      <Button variant="quiet" size="small" aria-pressed={showHistory} disabled={busy} onClick={() => setShowHistory(true)}>历史面试</Button>
    </div>
    <div className="ros-interview-picker-search">
      <Search size={16} aria-hidden="true"/>
      <input ref={inputRef} aria-label="搜索姓名或岗位" placeholder="姓名、岗位、部门或面试进度" value={query} disabled={busy}
        onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{
          if(!event.nativeEvent.isComposing && event.key==="ArrowDown" && focusOption("Home")) event.preventDefault();
        }}/>
      {query && <Button variant="quiet" className="ros-interview-picker-clear" aria-label="清空搜索" disabled={busy}
        onClick={()=>{setQuery("");inputRef.current?.focus();}}><X size={15} aria-hidden="true"/></Button>}
    </div>
    {matches.length>0 && <div ref={resultsRef} className="ros-interview-picker-results" role="group" aria-label="应聘申请结果"
      onKeyDown={event=>{if(["ArrowDown","ArrowUp","Home","End"].includes(event.key) && focusOption(event.key)) event.preventDefault();}}>
      {matches.map(row=><Button variant="quiet" className="ros-interview-picker-option" key={row.id} disabled={busy}
        aria-pressed={row.id===selectedId} onClick={()=>{
          const past=showHistory&&historyRounds.get(row.id);
          if(past&&onHistorySelect)onHistorySelect(row.id,past.id);
          else onSelect(row.id);
        }}>
        <PersonAvatar name={row.name} size="sm" />
        <span className="ros-interview-option-person">
          <span className="ros-interview-option-name"><strong>{row.name}</strong>{row.id===selectedId && <span className="ros-interview-option-selected"><Check size={13} aria-hidden="true"/>已选</span>}</span>
          <span className="ros-interview-option-job">{row.title}</span>{row.organization && <span className="ros-interview-option-org">{row.organization}</span>}
        </span>
        <span className="ros-interview-option-progress">{row.roundText && <span className="ros-interview-option-round">{row.roundText}</span>}
          <span className="ros-interview-option-state" data-tone={row.tone}>{row.status}</span>
        </span>
      </Button>)}
    </div>}
  </section>;
}

export function CreateInterview({ applicationId, workspace, act, busy, initialAvailability = "", autoOpen = false, error, firstDraft, onDismiss, onSaved, triggerLabel, previousInterviewId, positionIssueId }: {
  positionIssueId?: string;
  applicationId: string; workspace: RecruitmentWorkspace; act: ActionFn; busy: string; initialAvailability?: string; autoOpen?: boolean;
  error?: string; triggerLabel?:string; previousInterviewId?:string; firstDraft?: ScheduledRoundDraft; onDismiss?: () => void; onSaved?: (interviewId: string) => void;
}) {
  const dialogs = useDialogs();
  const formId = useId();
  const [scheduleAt, setScheduleAt] = useState("");
  const [duration, setDuration] = useState(60);
  const [meetingUrlError, setMeetingUrlError] = useState('');
  const [draftSession, setDraftSession] = useState(0);
  const draftChanged = useRef(false);
  const application = workspace.applications.find(item => item.id === applicationId);
  const stageUnavailable = Boolean(application && !["screening", "interview"].includes(application.stage));
  const existing = workspace.interviews.filter((item) => item.applicationId === applicationId && item.status !== "cancelled");
  const positionStatus = application?.interviewPositionStatus ?? applicationPosition(workspace, application)?.status;
  const positionUnavailable = Boolean(positionStatus && positionStatus !== 'active');
  const denied = workspace.readOnly || Boolean(application && !canScheduleApplication(workspace, application));
  const proposedRound = Math.max(0, ...existing.map((item) => item.roundNumber || 0)) + 1;
  const [snapshot, setSnapshot] = useState<{round:number; version?:number; afterInterviewId?:string} | null>(() => autoOpen
    ? {round:firstDraft?.roundNumber ?? (firstDraft ? 1 : proposedRound), version:firstDraft?.applicationVersion ?? application?.version,afterInterviewId:firstDraft?.afterInterviewId || previousInterviewId} : null);
  const nextRound = snapshot?.round ?? proposedRound;
  const boundDraft = Boolean(firstDraft || snapshot?.afterInterviewId);
  const savedRound = boundDraft && existing.find(i => i.roundNumber === nextRound);
  const changedVersion = Boolean(boundDraft && application?.version !== undefined && snapshot?.version !== application.version);
  const staleFollowup=Boolean(snapshot?.afterInterviewId && application?.nextInterview?.previousInterviewId!==snapshot.afterInterviewId);
  const staleDraft = Boolean(boundDraft && (!application || changedVersion || staleFollowup || stageUnavailable || savedRound));
  const [open, setOpen] = useState(autoOpen && !denied && !stageUnavailable && !positionUnavailable);
  const [availability, setAvailability] = useState<string[]>(initialAvailability ? [initialAvailability] : []);
  const [availabilityError, setAvailabilityError] = useState('');
  const needsAvailability = Boolean(firstDraft && nextRound===1 && !initialAvailability && open);
  useEffect(() => {
    if (!needsAvailability) return;
    const controller = new AbortController();
    loadApplicationAvailability(applicationId, controller.signal).then(times => {
      if (!controller.signal.aborted) setAvailability(times);
    }).catch(() => { if (!controller.signal.aborted) setAvailabilityError('暂时无法读取推荐回执，请与面试官核对时间。'); });
    return () => controller.abort();
  }, [applicationId, needsAvailability]);
  const [interviewers, setInterviewers] = useState<string[]>(firstDraft?.interviewerUsernames ?? []);
  const [directory,setDirectory]=useState<Array<{id:string;displayName:string}>>([]);
  const [directoryNotice,setDirectoryNotice]=useState('正在加载企业通讯录…');
  const [personQuery,setPersonQuery]=useState('');
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    fetch('/api/recruitment/interviewers?applicationId='+encodeURIComponent(applicationId),{signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw new Error();
        const data=await response.json() as {interviewers:Array<{id:string;displayName:string}>;directoryReady:boolean};
        if(!Array.isArray(data.interviewers))throw new Error();
        if(!controller.signal.aborted){
          setDirectory(data.interviewers);
          setDirectoryNotice(data.directoryReady?'':'企业通讯录待同步。');
        }
      }).catch(()=>{if(!controller.signal.aborted)setDirectoryNotice('暂时无法读取企业通讯录，请重新打开面试安排。');});
    return ()=>controller.abort();
  },[open,applicationId]);
  const localPeople = workspace.people.filter(selectableRecruitmentPerson);
  const directoryKeys=new Set(directory.map(person=>person.id));
  const selectablePeople=[...localPeople.filter(person=>!directoryKeys.has(person.username)),...directory.map(person=>({username:person.id,displayName:person.displayName}))]
    .sort((a,b)=>a.displayName.localeCompare(b.displayName,'zh-CN'));
  const matchingPeople=selectablePeople.filter(person=>person.displayName.toLocaleLowerCase().includes(personQuery.trim().toLocaleLowerCase()));
  const selectedPeople = selectablePeople.filter((person) => interviewers.includes(person.username));
  const interviewerSummary = selectedPeople.length
    ? selectedPeople.map((person) => person.displayName || person.username).join("、")
    : "尚未选择";
  const starts = timestampMs(scheduleAt);
  const ends = starts + duration * 60_000;
  const participants = new Set(interviewers.map(name => name.toLowerCase()));
  const candidateApplications = new Set(workspace.applications.filter(item => application && item.candidateId === application.candidateId).map(item => item.id));
  const conflicts = Number.isFinite(starts) && duration > 0 ? workspace.interviews.filter(round => {
    if (round.status !== "scheduled") return false;
    const otherStart = timestampMs(round.scheduledAt);
    return otherStart < ends && otherStart + round.durationMinutes * 60_000 > starts
      && (candidateApplications.has(round.applicationId) || round.interviewers.some(name => participants.has(name.toLowerCase())));
  }) : [];
  const finishClose = () => {
    draftChanged.current = false;
    setPersonQuery('');setDirectory([]);setDirectoryNotice('正在加载企业通讯录…');
    setDraftSession(value => value + 1); setOpen(false); setSnapshot(null); setInterviewers([]); setScheduleAt(""); setDuration(60); setMeetingUrlError(''); onDismiss?.();
  };
  const close = async () => {
    if (busy) return;
    if (draftChanged.current && !(await dialogs.confirm({title: "放弃未保存的面试安排？", description: "本次填写内容将清除。", confirmLabel: "放弃修改", tone: "danger"}))) return;
    finishClose();
  };
  return <>
    {!firstDraft && <Button className="ros-add-interview" aria-describedby={positionIssueId} icon={<Plus size={17} strokeWidth={1.8} />} disabled={denied || Boolean(busy) || stageUnavailable || positionUnavailable} onClick={() => {setSnapshot({round:proposedRound,version:application?.version,afterInterviewId:previousInterviewId});setOpen(true);}} type="button">{triggerLabel || "添加面试"}</Button>}
    {stageUnavailable && !firstDraft && <p className="ros-interview-feedback-status" role="status">当前申请已离开面试阶段。</p>}
    {positionUnavailable && !stageUnavailable && !firstDraft && !positionIssueId &&
      <p className="ros-interview-position-reason" role="status">{interviewPositionIssue(positionStatus)}</p>}
    <DialogPresence>{open && <Dialog key={`${applicationId}:${draftSession}`} size="md" motion="smooth" open ariaLabel={`安排第 ${nextRound} 轮面试`} className="ros-create-interview-dialog" closeOnBackdrop={!busy} closeOnEscape={!busy} onClose={close}>
      <OverlayHeader title={`安排第 ${nextRound} 轮面试`} description={application && candidateName(workspace, application.candidateId) + " · " + applicationPositionName(workspace, application)}
        onClose={close} closeDisabled={Boolean(busy)}/>
      <OverlayBody><section className="ros-create-interview open rw-schedule-shell"><form id={formId} onChangeCapture={() => {draftChanged.current = true;}} onSubmit={async event => {
        event.preventDefault();
        if (stageUnavailable || staleDraft || positionUnavailable || denied || busy) return;
        const form = new FormData(event.currentTarget);
        const roundName = formText(form, 'roundName');
        if (!roundName) return;
        const meetingUrl = normalizeInterviewMeetingUrl(form.get('meetingUrl'));
        if (meetingUrl === null) { setMeetingUrlError(INTERVIEW_MEETING_URL_ERROR); return; }
        setMeetingUrlError('');
        const result = await act('schedule_interview', {
          applicationId, roundNumber:nextRound, ...(snapshot?.version !== undefined && {applicationVersion:snapshot.version}),
          roundName, scheduledAt:formText(form, 'scheduledAt'), durationMinutes:Number(formText(form, 'durationMinutes')) || 60,
          interviewerUsernames:interviewers, scorecard:'', meetingUrl,
          ...(snapshot?.afterInterviewId && {afterInterviewId:snapshot.afterInterviewId}),
        }, `${roundName}已安排。`);
        if (result) {
          finishClose();
          if (typeof result === 'object' && 'id' in result && typeof result.id === 'string') onSaved?.(result.id);
        }
      }}>
      {application?.ownerUsername && <p className="ros-interview-owner">经办人：{ownerDisplayName(workspace, application.ownerUsername)}</p>}
      {availability.length > 0 && <div className="ros-schedule-availability">{availability.map(time => <p key={time}>回执中的方便时间：{time}</p>)}</div>}
      {availabilityError && <p role="status">{availabilityError}</p>}
      {staleDraft && !busy && (savedRound
        ? <div className="ros-detail-next"><p>这项申请已有第 {nextRound} 轮面试安排。</p><Button onClick={() => {finishClose();onSaved?.(savedRound.id);}}>查看已保存的面试安排</Button></div>
        : <p role="status">申请已更新，请关闭草稿后重新核对。</p>)}
      {error && <p role="alert" className="ros-error">{error}</p>}
      <div className="ros-interview-compose-grid">
        <Field className="ros-interview-name" label="面试名称" required><input disabled={denied || Boolean(busy)} name="roundName" required placeholder="初面、业务面、专业面、案例面、终面" /></Field>
        <Field label="面试时间" required><DateInput disabled={denied || Boolean(busy)} name="scheduledAt" required type="datetime-local" value={scheduleAt} onValueChange={setScheduleAt} /></Field>
        <Field label="时长（分钟）"><input disabled={denied || Boolean(busy)} defaultValue="60" min="15" name="durationMinutes" onChange={event => setDuration(Number(event.target.value) || 60)} type="number" /></Field>
        <div className="ros-interviewer-field">
          <span className="ros-interviewer-field__label">选择面试官（可多选） <b aria-hidden="true">*</b></span>
          <Popover
            actionId="select-interviewers"
            className="ros-interviewer-popover"
            surfaceClassName="ros-interviewer-popup"
            disabled={denied || Boolean(busy)}
            label="选择面试官（可多选）"
            triggerContent={<><UsersRound aria-hidden="true" size={18} strokeWidth={1.8} /><span>选择面试官</span><small>{selectedPeople.length ? `已选择 ${selectedPeople.length} 位` : "尚未选择"}</small><ChevronDown aria-hidden="true" size={17} strokeWidth={1.8} /></>}
          >
            <header className="ros-interviewer-popover__head"><span>可选面试官</span><b>已选 {selectedPeople.length} 位</b></header>
            <div className="ros-interviewer-popover__search">
              <Field label="搜索面试官"><input type="search" value={personQuery} placeholder="输入姓名" onChange={event=>setPersonQuery(event.target.value)} /></Field>
              {directoryNotice && <p className="ros-interviewer-directory-notice" role="status">{directoryNotice}</p>}
            </div>
            {matchingPeople.length ? <div className="ros-interviewer-options">{matchingPeople.map(person => {
              const name = person.displayName || '姓名待同步';
              const checked = interviewers.includes(person.username);
              return <Checkbox key={person.username} checked={checked}
                disabled={denied || Boolean(busy) || (!checked && interviewers.length >= 30)} label={<span title={name}>{name}</span>}
                onCheckedChange={checked => setInterviewers(current => checked ? [...current, person.username] : current.filter(id => id !== person.username))} />;
            })}</div> : <p className="ros-interviewer-empty">没有匹配的面试官。</p>}
          </Popover>
          {selectedPeople.length > 0 && <p className="ros-interviewer-selection">已选：{interviewerSummary}</p>}
        </div>
        <Field className="ros-interview-meeting-field" label="线上会议链接" error={meetingUrlError}><input disabled={denied || Boolean(busy)} type="url" inputMode="url" name="meetingUrl" maxLength={2048} placeholder="https://" onChange={() => setMeetingUrlError('')} /></Field>
      </div>
      {scheduleAt && conflicts.length > 0 && <p className="rw-schedule-check" role="status">候选人或所选面试官与 {conflicts.length} 场已排面试时间重叠，请核对时间。</p>}
      </form></section></OverlayBody>
      <OverlayFooter secondary={<Button disabled={Boolean(busy)} onClick={close}>取消</Button>}
        primary={<Button icon={<Save size={16}/>} type="submit" form={formId} variant="primary" loading={Boolean(busy)}
          disabled={denied || stageUnavailable || positionUnavailable || staleDraft || !interviewers.length}>{firstDraft ? "保存并安排面试" : "保存面试安排"}</Button>}/>
    </Dialog>}</DialogPresence>
  </>;
}

export function InterviewCard({ workspace, item, act, upload, busy, openFeedback, onFeedbackClose }: {
  openFeedback?:boolean; onFeedbackClose?:()=>void; workspace: RecruitmentWorkspace; item: RecruitmentInterview; act: ActionFn; upload: UploadFn; busy: string }) {
  const dialogs = useDialogs();
  const transcriptInput = useRef<HTMLInputElement>(null), uploadingRef = useRef(false);
  const [uploading,setUploading] = useState(false);
  const role = activeUserRole(workspace.accountRole);
  const canManage = item.status !== "cancelled" && !workspace.readOnly && role !== "visitor" && item.canManage !== false;
  async function uploadTranscript(file:File) {
    if(!canManage || busy || uploadingRef.current) return;
    uploadingRef.current=true;setUploading(true);
    try { await upload("interview",item.id,file); }
    finally { uploadingRef.current=false;setUploading(false); }
  }
  const analyses = workspace.analyses.filter((entry) => entry.ownerType === "interview" && entry.ownerId === item.id);
  const transcriptDocument = workspace.documents
    .filter((entry) => entry.ownerType === "interview" && entry.ownerId === item.id && entry.extractedText.trim())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const displayState = interviewDisplayState(workspace, item);
  const transcriptAnalysisSucceeded = analyses.some((entry) => entry.analysisType === "interview_transcript" && analysisHasOutput(entry));
  const transcriptAnalysisActive = analyses.some((entry) => entry.analysisType === "interview_transcript" && (entry.status === "queued" || entry.status === "running" || entry.status === "canceling"));
  const transcriptReady = item.status === "completed" && Boolean(transcriptDocument) && !transcriptAnalysisActive;
  const canEndInterview = canManage && role !== "department_manager" && item.status === "scheduled";
  const feedbackMode = outstandingFeedbackMode(item);
  const application = workspace.applications.find(a=>a.id===item.applicationId);
  const lead = application && workspace.assignments.filter(a=>a.requisitionId===application.requisitionId && a.role==='recruitment_lead').sort((a,b)=>Number(Boolean(b.isPrimary))-Number(Boolean(a.isPrimary)))[0];
  const recipient = lead?.displayName || lead?.username || '招聘负责人';
  const interviewerNames = item.interviewers.map(name => interviewerName(workspace,item,name));
  const analyze = () => void act("analyze", { analysisType: "interview_transcript", subjectType: "interview", subjectId: item.id, applicationId: item.applicationId, documentId: transcriptDocument?.id }, "逐字稿分析已进入队列。");
  const completeInterview = () => void (async () => {
    const confirmed = await dialogs.confirm({
      title: `确认“${item.roundName}”已经结束？`,
      description: `面试安排在${dateLabel(item.scheduledAt)}。确认结束后，${item.roundNumber === 1 ? "飞书评分卡片只发给本轮选中的面试官。人力资源专员评两项，其他面试官评三项。" : "飞书反馈卡片只发给本轮选中的面试官，填写结论和理由。"}`,
      confirmLabel: "确认已结束",
    });
    if (confirmed) await act("complete_interview", { id: item.id }, "本轮面试已结束。");
  })();
  const deleteInterview = () => void (async () => {
    if (await dialogs.confirm({ title: `删除“${item.roundName}”？`, description: "删除后，该面试将从当前招聘流程中移除。", confirmLabel: "删除面试", tone: "danger" })) await act("delete_interview", { id: item.id }, "面试已删除。");
  })();
  const hasTranscriptSection = Boolean(transcriptDocument) || analyses.length > 0;
  return <article className={`ros-interview-card outcome-${displayState.key}`} id={`interview-panel-${item.id}`} data-motion-region="tab" role="tabpanel">
    <header className="ros-round-heading">
      <div className="ros-round-title"><div className="ros-interview-kicker"><span>第 {item.roundNumber} 轮</span><StatusTag status={recruitmentStatusTone(displayState.key)}>{displayState.label}</StatusTag></div><h3>{item.roundName}</h3></div>
      <p className="ros-round-meta"><span><time dateTime={item.scheduledAt} title={dateLabel(item.scheduledAt)} aria-label={dateLabel(item.scheduledAt)}>{compactDateLabel(item.scheduledAt)}</time> · {item.durationMinutes} 分钟</span><span>面试官：{interviewerNames.join("、") || "待定"}</span></p>
      {(canManage || feedbackMode || transcriptAnalysisActive) && <div className="ros-interview-header-actions">
        {canEndInterview && <Button className="ros-interview-action" variant="primary" icon={<Check aria-hidden="true" size={16}/>} disabled={Boolean(busy)} onClick={completeInterview}>结束面试</Button>}
        {feedbackMode && <InterviewEvaluationDrawer key={feedbackMode} mode={feedbackMode} recipient={recipient} autoOpen={openFeedback} onActionClose={onFeedbackClose} interviewId={item.id} roundName={item.roundName || "第 " + item.roundNumber + " 轮"}
          candidateName={application ? candidateName(workspace, application.candidateId) : "候选人待确认"}
          position={application ? applicationPositionName(workspace, application) : "岗位待确认"} act={act} busy={busy} />}
        {canManage && <Button className="ros-interview-action" variant="secondary" icon={<FileUp aria-hidden="true" size={16}/>} disabled={Boolean(busy) || uploading} onClick={()=>transcriptInput.current?.click()}>上传逐字稿</Button>}
        {canManage && transcriptReady && <Button className="ros-interview-action" variant="secondary" icon={<Sparkles aria-hidden="true" size={16}/>} disabled={Boolean(busy) || uploading} onClick={analyze}>{transcriptAnalysisSucceeded ? "重新分析逐字稿" : "AI 分析逐字稿"}</Button>}
        {transcriptAnalysisActive && <span role="status" className="ros-transcript-progress">逐字稿分析中</span>}
        {canManage && <Button className="ros-interview-action" variant="danger" icon={<Trash2 aria-hidden="true" size={16}/>} disabled={Boolean(busy) || uploading} onClick={deleteInterview}>删除面试</Button>}
        {canManage && <input ref={transcriptInput} aria-label="本轮逐字稿文件" hidden type="file" accept=".pdf,.docx,.txt,.md" disabled={Boolean(busy) || uploading} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void uploadTranscript(file);}}/>}
      </div>}
    </header>
    {openFeedback && !feedbackMode && <p role="status">{feedbackLinkNotice(item)}</p>}
    <div className="ros-interview-logistics">
      <InterviewCalendarStatus calendar={item.feishuCalendar} />
      <InterviewMeetingLink key={item.id} item={item} readOnly={!canManage} busy={Boolean(busy)} save={input => act('update_interview_meeting_link', input, '会议链接已保存。')} />
    </div>
    {hasTranscriptSection && <section className="ros-interview-transcript" aria-label="本轮逐字稿与分析">
      {transcriptDocument && <div className="ros-interview-transcript-file"><FileText aria-hidden="true" size={15} /><span>已上传逐字稿：{transcriptDocument.fileName}</span></div>}
      {analyses.length > 0 && <AnalysisHistory workspace={workspace} act={act} analyses={analyses} busy={busy} readOnly={!canManage} />}
    </section>}
    <InterviewFeedbackList workspace={workspace} interviewId={item.id} />
  </article>;
}

export function InterviewCalendarStatus({ calendar }: { calendar?: RecruitmentInterview["feishuCalendar"] }) {
  const missingScheduler = calendar?.errorCode === "SCHEDULER_UNBOUND" ? "排期 HR 尚未绑定飞书。"
    : calendar?.errorCode === "INTERVIEWERS_AND_SCHEDULER_UNBOUND" ? "排期 HR 和部分面试官尚未绑定飞书。" : "";
  const states = {
    pending: { label: "飞书日历待同步", description: "安排已保存，等待同步到飞书日历。", tone: "draft" },
    syncing: { label: "正在同步飞书日历", description: "安排已保存，日历同步正在进行。", tone: "info" },
    synced: { label: "飞书日历已同步", description: "", tone: "success" },
    unbound: { label: missingScheduler ? "参会人飞书绑定待补全" : "面试官飞书绑定待补全",
      description: missingScheduler || (calendar?.syncedAt ? "已绑定人员的日历已同步；部分面试官未绑定飞书。" : "部分面试官未绑定飞书，请先完成绑定。"), tone: "warning" },
    failed: { label: "飞书日历同步失败", description: "安排已保存。请检查飞书绑定与日历设置，系统将对本场面试自动重试。", tone: "danger" },
    uncertain: { label: "飞书日历同步结果待核对", description: "请先核对飞书日历，避免重复创建日程。", tone: "warning" },
    cancelled: { label: "飞书日历日程已取消", description: "", tone: "neutral" },
    disabled: { label: "飞书日历同步未启用", description: "安排已保存，本轮日程未同步到飞书。", tone: "neutral" },
  } as const;
  const attachmentFailure = calendar?.status === "pending" && calendar.errorCode.startsWith("ATTACHMENT_");
  const state = attachmentFailure
    ? { label: "飞书日程附件待补传", description: calendar.errorCode === "ATTACHMENT_ASSESSMENT_MISSING" ? "请先生成本岗位的匹配报告。" : calendar.errorCode === "ATTACHMENT_PREPARATION_PENDING" ? "后续面试报告正在生成，完成后自动附入日程。" : calendar.errorCode.endsWith("_API_99991672") ? "缺少附件上传权限，请联系飞书应用管理员开通。" : "日程已创建，附件同步失败，系统将自动重试。", tone: "warning" as const }
    : calendar ? states[calendar.status] : { label: "飞书日历状态待确认", description: "安排已保存，尚未取得日历同步状态。", tone: "neutral" as const };
  return <div className="ros-interview-calendar" role="status">
    <div><StatusTag status={state.tone}>{state.label}</StatusTag>{calendar?.syncedAt && <time dateTime={calendar.syncedAt}>最近同步 {compactDateLabel(calendar.syncedAt)}</time>}</div>
    {state.description && <p>{state.description}</p>}
  </div>;
}

export function InterviewFeedbackList({ workspace, interviewId }: { workspace: RecruitmentWorkspace; interviewId: string }) {
  const feedback = workspace.feedback.filter((entry) => entry.interviewId === interviewId);
  const round = workspace.interviews.find(item => item.id === interviewId);
  return <section className="ros-feedback-list">
    <header><h4>反馈记录</h4>{(feedback.length > 0 || !round?.feedbackComplete) && <span>{feedback.length} 份</span>}</header>
    {feedback.length ? <div className="ros-feedback-rows">{feedback.map((entry) => {
      const summaryLabel = entry.evaluation?.mode === 'decision' ? INTERVIEW_DECISION_LABELS[entry.evaluation.decision]
        : entry.evaluation ? `${entry.evaluation.averageScore.toFixed(1)}分 · ${entry.evaluation.overallLabel}`
        : (feedbackRecommendationLabels[entry.recommendation] || "已提交");
      return <details key={entry.id}>
        <summary>
          <ChevronRight className="ros-feedback-chevron" aria-hidden="true" size={16} strokeWidth={1.8} />
          <span className="ros-feedback-reviewer">
            <b>{interviewerName(workspace, round, entry.interviewerUsername)}</b>
            {entry.submittedAt && <time dateTime={entry.submittedAt}>{compactDateLabel(entry.submittedAt)}</time>}
          </span>
          <StatusTag status={recruitmentStatusTone(entry.recommendation)}>{summaryLabel}</StatusTag>
        </summary>
        <div className="ros-feedback-detail">
          {entry.evaluation ? <InterviewEvaluationDetails evaluation={entry.evaluation} />
            : entry.hrAssessment ? HR_ASSESSMENT_FIELDS.map(({ key, label }) => <section key={key}><h5>{label}</h5><ReadableText text={entry.hrAssessment?.[key] || "未填写"} /></section>)
              : <>
                <section><h5>行为证据</h5><ReadableText text={entry.evidence || "未填写行为证据。"} /></section>
                {entry.risks && <section><h5>风险与待核验</h5><ReadableText text={entry.risks} /></section>}
              </>}
        </div>
      </details>;
    })}</div> : <p className="ros-feedback-empty">{round?.feedbackComplete ? "当前账号没有可查看的反馈记录。" : "尚无反馈。"}</p>}
  </section>;
}

function decisionAccessReason(workspace: RecruitmentWorkspace, application: RecruitmentApplication): string {
  if (application.canDecide === false) return "当前账号可查看已有决定，不能办理这项录用决策。";
  return workspace.readOnly || activeUserRole(workspace.accountRole) === "visitor" ? "当前账号为只读，只能查看已有录用决策。" : "";
}

function offerAccessReason(workspace: RecruitmentWorkspace): string {
  return workspace.readOnly || activeUserRole(workspace.accountRole) === "visitor" ? "当前账号为只读，无法准备或发送录用通知书。" : "";
}

function OfferSearchInput({ className, ...inputProps }: React.ComponentPropsWithoutRef<"input">) {
  return <div className={["rw-search ui-search-field", className].filter(Boolean).join(" ")}>
    <Search size={16} aria-hidden="true" />
    <input {...inputProps} type="search" />
  </div>;
}

function OfferWorkspace({ workspace, selectedApplicationId, navigate, onChanged, act, busy, target,prepareRequested }: { act: ActionFn; prepareRequested:boolean; target?:{id:string;version:number}; workspace: RecruitmentWorkspace; selectedApplicationId: string; navigate: (view: RecruitmentView, params?: Record<string, string>) => void; onChanged: () => void; busy: string }) {
  const dialogs = useDialogs();
  const [query, setQuery] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [offerPanelRevision, setOfferPanelRevision] = useState(0);
  const actions = useMemo(() => applicationNextActions(workspace), [workspace]);
  const candidateIds = new Set(workspace.candidates.filter(c => c.status !== "deleted").map(c => c.id));
  const archived = new Set(workspace.candidateArchives.filter(a => a.status === "active").map(a => a.applicationId));
  const applications = workspace.applications.filter(item => item.canViewOffer !== false && candidateIds.has(item.candidateId));
  const historical = (item: RecruitmentApplication) => archived.has(item.id) || ["hired","withdrawn","rejected","talent_pool"].includes(item.stage);
  const offerStages = new Set(["offer","accepted","hired"]);
  const previouslyOffered = new Set(workspace.stageEvents.filter(event => offerStages.has(event.toStage) || offerStages.has(event.fromStage)).map(event => event.applicationId));
  const hasOfferHistory = (item: RecruitmentApplication) => Boolean(item.offer || item.legacyOfferDispatch || previouslyOffered.has(item.id) || offerStages.has(item.stage));
  const eligible = (item: RecruitmentApplication) => !historical(item) && (actions.get(item.id)?.kind === "offer"
    || ["offer","accepted"].includes(item.stage) || (item.source === "standalone_offer" && !item.offer));
  const eligibleApplications = applications.filter(eligible);
  const application = selectedApplicationId ? applications.find(item => item.id === selectedApplicationId) : undefined;
  const offer = application?.offer;
  const search = query.trim().toLocaleLowerCase();
  const matches = (showHistory ? applications.filter(item => !eligible(item) && hasOfferHistory(item)) : eligibleApplications)
    .filter(item => [candidateName(workspace,item.candidateId), applicationPositionName(workspace,item)].some(value => value.toLocaleLowerCase().includes(search)));
  const [standalone, setStandalone] = useState<StandaloneOfferCreated | null>(null);
  const accessReason = application ? offerAccessReason(workspace) : "";
  const selectedName = application ? candidateName(workspace, application.candidateId) : "";
  async function deleteOffer(offerId: string) {
    if (!await dialogs.confirm({
      title: "删除录用通知书？",
      description: "通知书及关联的背调记录将移入回收站，候选人的原通知书链接将失效。",
      confirmLabel: "删除录用通知书",
      tone: "danger",
    })) return;
    if (await act("delete_offer_delivery", { id: offerId }, "录用通知书已移入回收站，现在可重新准备并提交。")) {
      setOfferPanelRevision(revision => revision + 1);
      onChanged();
    }
  }
  const leadingActions = application && (application.stage === "accepted" || application.stage === "hired" || offer?.status === "accepted") &&
    <OnboardingHandoverTrigger applicationId={application.id} variant="primary" disabled={workspace.readOnly || Boolean(busy)} />;
  const trailingActions = application && offer && !workspace.readOnly && application.stage !== "hired" && offer.status !== "sending" && application.canScheduleInterview !== false &&
    <Button variant="danger" icon={<Trash2 size={16} strokeWidth={1.8} />} disabled={Boolean(busy)} onClick={() => void deleteOffer(offer.id)}>删除录用通知书</Button>;

  return <section className="ros-page ros-offer-workspace"><PageTitle code="04" title="录用通知书" action={<div className="ros-title-actions"><RecruitmentStandaloneOffer disabled={workspace.readOnly || Boolean(busy)} onCreated={created => {setStandalone(created); onChanged(); navigate("offers", {applicationId: created.applicationId});}}/><RecruitmentBackgroundCheck disabled={workspace.readOnly || Boolean(busy)}/></div>} />
    <div className="rw-offer-picker">
      <div className="rw-offer-filters" role="group" aria-label="录用申请范围">
        <Button variant="quiet" size="small" aria-pressed={!showHistory} onClick={() => {setShowHistory(false);setQuery(""); if(selectedApplicationId) navigate("offers");}}>待制单与跟进</Button>
        <Button variant="quiet" size="small" aria-pressed={showHistory} onClick={() => {setShowHistory(true);setQuery(""); if(selectedApplicationId) navigate("offers");}}>历史申请</Button>
      </div>
      <Field label="筛选候选人或岗位" className="rw-offer-search-field">
        <OfferSearchInput placeholder="搜索候选人或岗位" value={query} onChange={event => setQuery(event.target.value)} />
      </Field>
      <Field label="录用通知书对应应聘申请" className="rw-offer-select-field"><ChoiceSelect aria-label="录用通知书对应应聘申请" placeholder="请选择候选人与岗位…" value={application?.id || ""} options={[
        { value: "", label: "请选择候选人与岗位…" },
        ...(application && !matches.some(item => item.id === application.id) ? [{ value: application.id, label: `${candidateName(workspace, application.candidateId)} × ${applicationPositionName(workspace, application)}（当前记录）` }] : []),
        ...matches.map(item => ({ value: item.id, label: `${candidateName(workspace, item.candidateId)} × ${applicationPositionName(workspace, item)} · ${stageLabel(item.stage)}` })),
      ]} onValueChange={next => navigate("offers", { applicationId: next })} /></Field>
    </div>
    {application ? <>
      <div className="rw-offer-context"><PersonAvatar name={selectedName} size="md" /><p><b>{selectedName}</b><span>{applicationPositionName(workspace,application)}</span></p><StatusTag status={recruitmentStatusTone(application.stage)}>{stageLabel(application.stage)}</StatusTag></div>
      {accessReason && !offer ? <>
        {(leadingActions || trailingActions) && <div className="ros-offer-delivery__toolbar rw-offer-workspace-actions" role="group" aria-label="录用通知书操作">
          {leadingActions && <div className="ros-offer-delivery__toolbar-leading">{leadingActions}</div>}
          {trailingActions && <div className="ros-offer-delivery__toolbar-trailing">{trailingActions}</div>}
        </div>}
        <p role="status">{accessReason}</p>
      </> : <RecruitmentOfferDelivery prepareRequested={prepareRequested} currentUsername={workspace.username} target={target} canPrepare={!accessReason && eligible(application) && application.canScheduleInterview !== false} key={`${application.id}:${offerPanelRevision}`} applicationId={application.id} initialSource={standalone?.applicationId === application.id ? standalone.source : undefined} onChanged={onChanged} leadingActions={leadingActions} trailingActions={trailingActions} />}
    </> : !selectedApplicationId && matches.length > 0 ? <>
      <p className="rw-offer-count">{showHistory ? "历史申请" : "待制单与跟进"} · 共 {matches.length} 项</p>
      <ul className="rw-offer-list" role="list" aria-label="录用申请">
        {matches.map(item => {
          const name = candidateName(workspace, item.candidateId);
          return <li key={item.id}>
            <CardButton className="rw-offer-row" onClick={() => navigate("offers", { applicationId: item.id })}>
              <PersonAvatar name={name} size="sm" />
              <span className="rw-offer-row-copy">
                <b>{name}</b>
                <small>{applicationPositionName(workspace, item)}</small>
              </span>
              <span className="rw-offer-row-statuses">
                <StatusTag status={recruitmentStatusTone(item.stage)}>{stageLabel(item.stage)}</StatusTag>
                {item.offer && <span>{offerSummaryLabels[item.offer.status]}</span>}
              </span>
              <span className="rw-offer-row-action">查看 <span aria-hidden="true">→</span></span>
            </CardButton>
          </li>;
        })}
      </ul>
    </> : <EmptyState title={selectedApplicationId ? "指定申请不可用" : "没有符合条件的录用申请"} detail="" />}
  </section>;
}

function DecisionDrawer({ workspace, application, act, busy, onClose, onOffer, open=true, onExitComplete }: { open?:boolean;onExitComplete?:()=>void;workspace: RecruitmentWorkspace; application: RecruitmentApplication; act: ActionFn; busy: string; onClose: () => void; onOffer: () => void }) {
  const changed = useRef(false), dialogs = useDialogs();
  const close = async () => { if (busy) return; if (changed.current && !(await dialogs.confirm({title: "放弃未提交的决策？", description: "本次填写内容将清除。", confirmLabel: "放弃修改", tone: "danger"}))) return; onClose(); };
  const formId = useId();
  const history = workspace.decisions.filter((item) => item.applicationId === application.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [outcome, setOutcome] = useState("");
  const [followUpOn,setFollowUpOn]=useState('');
  const [rationale, setRationale] = useState("");
  const [hireDate, setHireDate] = useState("");
  const [submitted, setSubmitted] = useState("");
  const accessReason = decisionAccessReason(workspace, application);
  const forward: Partial<Record<ApplicationStage, ApplicationStage>> = { new: "screening", screening: "interview", interview: "offer", offer: "accepted", accepted: "hired" };
  const targetByOutcome: Record<string, ApplicationStage | undefined> = {
    advance: forward[application.stage], offer: "offer", hire: "accepted", onboard: "hired", reject: "rejected", talent_pool: "talent_pool", hold: undefined,
  };
  const allowedOutcomes = Object.entries(decisionLabels).filter(([value]) => {
    if (value === 'advance' || value === 'onboard' || value === 'hire') return false;
    if (value === "employer_hire") return canRecordEmployerHire(application.stage);
    if (value === "recommend_hire") return application.stage === "interview";
    if (value === "hold") return true;
    const target = targetByOutcome[value];
    return Boolean(target && target !== 'offer' && applicationNextStages[application.stage]?.includes(target));
  });
  const targetStage = targetByOutcome[outcome];
  const hireDateRequired = targetStage === "hired";
  const isReady = Boolean(!accessReason && allowedOutcomes.some(([value]) => value === outcome) && rationale.trim() && (!hireDateRequired || hireDate));
  const disabled = Boolean(accessReason || busy);
  return <Drawer motion="smooth" open={open} onExitComplete={onExitComplete} ariaLabel="录用决策" className="ros-decision-drawer" closeOnBackdrop={!busy} closeOnEscape={!busy} onClose={() => void close()}>
    <OverlayHeader title="录用决策" description={candidateName(workspace, application.candidateId) + " × " + applicationPositionName(workspace, application)}
      onClose={() => void close()} closeDisabled={Boolean(busy)}/>
    <OverlayBody><section className="ros-decision" onChangeCapture={() => {changed.current = true;}}>
    <p>当前阶段：<b>{stageLabel(application.stage)}</b></p>
    {application.nextInterview && canScheduleApplication(workspace,application) && <CreateInterview applicationId={application.id} workspace={workspace} act={act} busy={busy} previousInterviewId={application.nextInterview.previousInterviewId} triggerLabel="安排下一轮面试"/>}
    {accessReason && <p role="status">{accessReason}</p>}

    {history[0]?.outcome==='hold' && <p>上次暂缓：{history[0].rationale}{history[0].followUpOn && ' · 下次跟进 '+history[0].followUpOn}</p>}
    {submitted && <p role="status">{submitted}</p>}
      <form id={formId} onSubmit={(event) => { event.preventDefault(); if (!isReady || busy) return; void (async () => { const result = await act("create_decision", { applicationId: application.id, expectedVersion: application.version ?? 1, outcome, rationale: rationale.trim(), hireDate, ...(outcome==='hold' && followUpOn ? {followUpOn}:{}) }, outcome === "recommend_hire" ? "拟录用已记录，下一步进入录用通知书准备。" : targetStage === "hired" ? "最终入职已记录，员工档案已自动建立或关联。" : targetStage ? `候选人已进入“${stageLabel(targetStage)}”。` : "已暂缓推进。"); if (result) {changed.current = false; setSubmitted(outcome === "recommend_hire" ? "拟录用已记录，下一步进入录用通知书准备。" : "录用决策已记录。"); setOutcome(""); setRationale(""); setFollowUpOn("");} })(); }}>
        <Field label="决策" required><ChoiceSelect aria-label="决策" disabled={disabled} name="outcome" required placeholder="请选择…" value={outcome} options={[
          { value: "", label: "请选择…" },
          ...allowedOutcomes.map(([value, label]) => ({ value, label })),
        ]} onValueChange={(next) => { changed.current = true; setOutcome(next); if (next === 'hold' && history[0]?.outcome === 'hold') { setFollowUpOn(history[0].followUpOn || ''); if (!rationale.trim()) setRationale(history[0].rationale); } if (targetByOutcome[next] !== "hired") setHireDate(""); }} /></Field>
        {hireDateRequired && <Field label="实际入职日期" required><DateInput disabled={disabled} name="hireDate" onValueChange={setHireDate} required type="date" value={hireDate} /></Field>}
        {outcome==='hold' && <Field label="下次跟进日期（选填）"><DateInput type="date" name="followUpOn" disabled={disabled} value={followUpOn} onValueChange={setFollowUpOn}/></Field>}
        <Field label="判断理由" required><textarea disabled={disabled} name="rationale" maxLength={8000} onChange={(event) => setRationale(event.target.value)} required rows={4} value={rationale} /></Field>
      </form>
    {application.stage === "interview" && <Button disabled={Boolean(busy)} onClick={() => void (async () => { if ((outcome || rationale || followUpOn || hireDate) && !(await dialogs.confirm({title: "放弃未提交的决策？", description: "未提交的填写内容将清除。", confirmLabel: "放弃并继续", tone: "danger"}))) return; onOffer(); })()}>进入录用通知书准备</Button>}
    <details className="ros-decision-records"><summary>决策记录 · {history.length} 条</summary>
    {!history.length && <p>尚无录用决策记录。</p>}
    <div className="ros-decision-history">{history.map((item) => <article key={item.id}><b>{decisionLabels[item.outcome] || item.outcome}</b><ReadableText text={item.rationale} />{item.followUpOn && <p>下次跟进 {item.followUpOn}</p>}{item.evidence && <div><strong>证据：</strong><ReadableText text={item.evidence} /></div>}<small>{item.decidedBy} · {dateLabel(item.createdAt)}</small></article>)}</div></details>
    </section></OverlayBody>
    <OverlayFooter secondary={<Button disabled={Boolean(busy)} onClick={() => void close()}>取消</Button>}
      primary={<Button icon={<Check size={16}/>} variant="primary" disabled={disabled || !isReady} type="submit" form={formId}>提交录用决策</Button>}/>
  </Drawer>;
}

function useLibraryDraftClose(busy: string, onClose: () => void) {
  const dialogs = useDialogs();
  const [sessionKey, setSessionKey] = useState(0);
  const dirty = useRef(false);
  const confirming = useRef(false);
  const busyRef = useRef(busy);
  useEffect(() => {busyRef.current = busy;}, [busy]);
  const close = async () => {
    if (busyRef.current || confirming.current) return;
    confirming.current = true;
    try {
      if (dirty.current && !(await dialogs.confirm({title: "放弃未保存的修改？", description: "关闭后，本次尚未保存的内容将丢失。", confirmLabel: "放弃并关闭", cancelLabel: "继续编辑", tone: "danger"}))) return;
      if (busyRef.current) return;
      dirty.current = false;
      onClose();
    } finally { confirming.current = false; }
  };
  return {close, sessionKey, reset: () => {dirty.current = false; setSessionKey(value => value + 1);}, markDirty: () => {dirty.current = true;}};
}

type ResumeImportOptions = {
  workspace: RecruitmentWorkspace; act: ActionFn; upload: UploadFn; busy: string;
  onCreated: (id: string) => void;
};

function useResumeImport({ workspace, act, upload, busy, onCreated }: ResumeImportOptions) {
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const resumeInput = useRef<HTMLInputElement>(null);
  const importLock = useRef(false);
  const isMounted = useRef(false);
  useEffect(() => {isMounted.current = true; return () => {isMounted.current = false;};}, []);
  useTransientToast(importError, "error", { key: "talent-resume-import-error" });
  const importResume = async (file: File) => {
    if (workspace.readOnly || busy || importLock.current) return;
    importLock.current = true;
    setImporting(true);
    const sourceUrl = window.location.href;
    const sourceScope = tenantStorageKey("resume-import");
    setImportError("");
    try {
      const material = await extractProjectMaterial(file);
      if (sourceScope !== tenantStorageKey("resume-import")) return;
      const document = await upload("candidate", "", file, material);
      const candidateId = document?.ownerId || "";
      if (!candidateId || sourceScope !== tenantStorageKey("resume-import")) return;
      if (isMounted.current && window.location.href === sourceUrl) onCreated(candidateId);
      if (!document || document.reusedResume) return;
      await act("analyze", {
        analysisType: "candidate_profile",
        subjectType: "candidate",
        subjectId: candidateId,
        documentId: document?.id,
      }, "简历字段提取已提交，请在完成后核对资料并确认加入人才库。");
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : "无法读取简历，请检查文件后重试。");
    } finally {
      importLock.current = false;
      setImporting(false);
    }
  };
  const disabled = workspace.readOnly || Boolean(busy) || importing;
  const openPicker = () => resumeInput.current?.click();
  const input = <input ref={resumeInput} aria-label="导入人才简历" type="file" hidden accept=".pdf,.docx,.txt,.md" disabled={disabled}
    onChange={event => {const file = event.target.files?.[0]; event.target.value = ""; if (file) void importResume(file);}}/>;
  return { openPicker, disabled, importing, input };
}

function ScopedCandidateDetail({ workspace, candidateId, personalAccess, navigate }: {
  workspace: RecruitmentWorkspace; candidateId: string; personalAccess: "assignment" | "interview";
  navigate: (view: RecruitmentView, params: Record<string, string>) => void;
}) {
  const { candidate, applications, interviews } = candidateCardRecords(workspace, candidateId, personalAccess);
  if (!candidate) return <EmptyState title="候选人档案不可用" detail={unavailableCandidateMessage}/>;
  return <section className="ros-page">
    <h2>{candidate.name}</h2>
    {personalAccess === "assignment"
      ? <CandidateJobLinks workspace={workspace} candidate={candidate} onSelectApplication={applicationId => navigate("applications", { applicationId, candidateId })}/>
      : interviews.map(round => <Button key={round.id} variant="secondary" onClick={() => navigate("interviews", { applicationId: round.applicationId, interviewId: round.id, candidateId })}>
          {applicationPositionName(workspace, applications.find(app => app.id === round.applicationId)!)} · 第 {round.roundNumber} 轮 {round.roundName}
        </Button>)}
  </section>;
}

function TalentLibrary({ query, error, route, onBrowse, companyName, workspace, nextActions, selectedId, onSelect, onSelectApplication, onRefresh, act, upload, busy }: { query: string; error: string; route: TalentDirectoryRoute; onBrowse: (location: TalentDirectoryLocation, replace?:boolean) => void; companyName?: string; workspace: RecruitmentWorkspace; nextActions:Map<string,ApplicationNextAction>; selectedId: string; onSelect: (id: string, source?: HTMLElement) => void; onSelectApplication: (id: string) => void; onRefresh: () => Promise<void>; act: ActionFn; upload: UploadFn; busy: string }) {
  const dialogs = useDialogs();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState("");
  const editorDraft = useLibraryDraftClose(busy, () => {setCreating(false); setEditingId("");});
  const resumeImport = useResumeImport({workspace, act, upload, busy, onCreated: id => {
    setCreating(false);
    onBrowse({category:"talent",page:1,candidateId:id,query:""});
  }});
  const listRef = useRef<HTMLDivElement>(null);
  const [registrationId, setRegistrationId] = useState("");
  const [linkingCandidate, setLinkingCandidate] = useState("");
  const {category:libraryView,page}=route;
  const appliedJobs = (candidateId: string) => workspace.applications.filter((entry) => entry.candidateId === candidateId);
  const candidateMarkers = (candidateId: string) => talentLibraryMarkerStages.filter(stage => appliedJobs(candidateId).some(item => item.stage === stage));
  const availableCandidates = workspace.candidates.filter(item => item.status !== "deleted" && (item.status !== "archived" || item.id === selectedId || candidateMarkers(item.id).length > 0));
  const libraryCandidates = availableCandidates;
  const markerCounts = new Map(talentLibraryMarkerStages.map(stage => [stage, libraryCandidates.filter(item => candidateMarkers(item.id).includes(stage)).length]));
  const term = query.trim().toLocaleLowerCase();
  const filteredCandidates = libraryCandidates.filter(item =>
    (libraryView === "talent" || candidateMarkers(item.id).includes(libraryView)) &&
    (!term || [item.name, item.phone, item.currentTitle, talentRoleLabel(item), ...item.skills || [], item.profilePayload?.currentCompany,
      ...candidatePositionCategories(workspace, item).map(position => position.title),
      ...appliedJobs(item.id).map(app => applicationPositionName(workspace, app))].some(value => typeof value === "string" && value.toLocaleLowerCase().includes(term)))
  );
  const pageCount = Math.max(1, Math.ceil(filteredCandidates.length / 12));
  const selectedIndex=filteredCandidates.findIndex(candidate=>candidate.id===selectedId);
  const currentPage=selectedIndex>=0?Math.floor(selectedIndex/12)+1:Math.min(page,pageCount);
  const pageCandidates = filteredCandidates.slice((currentPage - 1) * 12, currentPage * 12);
  const editingCandidate = availableCandidates.find(item => item.id === editingId);
  const registrationCandidate = availableCandidates.find(item => item.id === registrationId);
  const registrationTitle = registrationCandidate && candidateRegistrations(registrationCandidate).every(entry => entry.form.templateVersion === FIRST_APPLICATION_VERSION)
    ? "首次投递资料" : "候选人完整登记表";
  const archivedHiredCandidateIds = new Set(workspace.candidateArchives.filter((item) => item.archiveType === "hired_library" && item.status === "active").map((item) => item.candidateId));
  const hiredCandidateIds = new Set([
    ...archivedHiredCandidateIds,
    ...workspace.applications.filter((item) => item.stage === "hired").map((item) => item.candidateId),
  ]);
  const candidateGroups = new Map<string, RecruitmentCandidate[]>();
  pageCandidates.forEach((candidate) => {
    const applications = appliedJobs(candidate.id).sort((left, right) => {
      const leftInterview = workspace.interviews.some((interview) => interview.applicationId === left.id) ? 1 : 0;
      const rightInterview = workspace.interviews.some((interview) => interview.applicationId === right.id) ? 1 : 0;
      return rightInterview - leftInterview || right.updatedAt.localeCompare(left.updatedAt);
    });
    const categories = candidatePositionCategories(workspace, candidate);
    const category = categories.find(position => position.title.toLocaleLowerCase().includes(term)) ?? categories[0];
    const group = category?.title ?? (applications[0] ? applicationPositionName(workspace, applications[0]) : "尚未关联岗位");
    candidateGroups.set(group, [...(candidateGroups.get(group) ?? []), candidate]);
  });
  const groupedCandidates = [...candidateGroups.entries()].sort(([left], [right]) => left === "尚未关联岗位" ? 1 : right === "尚未关联岗位" ? -1 : left.localeCompare(right, "zh-CN"));
  const selected = selectedId ? availableCandidates.find(candidate => candidate.id === selectedId) : groupedCandidates[0]?.[1][0];
  const visibleId=selected?.id??"";
  useEffect(()=>{
    if (selectedId && !visibleId) return;
    if (selectedId && selectedIndex < 0) onBrowse({category:"talent",page:1,candidateId:selectedId,query:""},true);
    else if (selectedId!==visibleId || page!==currentPage) onBrowse({category:libraryView,page:currentPage,candidateId:visibleId,query},true);
  },[visibleId,selectedId,selectedIndex,page,currentPage,libraryView,query,onBrowse]);
  useEffect(()=>{
    const list=listRef.current, row=list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(!list || !row)return;
    const group=row.closest("details");
    if(group)group.open=true;
    const scroller=list.parentElement;
    if(!scroller || scroller.scrollHeight<=scroller.clientHeight)return;
    const item=row.getBoundingClientRect(), frame=scroller.getBoundingClientRect();
    if(item.top<frame.top)scroller.scrollTop+=item.top-frame.top;
    else if(item.bottom>frame.bottom)scroller.scrollTop+=item.bottom-frame.bottom;
  },[visibleId,currentPage]);
  const registrations = selected ? candidateRegistrations(selected) : [];
  const selectedIntakeReview = selected?.profilePayload?.intakeReview;
  const identityPending = Boolean(selectedIntakeReview && typeof selectedIntakeReview === "object" && "status" in selectedIntakeReview && selectedIntakeReview.status === "pending_review" && !("identityStatus" in selectedIntakeReview && selectedIntakeReview.identityStatus === "distinct"));
  const selectedResumeDocument = selected
    ? workspace.documents.filter((item) => item.ownerType === "candidate" && item.ownerId === selected.id && item.extractedText.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    : undefined;
  const removeCandidate = async (item: RecruitmentCandidate) => {
    if (!(await dialogs.confirm({ title: `删除“${item.name}”？`, description: "删除后可在回收站恢复。", confirmLabel: "删除", tone: "danger" }))) return;
    await act("delete_candidate", { id: item.id }, "人才档案已删除。");
  };
  const candidateStatuses = (item: RecruitmentCandidate) => [
    ...(item.status === "pending_review" ? [{ label: "待人工入库", tone: "draft" as const }] : []),
    ...(hiredCandidateIds.has(item.id) ? [{ label: "最终入职", tone: "success" as const }] : []),
    ...candidateMarkers(item.id).map(stage => ({ label: stageLabel(stage), tone: recruitmentStatusTone(stage) })),
  ];
  const selectedSubtitle = selected && [
    selected.currentTitle?.trim() || "职位未填写",
    selected.location?.trim(),
    candidateSourceLabel(selected.source),
  ].filter(Boolean).join(" · ");
  return <section className="ros-page ros-library-page ros-talent-library" data-motion-scope="talent-library">
    <div className="ros-talent-library-layout">
      <section className="ros-list-panel" aria-labelledby="recruitment-talent-directory-heading">
        <header className="ros-library-directory-heading">
          <div className="ros-talent-directory-title">
            <h3 id="recruitment-talent-directory-heading">人才名单</h3>
            <span>{libraryCandidates.length}<span className="sr-only"> 位人才</span></span>
          </div>
          <div className="ros-split-primary" role="group" aria-label="人才库操作">
            <Button variant="primary" size="small" icon={<Plus size={15}/>} disabled={resumeImport.disabled}
              onClick={() => {onBrowse({category:"talent",page:1,candidateId:visibleId,query}); editorDraft.reset(); setCreating(true);}}>手动新增</Button>
            {!workspace.readOnly && <RecruitmentIntakeInvite disabled={resumeImport.disabled} renderTrigger={openInvite =>
              <RecruitmentIntakeReview disabled={resumeImport.disabled} onRefresh={onRefresh} onSelect={id => {
                if (filteredCandidates.some(candidate => candidate.id === id)) onSelect(id);
                else onBrowse({category:"talent",page:1,candidateId:id,query:""});
              }} candidates={availableCandidates} positions={workspace.positions.filter(position => position.status === "active")}
                renderTrigger={(startReview, reviewDisabled) => resumeImport.importing ?
                  <Button aria-label="人才库更多操作" className="ros-split-more" variant="primary" loading/> :
                  <Menu portal align="end" className="ros-split-more" label="人才库更多操作" triggerContent={<Ellipsis aria-hidden="true" size={15}/>}>
                    <MenuItem disabled={resumeImport.disabled} onSelect={resumeImport.openPicker}>从简历提取人才</MenuItem>
                    <MenuItem disabled={resumeImport.disabled} onSelect={openInvite}>邀请候选人填写</MenuItem>
                    <MenuItem disabled={reviewDisabled} onSelect={startReview}>整理外部登记</MenuItem>
                    <MenuItem onSelect={() => window.location.assign("/talent-map")}>人才地图</MenuItem>
                  </Menu>}/>
            }/>}
          </div>
          <span role="status" className="sr-only">{resumeImport.importing ? "正在导入简历" : ""}</span>
          {resumeImport.input}
        </header>
        <label className="ros-library-search">
          <Search aria-hidden="true" size={16}/>
          <span className="sr-only">搜索姓名、电话或岗位</span>
          <input type="search" value={query} onChange={event => onBrowse({category:libraryView,page:1,candidateId:"",query:event.target.value},true)} placeholder="搜索姓名、电话或岗位" />
        </label>
        {(libraryView !== "talent" || talentLibraryMarkerStages.some(stage => markerCounts.get(stage))) &&
          <ChoiceSelect className="ros-talent-filter" aria-label="人才库筛选" compact options={[
            { value: "talent", label: "全部人才（" + libraryCandidates.length + "）" },
            ...talentLibraryMarkerStages.filter(stage => markerCounts.get(stage) || stage === libraryView)
              .map(stage => ({ value: stage, label: stageLabel(stage) + "（" + (markerCounts.get(stage) || 0) + "）" })),
          ]} value={libraryView} placeholder="全部人才" onValueChange={value => {
            onBrowse({category:value as typeof libraryView,page:1,candidateId:"",query});
          }}/>}
        <div data-motion-region="tab page">
          <HoverTrackList ref={listRef} className="ros-library-groups" itemSelector="button.ros-candidate-select">
            {groupedCandidates.map(([group, candidates]) => <details key={group} open>
              <summary><span><ChevronRight aria-hidden="true" size={14}/>{group}</span><small>{candidates.length} 人</small></summary>
              <div className="ros-candidate-list">
                {candidates.map(item => {
                  const statuses = candidateStatuses(item);
                  const badge = libraryView === "talent"
                    ? statuses[0]
                    : statuses.find(status => status.label === stageLabel(libraryView));
                  const role = talentRoleLabel(item);
                  const subtitle = role === "现职待补充" ? candidateSourceLabel(item.source) || "职位未填写" : role;
                  return <Button key={item.id} aria-pressed={item.id === visibleId} className="ros-candidate-select" variant="quiet"
                    onClick={event => {if (item.id !== visibleId) onSelect(item.id, event.currentTarget);}}>
                    <PersonAvatar name={item.name} size="sm"/>
                    <span className="ros-talent-list-copy">
                      <span className="ros-talent-list-name"><b>{item.name}</b>{badge && <StatusTag status={badge.tone}>{badge.label}</StatusTag>}</span>
                      <span className="ros-talent-list-subtitle">{subtitle}</span>
                    </span>
                  </Button>;
                })}
              </div>
            </details>)}
          </HoverTrackList>
          {!filteredCandidates.length && <p className="ros-library-empty-copy">{query ? "没有匹配的人才，请调整搜索条件。" : libraryView!=="talent" ? "此分类中没有可见记录。" : "暂无人才记录，可手动新增或邀请候选人填写。"}</p>}
        </div>
        {pageCount > 1 ? <Pagination label="人才分页" page={currentPage} pageCount={pageCount} total={filteredCandidates.length} onPageChange={next=>onBrowse({category:libraryView,page:next,candidateId:"",query})} /> : <p className="ros-library-count">共 {filteredCandidates.length} 人</p>}
      </section>
      <section className="ros-detail-panel" data-motion-region="detail">
        {selected ? <div className="ros-talent-profile">
          <SpotlightCard
            tilt={candidateStatuses(selected).some(({ tone }) => tone === "success" || tone === "info")}
            className="ros-talent-hero-shell"
            data-ceramic={candidateStatuses(selected).some(({ tone }) => tone === "success" || tone === "info") ? "true" : undefined}
          >
            <header className="ros-talent-hero">
              <div className="ros-talent-identity">
                <span className="forge-z-pop-2"><PersonAvatar name={selected.name} size="lg"/></span>
                <div className="ros-talent-identity-copy forge-z-pop-1">
                  <div className="ros-talent-name">
                    <h3>{selected.name}</h3>
                    {candidateStatuses(selected).map(({label, tone}) => <StatusTag key={label} status={tone}>{label}</StatusTag>)}
                  </div>
                  <p>{selectedSubtitle}</p>
                </div>
              </div>
              <ActionBar className="ros-person-actions" label="人才档案操作" surface="inline">
                <Button variant="secondary" size="small" disabled={workspace.readOnly || Boolean(busy) || identityPending || selected.status !== "active"} onClick={() => setLinkingCandidate(selected.id)}>关联岗位</Button>
                {selected.status === "active" && !identityPending && !workspace.readOnly && <RecruitmentIntakeInvite key={selected.id} disabled={Boolean(busy)}
                  sourceCandidateId={selected.id} positionTitle={String(registrations[0]?.form.positionTitle || "")}
                  positions={workspace.positions.filter(p => p.status === "active" && canExecutePosition(workspace, p))}
                  renderTrigger={openInvite => <Button variant="secondary" size="small" disabled={Boolean(busy)} onClick={openInvite}>邀请补填正式登记</Button>}/>}
                <Button variant="secondary" size="small" disabled={workspace.readOnly || Boolean(busy)} onClick={() => {editorDraft.reset(); setEditingId(selected.id);}}>编辑人才档案</Button>
                <RecordMoreActions iconOnly disabled={workspace.readOnly || Boolean(busy)} name={selected.name} onDelete={() => void removeCandidate(selected)}/>
              </ActionBar>
            </header>
          </SpotlightCard>
          {identityPending && <p className="ros-talent-notice">此登记需要核查身份，请使用“整理外部登记”处理。</p>}
          {selected.status === "pending_review" && !identityPending && <section className="ros-talent-notice">
            <h4>确认候选人档案</h4>
            <Button icon={<Check size={16}/>} variant="secondary" size="small" disabled={workspace.readOnly || Boolean(busy)} onClick={() => void act("promote_candidate", { id: selected.id }, "已加入人才库。")}>确认加入人才库</Button>
          </section>}
          <CandidateJobLinks workspace={workspace} candidate={selected} nextActions={nextActions} act={act} busy={busy} onSelectApplication={onSelectApplication} onRestored={()=>onBrowse({category:"talent",page:1,candidateId:selected.id,query})} />
          <section className="ros-talent-section">
            <header className="ros-talent-section-head">
              <h4>基本资料</h4>
              {registrations.length > 0 && <Button variant="quiet" size="small" icon={<Eye size={16}/>} onClick={() => setRegistrationId(selected.id)}>{registrations.every(entry => entry.form.templateVersion === FIRST_APPLICATION_VERSION) ? "查看首次投递" : "查看完整登记表"}</Button>}
            </header>
            <CandidateReadProfile item={selected}/>
          </section>
          {Boolean(selected.talentMapFollowups?.length) && <section className="ros-talent-section" aria-label="人才地图寻访跟进">
            <header className="ros-talent-section-head"><h4>人才地图寻访跟进</h4></header>
            <ol>{selected.talentMapFollowups?.map(followup => <li key={followup.id}>
              <strong>{followup.roleTitle}</strong> <time dateTime={followup.createdAt}>{followup.createdAt.slice(0, 10)}</time>
              <ReadableText text={followup.note} />
            </li>)}</ol>
          </section>}
          <section className="ros-talent-section">
            <header className="ros-talent-section-head">
              <h4>简历与附件</h4>
              <Button icon={<FileUp size={16}/>} variant="quiet" size="small" disabled={workspace.readOnly || Boolean(busy)} onClick={() => void act("analyze", { analysisType: "candidate_profile", subjectType: "candidate", subjectId: selected.id, documentId: selectedResumeDocument?.id }, "简历字段提取已进入队列，完成后请核对档案。")}>提取简历关键字段</Button>
            </header>
            <div className="ros-talent-materials">
              <ResumeAnalysisHistory key={selected.id} title="简历分析历史" emptyText="暂无分析记录" ownerType="candidate" ownerId={selected.id} refresh={workspace.generatedAt} hideWhenEmpty>
                {rows=><AnalysisHistory workspace={workspace} act={act} analyses={rows} busy={busy} readOnly={workspace.readOnly} paged/>}
              </ResumeAnalysisHistory>
              <DocumentPanel workspace={workspace} ownerType="candidate" ownerId={selected.id} act={act} upload={upload} busy={busy} label="原始资料" compact />
            </div>
          </section>
        </div> : selectedId ? <EmptyState title="候选人档案不可用" detail={unavailableCandidateMessage}/> : <EmptyState title={query ? "没有匹配的人才" : libraryView!=="talent" ? "本分类暂无人才" : "暂无人才档案"} detail={query ? "请调整姓名、电话或岗位后重试。" : libraryView!=="talent" ? "可切换到全部人才查看其他档案。" : "手动新增人才，或邀请候选人填写资料。"} />}
      </section>
    </div>
    <DialogPresence>{(creating || editingCandidate) && <CandidateEditor key={editorDraft.sessionKey} workspace={workspace} item={creating ? undefined : editingCandidate} busy={busy} onDirty={editorDraft.markDirty} onCancel={editorDraft.close} act={async (action, payload, success) => {
        const value = await act(action, payload, success); if (value) {setCreating(false); setEditingId(""); const id = String((value as {id?: string}).id || ""); if(id)onBrowse({category:creating?"talent":libraryView,page:currentPage,candidateId:id,query:creating?"":query});} return value;
      }}/>}</DialogPresence>
    <DialogPresence>{Boolean(linkingCandidate) && <CreateApplication open title="关联岗位" error={error} workspace={workspace} candidateId={linkingCandidate} busy={busy} onCancel={() => setLinkingCandidate("")}
        onOpenExisting={id=>{setLinkingCandidate("");onSelectApplication(id);}} act={async (action, payload, success) => {
          const result = await act(action, payload, success);
          if (result) setLinkingCandidate("");
          return result;
        }}/>}</DialogPresence>
    <DialogPresence>{registrationCandidate && <ModalShell open className="ros-library-registration-dialog" title={registrationTitle} onClose={() => setRegistrationId("")}>
      <RegistrationHistory key={registrationCandidate.id} candidate={registrationCandidate} companyName={companyName}/>
    </ModalShell>}</DialogPresence>
  </section>;
}

function candidateSourceLabel(source: string) {
  const sourceLabels: Record<string, string> = { manual: "手动录入", resume_inbox: "招聘邮箱", talent_library_resume: "人才库简历导入", "feishu-mail": "招聘邮箱", feishu_mail: "招聘邮箱", external_registration: "候选人登记", intake_invite: "候选人邀请", resume: "简历导入", "手动": "手动录入" };
  return sourceLabels[source] || (/^[a-z][a-z\d_-]*$/iu.test(source) ? "其他来源" : source.trim());
}

function CandidateWorkHistory({text}: {text:string}) {
  const parts = text.split(/((?<!\d)(?:19|20)\d{2}[./年-]\d{1,2}月?\s*[-—–~至]\s*(?:(?:19|20)\d{2}[./年-]\d{1,2}月?|至今|今)(?!\d))/u);
  if (parts.length === 1) return <ReadableText text={text}/>;
  return <>
    {parts[0].trim() && <ReadableText text={parts[0].trim()}/>}
    <ol className="ros-work-history" aria-label="工作履历">
      {parts.map((part,index) => index % 2 === 1 && <li key={index}>
        <b>{part}</b><ReadableText text={parts[index+1].trim()}/>
      </li>)}
    </ol>
  </>;
}

function CandidateReadProfile({item}: {item: RecruitmentCandidate}) {
  const profile = item.profilePayload;
  const skills = Array.isArray(profile?.skills) ? profile.skills.join("、") : String(profile?.skills || "");
  const fields = [
    ["联系电话", item.phone],
    ["邮箱", item.email],
    ["所在地", item.location],
    ["当前职位", item.currentTitle],
    ["最高学历", item.education],
    ["经验年限", String(item.experienceYears ?? "")],
    ["毕业院校", String(profile?.school || "")],
    ["所学专业", String(profile?.major || "")],
    ["专业技能 / 资格证书", skills],
    ["来源", candidateSourceLabel(item.source)],
  ];
  const filled = fields.filter(([, value]) => value?.trim());
  return <>
    {filled.length > 0 && <dl className="ros-library-facts">
      {filled.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>}
    {item.summary?.trim() && <div className="ros-library-narrative">
      <h4>工作履历摘要</h4>
      <CandidateWorkHistory text={item.summary}/>
    </div>}
  </>;
}

function CandidateJobLinks({ workspace, candidate, nextActions, act, busy, onRestored, onSelectApplication }: { workspace: RecruitmentWorkspace; candidate: RecruitmentCandidate; nextActions?:Map<string,ApplicationNextAction>; act?: ActionFn; busy?: string; onRestored?: () => void; onSelectApplication?: (id: string) => void }) {
  const candidateId = candidate.id;
  const [startedApplicationId, setStartedApplicationId] = useState("");
  const applications = workspace.applications.filter((item) => item.candidateId === candidateId);
  const categories = positionsWithoutApplication(workspace, candidate, applications);
  const total = categories.length + applications.length;
  const canClassify = professionalRecruitmentAccess(workspace) && eligibleTalent(candidate);
  const startScreening = async (position: RecruitmentPosition) => {
    if (!act || busy || !canClassify || !canExecutePosition(workspace, position)) return;
    const result = await act("create_application", {
      candidateId, positionId: position.id, expectedPositionVersion: position.version, reusePositionApplication: true,
      recruiterUsername: workspace.username, source: candidate.source || "manual",
    }, "已进入简历筛选。") as {id:string; reusedPositionApplication?:boolean} | null;
    if (!result) return;
    if (result.reusedPositionApplication) onSelectApplication?.(result.id);
    else setStartedApplicationId(result.id);
  };
  const restore = async (item: RecruitmentApplication) => {
    if (!act || workspace.readOnly || busy) return;
    const restored = await act("transition_application", {id: item.id, toStage: "screening", version: item.version, reason: "从人才库恢复推进", idempotencyKey: crypto.randomUUID()}, "已恢复至简历筛选。");
    if (restored) onRestored?.();
  };
  return <section className="ros-candidate-jobs ros-talent-section">
    <header className="ros-talent-section-head"><h4>关联岗位</h4><span className="ros-talent-job-count">{total} 项</span></header>
    {total ? <div className="ros-talent-job-list">
      {categories.map(position => <article key={position.id}>
        <div className="ros-talent-job-copy">
          <div className="ros-talent-job-title"><b>{position.title}</b><StatusTag>仅分类</StatusTag></div>
          <small>{[position.businessUnit, position.department, position.status !== "active" && positionStatusLabels[position.status]].filter(Boolean).join(" · ")}</small>
        </div>
        {act && canClassify && <div className="ros-talent-job-actions">
          <Button variant="quiet" size="small" disabled={Boolean(busy) || !canExecutePosition(workspace, position)}
            onClick={() => void startScreening(position)}>进入简历筛选</Button>
          <Button variant="quiet" size="small" disabled={Boolean(busy)} onClick={() => void act("set_candidate_position_link", {
            candidateId, positionId: position.id, expectedPositionVersion: position.version, linked: false,
          }, "已解除岗位关联。")}>解除关联</Button>
        </div>}
      </article>)}
      {applications.map(item => {
    const position = applicationPosition(workspace, item);
    const unavailable = Boolean(position && !["active", "paused"].includes(position.status));
    const terminal = talentLibraryMarkerStages.includes(item.stage);
    const next = nextActions?.get(item.id);
    const canSchedule = next?.kind === "schedule";
    const interviewId = ["screening", "interview"].includes(item.stage) && next?.interviewId;
    const canRestore = act && terminal;
    return <article key={item.id}>
      <div className="ros-talent-job-copy">
        <div className="ros-talent-job-title">
          <b>{applicationPositionName(workspace, item)}</b>
          <StatusTag status={recruitmentStatusTone(item.stage)}>{startedApplicationId === item.id && item.stage === "screening" ? "已进入简历筛选" : stageLabel(item.stage)}</StatusTag>
        </div>
        <small>经办人 {ownerDisplayName(workspace, item.ownerUsername)}</small>
        {canRestore && unavailable && <small>岗位已归档，无法恢复推进</small>}
      </div>
      {(onSelectApplication || canSchedule || interviewId || canRestore) && <div className="ros-talent-job-actions">
        {canSchedule && <ButtonLink href={applicationHref(item.id, true, candidateId)} variant="quiet" size="small">安排首轮面试</ButtonLink>}
        {interviewId && <ButtonLink href={interviewHref(item.id, interviewId, candidateId)} variant="quiet" size="small">查看面试记录</ButtonLink>}
        {canRestore && <Button variant="quiet" size="small" icon={<RotateCcw size={16}/>} disabled={workspace.readOnly || Boolean(busy) || unavailable} onClick={() => void restore(item)}>恢复至简历筛选</Button>}
        {onSelectApplication && <Button variant="quiet" size="small" onClick={() => onSelectApplication(item.id)}>查看申请 <ChevronRight aria-hidden="true" size={15}/></Button>}
      </div>}
    </article>;
    })}</div> : <p className="ros-candidate-jobs__empty">暂无关联岗位</p>}
  </section>;
}

const recycleRecordTypes = {
  candidate: { label: "简历", icon: FileText, purgeDescription: "简历及关联的应聘记录、面试和附件" },
  position: { label: "岗位", icon: BriefcaseBusiness, purgeDescription: "岗位及其中心/部门关联" },
  offer: { label: "录用通知书", icon: Mail, purgeDescription: "录用通知书及关联的背调记录" },
};

export function RecycleRestoreItem({ item, workspace, act, busy }: { item: RecruitmentRecycleItem; workspace: RecruitmentWorkspace; act: ActionFn; busy: string }) {
  const dialogs = useDialogs();
  const { label, icon: ItemIcon, purgeDescription } = recycleRecordTypes[item.entityType];
  const purge = async () => {
    if (!(await dialogs.confirm({ title: `彻底删除“${item.title}”？`, description: `这会永久清除${purgeDescription}，且无法恢复。`, confirmLabel: "彻底删除", tone: "danger" }))) return;
    await act("purge_recycle_item", { id: item.id, confirmed: true }, `${label}已彻底删除。`);
  };
  return <article className="ros-recycle-item"><span className="ros-recycle-item-icon" aria-hidden="true"><ItemIcon size={20} strokeWidth={1.8}/></span><div className="ros-recycle-item-copy"><b>{item.title}</b>{item.detail && <small>{item.detail}</small>}<small>{item.deletedBy} · {dateLabel(item.deletedAt)}</small></div><div className="ros-recycle-actions"><Button icon={<RotateCcw size={16} strokeWidth={1.8}/>} disabled={workspace.readOnly || Boolean(busy)} onClick={() => void act("restore_recycle_item", { id: item.id }, `${label}已恢复。`)} type="button">恢复</Button><Menu portal side="top" actionId={`recycle-${item.id}`} className="ros-action-menu ros-recycle-menu" label={`${item.title}更多操作`} triggerContent={<><Ellipsis size={16} strokeWidth={1.8}/><span>更多操作</span></>}><MenuItem actionId="purge-item" disabled={workspace.readOnly || Boolean(busy)} onSelect={() => void purge()} tone="danger">彻底删除 {item.title}</MenuItem></Menu></div></article>;
}

function RecycleEmpty({ title }: { title: string }) {
  return <div className="ros-recycle-empty" role="status"><Trash2 size={24} strokeWidth={1.5} aria-hidden="true"/><span>{title}</span></div>;
}

export function ResumeRecycleBin({ workspace, selectedId: routeSelectedId, onSelect, act, busy, drawerClose, open = true, onExitComplete }: {
  workspace: RecruitmentWorkspace;
  selectedId?: string;
  onSelect?: (id: string, source?: HTMLElement) => void;
  act: ActionFn;
  busy: string;
  drawerClose?: () => void;
  open?: boolean;
  onExitComplete?: () => void;
}) {
  const dialogs = useDialogs();
  const [category, setCategory] = useState<"all" | RecruitmentRecycleItem["entityType"]>("all");
  const [section, setSection] = useState("deleted");
  const [processQuery, setProcessQuery] = useState("");
  const [processStage, setProcessStage] = useState<"all" | "rejected" | "withdrawn">("all");
  const [localSelectedId, setLocalSelectedId] = useState("");
  const selectedId = routeSelectedId ?? localSelectedId;
  const selectArchive = onSelect ?? setLocalSelectedId;
  const archives = workspace.candidateArchives.filter((item) => item.archiveType === "resume_recycle" && item.status === "active");
  const deletedCandidates = workspace.recycleItems.filter((item) => item.entityType === "candidate" && item.status === "active");
  const deletedPositions = workspace.recycleItems.filter((item) => item.entityType === "position" && item.status === "active");
  const deletedOffers = workspace.recycleItems.filter((item) => item.entityType === "offer" && item.status === "active");
  const purgeableItems = [...deletedCandidates, ...deletedPositions, ...deletedOffers];
  const [purgeSelection,setPurgeSelection] = useState<RecruitmentRecycleItem[] | null>(null);
  const purgeOfferCount = purgeSelection?.filter(item => item.entityType === "offer").length ?? 0;
  const [purgeText,setPurgeText] = useState("");
  const [purging,setPurging] = useState(false);
  const purgeLock = useRef(false);
  const closePurge = () => {if (!purgeLock.current) { setPurgeSelection(null); setPurgeText(""); }};
  const visibleItems = purgeableItems.filter(item => category === "all" || item.entityType === category);
  const filters = [
    { value: "all", label: "全部", icon: ListFilter, count: purgeableItems.length },
    { value: "candidate", ...recycleRecordTypes.candidate, count: deletedCandidates.length },
    { value: "position", ...recycleRecordTypes.position, count: deletedPositions.length },
    { value: "offer", ...recycleRecordTypes.offer, count: deletedOffers.length },
  ] as const;
  const rejectedCount = archives.filter(item => item.sourceStage === "rejected").length;
  const withdrawnCount = archives.length - rejectedCount;
  const normalizedProcessQuery = processQuery.trim().toLowerCase();
  const filteredArchives = archives.filter((archive) => {
    if (processStage === "rejected" && archive.sourceStage !== "rejected") return false;
    if (processStage === "withdrawn" && archive.sourceStage === "rejected") return false;
    if (!normalizedProcessQuery) return true;
    const item = workspace.applications.find(entry => entry.id === archive.applicationId);
    const person = workspace.candidates.find(entry => entry.id === archive.candidateId);
    const positionName = item ? applicationPositionName(workspace, item) : "";
    const haystack = [
      candidateName(workspace, archive.candidateId),
      positionName,
      person?.currentTitle ?? "",
      person?.phone ?? "",
      person?.email ?? "",
      person?.location ?? "",
    ].join(" ").toLowerCase();
    return haystack.includes(normalizedProcessQuery);
  });
  const selectedArchive = filteredArchives.find((item) => item.applicationId === selectedId) ?? filteredArchives[0] ?? null;
  const application = selectedArchive ? workspace.applications.find((item) => item.id === selectedArchive.applicationId) : null;
  const candidate = selectedArchive ? workspace.candidates.find((item) => item.id === selectedArchive.candidateId) : null;
  const formatCompactDate = (value?: string) => {
    if (!value) return "";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return dateLabel(value);
    return `${parsed.getFullYear()}/${parsed.getMonth() + 1}/${parsed.getDate()}`;
  };
  const visibleArchiveReason = selectedArchive?.reason && !/自动归入简历回收站/u.test(selectedArchive.reason)
    ? selectedArchive.reason.trim()
    : "";
  async function purgeAll() {
    if (workspace.readOnly || busy || purgeLock.current || !purgeSelection || purgeText.trim() !== "清空") return;
    purgeLock.current = true;
    setPurging(true);
    let successCount = 0;
    try {
      for (const item of purgeSelection) {
        if (await act("purge_recycle_item", {id:item.id, confirmed:true}, "")) successCount++;
      }
    } finally {
      if (successCount) dialogs.notify("已彻底删除 " + successCount + " 条招聘记录。", "success");
      const remaining = purgeSelection.length - successCount;
      if (remaining) dialogs.notify(remaining + " 条记录未能删除，请刷新后核对。", "error");
      purgeLock.current = false;
      setPurging(false);
      closePurge();
    }
  }
  const actions = section === "deleted" && !workspace.readOnly && purgeableItems.length > 0
    ? <Menu className="ros-action-menu ros-recycle-menu" label="更多回收站操作" portal align="end" triggerContent={<><Ellipsis size={16}/>更多操作</>}>
      <MenuItem disabled={Boolean(busy) || purging} onSelect={() => {setPurgeText("");setPurgeSelection(purgeableItems);}}>清空全部删除记录</MenuItem>
    </Menu>
    : undefined;
  const content = <section className="ros-page ros-library-page ros-recycle-page" data-motion-scope="recruitment-recycle">
    {!drawerClose && <SectionHeader className="ros-page-title" title="回收站" actions={actions}/>}
    <DialogPresence>{purgeSelection && <ModalShell open title={"彻底删除 " + purgeSelection.length + " 条招聘记录？"} className="rw-purge-dialog" onClose={closePurge} busy={purging}
      secondary={<Button disabled={purging} onClick={closePurge}>取消</Button>}
      primary={<Button variant="danger" loading={purging} disabled={Boolean(busy) || workspace.readOnly || purgeText.trim() !== "清空"} onClick={() => void purgeAll()}>彻底删除</Button>}>
      <p>本次包含简历 {purgeSelection.filter(item => item.entityType === "candidate").length} 条、岗位 {purgeSelection.filter(item => item.entityType === "position").length} 条{purgeOfferCount > 0 && `、录用通知书 ${purgeOfferCount} 条`}。删除后无法恢复。</p>
      <Field label="输入“清空”确认"><input value={purgeText} onChange={event => setPurgeText(event.target.value)} disabled={purging} autoComplete="off"/></Field>
    </ModalShell>}</DialogPresence>
    <Tabs className="ros-recycle-sections ui-tabs--underline" contentTransition={false} label="回收站分区" value={section} onValueChange={setSection}><Tab icon={<Trash2 size={16}/>} value="deleted">删除记录 · {purgeableItems.length}</Tab><Tab icon={<RotateCcw size={16}/>} value="process">流程回收 · {archives.length}</Tab></Tabs>
    {section === "deleted" && <section className="ros-recycle-records" data-motion-region="tab" aria-label="删除记录"><div className="ros-recycle-filters" role="group" aria-label="删除记录类型">{filters.map(({ value, label, icon: Icon, count }) => <Button icon={<Icon size={16} strokeWidth={1.8}/>} key={value} aria-pressed={category === value} onClick={() => setCategory(value)}><span>{label}</span><span className="ros-recycle-filter-count">{count}</span></Button>)}</div><div className="ros-recycle-flat">{visibleItems.map(item => <RecycleRestoreItem act={act} busy={busy} item={{...item, detail: [item.entityType === "position" ? [item.businessUnit, item.department].filter(Boolean).join(" / ") : item.jobGroup, item.detail].filter(Boolean).join(" · ")}} key={item.id} workspace={workspace}/>)}{visibleItems.length === 0 && <RecycleEmpty title={category === "all" ? "暂无删除记录" : `暂无已删除${recycleRecordTypes[category].label}`}/>}</div></section>}
    {section === "process" && <section className="ros-process-recycle" data-motion-region="tab" aria-label="流程回收简历">
      {archives.length > 0 ? <>
        <div className="ros-process-recycle__toolbar">
          <label className="ros-process-recycle__search ui-search-field">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="搜索流程回收简历"
              placeholder="搜索姓名、岗位或联系方式"
              value={processQuery}
              onChange={event => setProcessQuery(event.target.value)}
            />
          </label>
          <div className="ros-process-recycle__stage-filters" role="group" aria-label="按回收来源筛选">
            {([
              ["all", "全部", archives.length],
              ["rejected", "已淘汰", rejectedCount],
              ["withdrawn", "候选人退出", withdrawnCount],
            ] as const).map(([value, label, count]) => (
              <Button key={value} size="small" aria-pressed={processStage === value} onClick={() => setProcessStage(value)}>
                <span>{label}</span>
                <span className="ros-recycle-filter-count">{count}</span>
              </Button>
            ))}
          </div>
        </div>
        <div className="ros-process-recycle__split">
          <aside className="ros-process-recycle__list-pane" aria-label="回收简历名单">
            {filteredArchives.length > 0 ? (
              <div className="ros-process-recycle__list">
                {filteredArchives.map((archive) => {
                  const item = workspace.applications.find((entry) => entry.id === archive.applicationId);
                  const name = candidateName(workspace, archive.candidateId);
                  const active = selectedArchive?.applicationId === archive.applicationId;
                  const rejected = archive.sourceStage === "rejected";
                  return (
                    <CardButton
                      key={archive.id}
                      type="button"
                      className={active ? "ros-process-recycle__item is-active" : "ros-process-recycle__item"}
                      aria-pressed={active}
                      onClick={event => selectArchive(archive.applicationId, event.currentTarget)}
                    >
                      <div className="ros-process-recycle__item-top">
                        <span className="ros-process-recycle__item-person">
                          <PersonAvatar name={name} size="sm" />
                          <b>{name}</b>
                        </span>
                        <StatusTag status={rejected ? "danger" : "neutral"}>{rejected ? "已淘汰" : "候选人退出"}</StatusTag>
                      </div>
                      <div className="ros-process-recycle__item-meta">
                        <span>{item ? applicationPositionName(workspace, item) : "岗位待确认"}</span>
                        <time dateTime={archive.archivedAt}>{formatCompactDate(archive.archivedAt)}</time>
                      </div>
                    </CardButton>
                  );
                })}
              </div>
            ) : (
              <div className="ros-process-recycle__empty-filter">
                <p>没有匹配的回收简历</p>
                <Button size="small" variant="quiet" onClick={() => { setProcessQuery(""); setProcessStage("all"); }}>清除筛选</Button>
              </div>
            )}
          </aside>
          <section className="ros-process-recycle__detail" data-motion-region="detail" aria-label="回收简历详情">
            {selectedArchive && application && candidate ? <>
              <header className="ros-process-recycle__detail-head">
                <div className="ros-process-recycle__detail-identity">
                  <PersonAvatar name={candidate.name} size="md" />
                  <div>
                    <h3>{candidate.name}</h3>
                    <p>
                      <span>{applicationPositionName(workspace, application)}</span>
                      <StatusTag status={selectedArchive.sourceStage === "rejected" ? "danger" : "neutral"}>
                        {selectedArchive.sourceStage === "rejected" ? "已淘汰" : "候选人退出"}
                      </StatusTag>
                      <time dateTime={selectedArchive.archivedAt}>{formatCompactDate(selectedArchive.archivedAt)}</time>
                    </p>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="small"
                  icon={<RotateCcw size={14} />}
                  disabled={workspace.readOnly || Boolean(busy)}
                  onClick={() => void act("restore_recycled_application", { id: selectedArchive.id }, "候选人已复位到简历筛选阶段。")}
                >
                  复位到简历筛选
                </Button>
              </header>
              {visibleArchiveReason && <div className="ros-process-recycle__reason"><b>说明：</b><ReadableText text={visibleArchiveReason} /></div>}
              <dl className="ros-process-recycle__facts">
                <div><dt>当前职位</dt><dd>{candidate.currentTitle || "待确认"}</dd></div>
                <div><dt>联系方式</dt><dd>{candidate.email || candidate.phone || "待确认"}</dd></div>
                <div><dt>所在地</dt><dd>{candidate.location || "待确认"}</dd></div>
              </dl>
              <section className="ros-process-recycle__summary">
                <h4>候选人摘要</h4>
                <ReadableText text={candidate.summary || "暂无人工摘要"} />
              </section>
              <CandidateJobLinks workspace={workspace} candidate={candidate} />
            </> : <EmptyState title="暂无可查看的回收简历" detail="" />}
          </section>
        </div>
      </> : <RecycleEmpty title="暂无流程回收简历"/>}
    </section>}
  </section>;
  return drawerClose ? <Drawer open={open} size="wide" motion="smooth" ariaLabel="回收站" className="recruitment-os rw-recycle-drawer" onClose={drawerClose} onExitComplete={onExitComplete}
    closeOnEscape={!busy} closeOnBackdrop={!busy}>
    <OverlayHeader title="回收站" deepLinkHref="/recruitment?view=recycle" actions={actions} onClose={drawerClose} closeDisabled={Boolean(busy)}/>
    <OverlayBody>{content}</OverlayBody>
  </Drawer> : content;
}

function CandidateEditor({ workspace, item, act, busy, onCancel, onDirty, open = true, onExitComplete }: {
  workspace: RecruitmentWorkspace; item?: RecruitmentCandidate; act: ActionFn; busy: string;
  onCancel: () => void; onDirty: () => void; open?: boolean; onExitComplete?: () => void;
}) {
  const formId = useId();
  const title = item ? "编辑人才档案" : "新增人才档案";
  const disabled = workspace.readOnly || Boolean(busy);
  return <Drawer open={open} onExitComplete={onExitComplete} className="ros-library-drawer" ariaLabel={title} closeOnBackdrop={!busy} closeOnEscape={!busy} onClose={onCancel}>
    <OverlayHeader title={title} description={item?.name} onClose={onCancel} closeDisabled={Boolean(busy)}/>
    <OverlayBody><form id={formId} onChange={onDirty} onSubmit={event => {
      event.preventDefault();
      if (disabled) return;
      const form = new FormData(event.currentTarget);
      const fields = {
        name: formText(form, "name"), email: formText(form, "email"), phone: formText(form, "phone"), location: formText(form, "location"),
        currentTitle: formText(form, "currentTitle"), education: formText(form, "education"), school: formText(form, "school"), major: formText(form, "major"),
        skills: formText(form, "skills").split(/[,，、;；\n]+/).map(value => value.trim()).filter(Boolean),
        experienceYears: formText(form, "experienceYears") ? Number(formText(form, "experienceYears")) : null,
        source: formText(form, "source"), summary: formText(form, "summary"),
      };
      void act(item ? "update_candidate" : "create_candidate", item ? { id: item.id, version: item.version, ...fields } : fields, item ? "人才档案已更新。" : "人才档案已建立。");
    }}>
      <div className="ros-form-grid">
        <label><span>姓名 / 代号 *</span><input defaultValue={item?.name} disabled={disabled} name="name" required /></label>
        <label><span>当前职位</span><input defaultValue={item?.currentTitle} disabled={disabled} name="currentTitle" /></label>
        <label><span>邮箱</span><input defaultValue={item?.email} disabled={disabled} name="email" type="email" /></label>
        <label><span>联系电话</span><input defaultValue={item?.phone} disabled={disabled} name="phone" /></label>
        <label><span>所在地</span><input defaultValue={item?.location} disabled={disabled} name="location" /></label>
        <label><span>经验年限</span><input defaultValue={item?.experienceYears ?? ""} disabled={disabled} min="0" name="experienceYears" step="0.5" type="number" /></label>
        <label><span>最高学历</span><input defaultValue={item?.education} disabled={disabled} name="education" /></label>
        <label><span>毕业院校</span><input defaultValue={String(item?.profilePayload?.school || "")} disabled={disabled} name="school" /></label>
        <label><span>所学专业</span><input defaultValue={String(item?.profilePayload?.major || "")} disabled={disabled} name="major" /></label>
        <label className="wide"><span>专业技能 / 资格证书</span><input defaultValue={String(item?.profilePayload?.skills || "")} disabled={disabled} name="skills" /></label>
        <label><span>来源</span><input defaultValue={item?.source} disabled={disabled} name="source" /></label>
        <label className="wide"><span>工作履历摘要</span><textarea defaultValue={item?.summary} disabled={disabled} name="summary" rows={4} /></label>
      </div>
    </form></OverlayBody>
    <OverlayFooter secondary={<Button disabled={Boolean(busy)} onClick={onCancel}>取消</Button>}
      primary={<Button icon={<ClipboardCheck size={16}/>} variant="primary" disabled={workspace.readOnly} loading={Boolean(busy)} type="submit" form={formId}>{item ? "保存修正" : "建立人才"}</Button>}/>
  </Drawer>;
}

const stackedPositionDirectoryQuery = "(max-width: 1023px)";
function subscribePositionDirectory(notify: () => void) {
  const media = window.matchMedia?.(stackedPositionDirectoryQuery);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}
function stackedPositionDirectory() {
  return window.matchMedia?.(stackedPositionDirectoryQuery).matches ?? false;
}
const desktopPositionDirectory = () => false;

function JobLibrary({ organizationDirectory, workspace, selectedId, positionCreateLink, onCloseCreateLink, onSelect, onSelectApplication, act, busy }: {
  organizationDirectory: OrganizationDirectory; workspace: RecruitmentWorkspace; selectedId: string;
  positionCreateLink: { standardId?: string } | null; onCloseCreateLink: () => void;
  onSelect: (id: string, source?: HTMLElement) => void; onSelectApplication: (id: string) => void; act: ActionFn; busy: string;
}) {
  const dialogs = useDialogs();
  const [manualCreate, setManualCreate] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [importing, setImporting] = useState(false);
  const [positionView, setPositionView] = useState("positions");
  const stacked = useSyncExternalStore(subscribePositionDirectory, stackedPositionDirectory, desktopPositionDirectory);
  const editorBusy = importing ? "import_position" : busy;
  const closeCreation = () => { setManualCreate(false); onCloseCreateLink(); };
  const closeEditor = () => { closeCreation(); setEditingId(""); };
  const editorDraft = useLibraryDraftClose(editorBusy, closeEditor);
  const importInputRef = useRef<HTMLInputElement>(null);
  const selectedRecord = workspace.positions.find((item) => item.id === selectedId);
  const editingPosition = workspace.positions.find(item => item.id === editingId);
  const canMaintain = professionalRecruitmentAccess(workspace);
  const creating = canMaintain && (manualCreate || Boolean(positionCreateLink));
  const defaultBusinessUnit = organizationDirectory.centers.find((item) => item.status === "active")?.label || "集团通用";
  const defaultDepartment = organizationDirectory.departments.find((item) => item.status === "active" && organizationDirectory.centers.some((center) => center.id === item.centerId && center.label === defaultBusinessUnit))?.label || "集团通用";
  const defaultPosition = organizationDirectory.positions.find((item) => item.status === "active")?.label || "待识别岗位";
  const centers = new Map<string, Map<string, RecruitmentPosition[]>>();
  workspace.positions.forEach((position) => {
    const businessUnit = position.businessUnit || "待确认中心";
    const department = position.department || "待确认部门";
    const departments = centers.get(businessUnit) ?? new Map<string, RecruitmentPosition[]>();
    departments.set(department, [...(departments.get(department) ?? []), position]);
    centers.set(businessUnit, departments);
  });
  const orderedCenters = [...centers.entries()].sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
    .map(([name, departments]) => ({
      name,
      departments: [...departments.entries()].sort(([left], [right]) => left.localeCompare(right, "zh-CN"))
        .map(([name, positions]) => ({
          name,
          positions: [...positions].sort((left, right) => left.title.localeCompare(right.title, "zh-CN")),
        })),
    }));
  const inlineDirectory = positionView === "organization" && !stacked;
  const firstPosition = orderedCenters[0]?.departments[0]?.positions[0];
  const selected = selectedRecord ?? (inlineDirectory ? firstPosition : undefined);
  const showDetailDrawer = (positionView === "positions" || (positionView === "organization" && stacked))
    && selectedRecord && !creating && !editingPosition;
  const handoffRequisitions = workspace.requisitions.filter(item => item.talentMapHandoff);
  const activity = useMemo(() => positionActivity(workspace, activeRecruitmentApplications(workspace)), [workspace]);
  const active = activity.filter(row => row.position.status === "active");
  const keyCount = workspace.positions.filter(position => position.isKeyPosition).length;
  const vacancies = active.reduce((sum,row) => sum + row.position.availableHeadcount, 0);
  const dated = active.flatMap(row => row.openDays === null ? [] : [row.openDays]);
  const meanDays = dated.length ? Math.round(dated.reduce((sum,days) => sum + days, 0) / dated.length) : null;
  const importJob = async (file: File) => {
    if (workspace.readOnly || busy || importing) return;
    setImporting(true);
    try {
      let material;
      try {
        material = await extractProjectMaterial(file);
      } catch {
        dialogs.notify("无法读取岗位附件，请上传 PDF、DOCX、TXT 或 MD 文件。", "error");
        return;
      }
      const created = await act("create_position", {
        title: defaultPosition,
        businessUnit: defaultBusinessUnit,
        department: defaultDepartment,
        authorizedHeadcount: 1,
        filledHeadcount: 0,
        summary: `由 ${file.name} 导入，等待人工确认。`,
        profilePayload: { narrative: material.content, sourceFileName: file.name },
        status: "paused",
      }, "岗位编制草稿已建立，请人工确认中心、部门与编制。");
      const id = created && typeof created === "object" ? String((created as { id?: string }).id || "") : "";
      if (id) {
        closeCreation();
        onSelect(id);
        editorDraft.reset(); setEditingId(id);
      }
    } finally {
      setImporting(false);
    }
  };
  const removePosition = async (position: RecruitmentPosition) => {
    if (!(await dialogs.confirm({
      title: `删除“${position.title}”？`,
      description: "删除后可在回收站恢复。",
      confirmLabel: "删除",
      tone: "danger",
    }))) return;
    await act("delete_position", { id: position.id }, "岗位已删除。");
  };
  const toggleKeyPosition = (position: RecruitmentPosition) => {
    void act("update_position", { id: position.id, version: position.version, isKeyPosition: !position.isKeyPosition },
      position.isKeyPosition ? "已取消关键岗位标星。" : "已标记为关键岗位。");
  };
  const profile = selected ? <PositionReadProfile key={selected.id} workspace={workspace} item={selected} act={act} busy={busy}
    onEdit={() => {editorDraft.reset(); setEditingId(selected.id);}} onDelete={() => void removePosition(selected)}
    onToggleKeyPosition={() => toggleKeyPosition(selected)} onSelectApplication={onSelectApplication}/> : null;
  return <section className="ros-page ros-library-page">
    <PageTitle code="01" title="岗位库" detail="" action={canMaintain ? <ActionBar className="ros-position-actions" label="岗位创建方式">
      <input accept=".pdf,.docx,.txt,.md" aria-label="导入岗位附件" disabled={workspace.readOnly || Boolean(busy) || importing} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importJob(file); }} ref={importInputRef} type="file" />
      <Button disabled={workspace.readOnly || Boolean(busy) || importing} icon={<FileUp size={17} strokeWidth={1.8} />} loading={importing} onClick={() => importInputRef.current?.click()} variant="secondary">AI 从附件导入岗位</Button>
      <Button disabled={workspace.readOnly || Boolean(busy) || importing} icon={<Plus size={17} strokeWidth={1.8} />} onClick={() => { onCloseCreateLink(); editorDraft.reset(); setManualCreate(true); }} variant="primary">新增岗位编制</Button>
    </ActionBar> : undefined} />
    <section className="rw-job-metrics" aria-label="岗位与编制概览">
      <article><span>岗位总数</span><b>{workspace.positions.length}</b><small>{keyCount} 个关键岗位 · {active.length} 个已启用</small></article>
      <article><span>当前可招聘空缺</span><b>{vacancies}</b></article>
      <article><span>待补人选岗位</span><b>{activity.filter(needsApplicants).length}</b></article>
      <article><span>平均在招天数</span><b>{meanDays ?? "—"}</b><small>{dated.length ? dated.length + " 个启用岗位已设开始时间" : "暂无可计算的在招天数"}</small></article>
    </section>
    <Tabs label="岗位展示形式" className="rw-position-view ui-tabs--underline" value={positionView} onValueChange={setPositionView}>
      <Tab value="positions">岗位清单</Tab><Tab value="organization">组织目录</Tab>
      <Tab value="talent-map">人才地图重点补位需求</Tab>
    </Tabs>
    {positionView === "positions" && <RecruitmentPositionTable rows={activity} people={workspace.people} selectedId={selectedId} onSelect={onSelect}
      canToggleKeyPosition={canMaintain && !workspace.readOnly} busy={Boolean(busy)} onToggleKeyPosition={toggleKeyPosition}/>}
    {positionView === "talent-map" && (handoffRequisitions.length ? <ul>
      {handoffRequisitions.map(item => <li key={item.id}>
        {item.positionId ? <Button variant="quiet" onClick={event => { setPositionView("positions"); onSelect(item.positionId, event.currentTarget); }}>{item.title}</Button> : <strong>{item.title}</strong>}
        <p>{[item.businessUnit, item.department, item.headcount + " 人", item.businessReason].filter(Boolean).join(" · ")}</p>
      </li>)}
    </ul> : <EmptyState title="暂无待跟进的补位需求" detail="" />)}
    {positionView === "organization" && (orderedCenters.length ? (
      <SplitPaneWorkspace className="ros-position-master-detail" sidebarWidth={312}
        sidebar={<section className="ros-position-directory" aria-label="岗位目录">
          <header className="ros-position-directory-heading">
            <h3>岗位目录</h3><span className="ui-tab__count">{workspace.positions.length}<span className="sr-only"> 个岗位</span></span>
          </header>
          <div className="ros-position-groups">
            {orderedCenters.map(center => {
              const centerPositions = center.departments.flatMap(department => department.positions);
              const centerVacancy = centerPositions.reduce((sum, position) => sum + position.availableHeadcount, 0);
              return <PositionGroupDisclosure key={center.name}
                label={<><b>{center.name}</b><small>{centerPositions.length} 岗 · {centerVacancy} 空缺</small></>}>
                {center.departments.map(department => (
                  <PositionGroupDisclosure key={department.name} level="department" label={<><b>{department.name}</b><small>{department.positions.length} 岗</small></>}>
                    <div className="ros-position-directory-rows">
                      {department.positions.map(position => (
                        <Button key={position.id} aria-pressed={position.id === selected?.id} className="ros-position-select"
                          icon={<BriefcaseBusiness size={16} aria-hidden="true" />} variant="quiet"
                          onClick={event => {
                            closeCreation();
                            if (position.id !== selectedRecord?.id) onSelect(position.id, event.currentTarget);
                          }}>
                          <span className="ros-position-directory-name">
                            <span className="ros-position-directory-title">
                              {position.isKeyPosition && <Star size={13} fill="currentColor" className="rw-key-star-mark" aria-hidden="true" />}
                              <b>{position.title}</b>
                            </span>
                            <StatusTag status={recruitmentStatusTone(position.status)}>{positionStatusLabels[position.status]}</StatusTag>
                          </span>
                          <small>核定 {position.authorizedHeadcount} · 在岗 {position.filledHeadcount} · 空缺 {position.availableHeadcount}{position.recruitmentStartDate ? ` · 始于 ${position.recruitmentStartDate}` : ""}</small>
                        </Button>
                      ))}
                    </div>
                  </PositionGroupDisclosure>
                ))}
              </PositionGroupDisclosure>;
            })}
          </div>
        </section>}
        detail={inlineDirectory && <section className="ros-detail-panel" aria-label="岗位资料" data-motion-region="detail">{profile}</section>}
      />
    ) : <EmptyState title="尚无岗位编制" detail="新增中心、部门、岗位和核定编制。" />)}
    <DialogPresence>{showDetailDrawer && <Drawer open size="wide" motion="smooth" ariaLabel="岗位详情" className="ros-library-drawer rw-position-drawer" onClose={() => onSelect("")}>
      <OverlayHeader title="岗位详情" onClose={() => onSelect("")}/>
      <OverlayBody>{profile}</OverlayBody>
    </Drawer>}</DialogPresence>
    <DialogPresence>{(creating || editingPosition) && <PositionEditor key={`${editorDraft.sessionKey}:${positionCreateLink?.standardId ?? ""}`}
      organizationDirectory={organizationDirectory} workspace={workspace} item={creating ? undefined : editingPosition} initialStandardId={positionCreateLink?.standardId}
      act={act} busy={editorBusy} onDirty={editorDraft.markDirty} onCancel={editorDraft.close} onSaved={(id) => { closeEditor(); onSelect(id); }} />}</DialogPresence>
  </section>;
}

function RecordMoreActions({ disabled, name, deleteLabel = "删除 " + name, iconOnly = false, onDelete }: { disabled: boolean; name: string; deleteLabel?: string; iconOnly?: boolean; onDelete: () => void }) {
  return <Menu portal side={iconOnly ? "bottom" : "top"} className={iconOnly ? "ros-talent-more" : "ros-action-menu"} label={`${name}更多操作`}
    triggerContent={<><Ellipsis aria-hidden="true" size={16}/>{!iconOnly && <span>更多</span>}</>}>
    <MenuItem disabled={disabled} onSelect={onDelete} tone="danger">{deleteLabel}</MenuItem>
  </Menu>;
}

function PositionReadProfile({ workspace, item, act, busy, onEdit, onDelete, onToggleKeyPosition, onSelectApplication }: {
  workspace: RecruitmentWorkspace; item: RecruitmentPosition; act: ActionFn; busy: string;
  onEdit: () => void; onDelete: () => void; onToggleKeyPosition: () => void; onSelectApplication: (id: string) => void;
}) {
  const [linking, setLinking] = useState(false);
  const linkDraft = useLibraryDraftClose(busy, () => setLinking(false));
  const applications = workspace.applications.filter(application => applicationPosition(workspace, application)?.id === item.id);
  const canMaintain = professionalRecruitmentAccess(workspace);
  const standard = isStandardPosition(item) ? item.qualificationStandard : undefined;
  return <section className="ros-library-position-profile">
    <SectionHeader headingLevel={3} title={item.title} description={[item.businessUnit, item.department].filter(Boolean).join(" / ")} actions={<div className="ros-profile-actions"><Button icon={<Pencil size={16} strokeWidth={1.8}/>}  disabled={!canMaintain || Boolean(busy)} onClick={onEdit}>编辑岗位</Button><RecordMoreActions disabled={!canMaintain || Boolean(busy)} name={item.title} onDelete={onDelete} /></div>}/>
    <div className="ros-library-status">
      <StatusTag status={recruitmentStatusTone(item.status)}>{positionStatusLabels[item.status]}</StatusTag>
      {item.status === "paused" && item.recruitmentClosedAt && <time dateTime={item.recruitmentClosedAt}>已于 {item.recruitmentClosedAt} 关闭</time>}
      {item.isKeyPosition && <StatusTag className="ros-position-key-label" status="warning"><Star size={13} fill="currentColor" aria-hidden="true" />关键岗位</StatusTag>}
      <PositionMatchBasis label={positionStandardLabel(item, workspace.availableRoleStandards)} />
      {canMaintain && !workspace.readOnly && <Button className={item.isKeyPosition ? "ros-position-key-toggle is-key" : "ros-position-key-toggle"} size="small" variant="quiet" icon={<Star size={14} fill={item.isKeyPosition ? "currentColor" : "none"} />} disabled={Boolean(busy)} onClick={onToggleKeyPosition}>
        {item.isKeyPosition ? "取消关键岗位" : "标星为关键岗位"}
      </Button>}
    </div>
    <section className="ros-position-capacity"><div><span>核定编制</span><b>{item.authorizedHeadcount}</b></div><div><span>在岗</span><b>{item.filledHeadcount}</b></div><div className={item.availableHeadcount > 0 ? "has-vacancy" : ""}><span>可招聘空缺</span><b>{item.availableHeadcount}</b></div><div className="ros-position-start-date"><span>招聘开始时间</span><b>{item.recruitmentStartDate || "未设置"}</b></div></section>
    <RoleStandardSummary standard={standard} collapsible />
    <div className="ros-library-narrative ros-position-summary-card">
      <h4>岗位使命与摘要</h4>
      {item.summary?.trim() || item.profile?.trim() ? <RecruitmentPositionDescription summary={item.summary} profile={item.profile} /> : <p className="ros-summary-empty">尚未填写岗位职责摘要</p>}
    </div>
    <section className="ros-position-candidates"><header><div><h4>关联候选人</h4><p>{applications.length} 条应聘申请</p></div><div className="ros-position-candidates__actions"><RecruitmentIntakeInvite positionId={item.id} positionTitle={item.title} disabled={Boolean(busy) || !canExecutePosition(workspace, item)} /><Button disabled={Boolean(busy) || !canExecutePosition(workspace, item)} onClick={() => {linkDraft.reset(); setLinking(true);}}>关联候选人</Button></div></header>
    </section>
    <DialogPresence>{linking && <CreateApplication open key={linkDraft.sessionKey} title="关联候选人" onDirty={linkDraft.markDirty} onOpenExisting={id => {setLinking(false);onSelectApplication(id);}} workspace={workspace} positionId={item.id} busy={busy} onCancel={linkDraft.close} act={async (action, payload, success) => {const value = await act(action, payload, success); if (value) setLinking(false); return value;}}/>}</DialogPresence>
  </section>;
}

function isStandardPosition(item: RecruitmentPosition) {
  return item.orgStandardUnbound !== 1 && Boolean(item.roleStandardId || item.qualificationStandard);
}

function positionStandardLabel(item?: RecruitmentPosition, available?: readonly AvailableRecruitmentRoleStandard[]) {
  if (!item || !isStandardPosition(item)) return "";
  const standard = available?.find(entry => entry.id === item.roleStandardId);
  const name = item.qualificationStandard?.title || standard?.position || item.title;
  const level = item.targetLevel || item.roleStandardVersion || item.qualificationStandard?.version || standard?.version;
  return [name, level].filter(Boolean).join(" · ");
}

function PositionMatchBasis({ label }: { label: string }) {
  return <StatusTag className="rw-position-match-basis" status={label ? "info" : "neutral"}>
    {label ? `对标标准：${label}` : "自建岗位 · 按自定义 JD 匹配"}
  </StatusTag>;
}

type PositionOrganization = { centerId: string; departmentId: string; title: string };

function PositionOrganizationFields({ centers, departments, disabled, value, onChange, standard }: {
  centers: OrganizationDirectory["centers"]; departments: OrganizationDirectory["departments"];
  disabled: boolean; value: PositionOrganization; onChange: (next: PositionOrganization) => void;
  standard?: Pick<RecruitmentPosition, "businessUnit" | "department" | "title">;
}) {
  if (standard) return <>
    <Field label="中心"><input readOnly value={standard.businessUnit} /></Field>
    <Field label="部门"><input readOnly value={standard.department} /></Field>
    <Field label="岗位名称"><input readOnly value={standard.title} /></Field>
  </>;
  return <>
    <Field label="中心" required><ChoiceSelect aria-label="中心" disabled={disabled} placeholder="请选择中心" value={value.centerId}
      options={[{ value: "", label: "请选择中心" }, ...centers.map(entry => ({ value: entry.id, label: entry.label }))]}
      onValueChange={next => onChange({ ...value, centerId: next, departmentId: "" })} /></Field>
    <Field label="部门" required><ChoiceSelect aria-label="部门" disabled={disabled || !value.centerId} placeholder="请选择部门" value={value.departmentId}
      options={[{ value: "", label: "请选择部门" }, ...departments.map(entry => ({ value: entry.id, label: entry.label }))]}
      onValueChange={next => onChange({ ...value, departmentId: next })} /></Field>
    <Field label="岗位名称" required><input disabled={disabled || !value.departmentId} value={value.title}
      onChange={event => onChange({ ...value, title: event.target.value })} placeholder="请输入岗位名称" /></Field>
  </>;
}

function PositionEditor({ organizationDirectory, workspace, item, initialStandardId, act, busy, onCancel, onSaved, onDirty, open = true, onExitComplete }: {
  organizationDirectory: OrganizationDirectory; workspace: RecruitmentWorkspace; item?: RecruitmentPosition; act: ActionFn; busy: string;
  initialStandardId?: string; onCancel: () => void; onSaved: (id: string) => void; onDirty: () => void; open?: boolean; onExitComplete?: () => void;
}) {
  const formId = useId();
  const standards = workspace.availableRoleStandards ?? [];
  const [mode, setMode] = useState<"standard" | "custom">(() =>
    (item ? isStandardPosition(item) : initialStandardId !== undefined || standards.length > 0) ? "standard" : "custom");
  const [standardId, setStandardId] = useState(() => initialStandardId ?? (item && isStandardPosition(item) ? item.roleStandardId || item.qualificationStandard?.id : "") ?? "");
  const [targetLevel, setTargetLevel] = useState(item?.targetLevel ?? "");
  const [isKeyPosition, setIsKeyPosition] = useState(Boolean(item?.isKeyPosition));
  const [defaultStartDate] = useState(() => item?.recruitmentStartDate ?? (item ? "" : beijingDate(Date.now())));
  const standard = standards.find(entry => entry.id === standardId);
  const level = standard?.levels.find(entry => entry.level === targetLevel) ?? standard?.levels[0];
  const standardFields = standard ? { businessUnit: standard.centerName, department: standard.departmentName, title: standard.position } : undefined;
  const centers = organizationDirectory.centers.filter(entry => entry.status === "active");
  const [organization, setOrganization] = useState<PositionOrganization>(() => {
    const centerId = centers.find(entry => entry.label === item?.businessUnit)?.id ?? "";
    const departmentId = organizationDirectory.departments.find(entry => entry.status === "active" && entry.centerId === centerId && entry.label === item?.department)?.id ?? "";
    return { centerId, departmentId, title: item?.title ?? "" };
  });
  const departments = organizationDirectory.departments.filter(entry => entry.status === "active" && entry.centerId === organization.centerId);
  const center = centers.find(entry => entry.id === organization.centerId);
  const department = departments.find(entry => entry.id === organization.departmentId);
  const effectiveBusinessUnit = center?.label || (organization.centerId ? "" : item?.businessUnit || "");
  const effectiveDepartment = department?.label || (organization.departmentId ? "" : item?.department || "");
  const title = item ? "编辑岗位" : "新增岗位编制";
  const editable = professionalRecruitmentAccess(workspace);
  const disabled = !editable || Boolean(busy);
  const available = item?.availableHeadcount ?? 0;
  const canSave = editable && (mode === "standard" ? Boolean(standard && level) : Boolean(effectiveBusinessUnit && effectiveDepartment && organization.title.trim()));
  const standardMissing = Boolean(standardId && !standard);
  return <Drawer open={open} onExitComplete={onExitComplete} className="ros-library-drawer rw-position-editor" ariaLabel={title} closeOnBackdrop={!busy} closeOnEscape={!busy} onClose={onCancel}>
    <OverlayHeader title={title} description={item?.title} onClose={onCancel} closeDisabled={Boolean(busy)} actions={<div className="ros-position-header-switches">
      {item && <Switch className="ros-position-enabled" checked={item.status === "active"} disabled={!editable || Boolean(busy) || item.status === "archived"} label="是否启用" onCheckedChange={checked => void act("update_position", { id: item.id, version: item.version, status: checked ? "active" : "paused", ...(checked && !item.recruitmentStartDate ? { recruitmentStartDate: beijingDate(Date.now()) } : {}) }, checked ? "岗位已启用。" : "岗位已停用。")} />}
      <Switch className="ros-position-key" checked={isKeyPosition} disabled={disabled} label="关键岗位" onCheckedChange={checked => { onDirty(); setIsKeyPosition(checked); }} />
    </div>}/>
    <OverlayBody>
    <Tabs className="rw-position-modes" contentTransition={false} label="岗位建立方式" value={mode}
      onValueChange={value => { setMode(value === "standard" ? "standard" : "custom"); onDirty(); }}>
      <Tab id={formId + "-standard"} controls={formId + "-mode"} disabled={disabled} value="standard">从任职资格标准导入</Tab>
      <Tab id={formId + "-custom"} controls={formId + "-mode"} disabled={disabled} value="custom">自建招聘岗位</Tab>
    </Tabs>
    {item && <section className="ros-position-capacity"><div><span>核定编制</span><b>{item.authorizedHeadcount}</b></div><div><span>在岗</span><b>{item.filledHeadcount}</b></div><div className={available > 0 ? "has-vacancy" : ""}><span>可招聘空缺</span><b>{available}</b></div><div className="ros-position-start-date"><span>招聘开始时间</span><b>{item.recruitmentStartDate || "未设置"}</b></div></section>}
    <form id={formId} onChange={onDirty} onSubmit={event => {
      event.preventDefault();
      if (disabled || !canSave) return;
      const form = new FormData(event.currentTarget);
      const binding = mode === "standard"
        ? { roleStandardMode: "standard", roleStandardId: standard?.id, targetLevel: level?.level }
        : { roleStandardMode: "custom" };
      const fields = {
        ...(mode === "standard" ? standardFields : { title: organization.title.trim(), businessUnit: effectiveBusinessUnit, department: effectiveDepartment }),
        authorizedHeadcount: Number(formText(form, "authorizedHeadcount")) || 1,
        filledHeadcount: Number(formText(form, "filledHeadcount")) || 0,
        recruitmentStartDate: formText(form, "recruitmentStartDate"),
        summary: formText(form, "summary"),
        isKeyPosition,
        ...binding,
      };
      void (async () => {
        const value = await act(item ? "update_position" : "create_position", item ? { id: item.id, version: item.version, ...fields } : { ...fields, status: "paused" }, item ? "岗位编制已更新。" : "岗位已建立，启用后可以安排面试。");
        const id = value && typeof value === "object" ? String((value as { id?: string }).id || "") : "";
        if (id) onSaved?.(id);
      })();
    }}>
      <div className="ros-form-grid rw-position-mode-fields" id={formId + "-mode"} role="tabpanel" aria-labelledby={formId + "-" + mode}>
        {mode === "standard" && (
          <Field className="wide" label="任职资格标准" required error={standardMissing ? "该任职资格标准未发布或不在当前可见范围" : undefined}
            helper={!standards.length ? "暂无可选的已发布标准，可以切换到自建招聘岗位。" : undefined}>
            <ChoiceSelect aria-label="任职资格标准" disabled={disabled} placeholder="请选择已发布的标准" value={standard?.id ?? ""}
              options={[{ value: "", label: "请选择已发布的标准" }, ...standards.map(entry => ({ value: entry.id, label: `${entry.position} · ${entry.centerName} / ${entry.departmentName} · ${entry.version}` }))]}
              onValueChange={next => { onDirty(); setStandardId(next); setTargetLevel(""); }} />
          </Field>
        )}
        {(mode === "custom" || standardFields) && <PositionOrganizationFields centers={centers} departments={departments}
          disabled={disabled} value={organization} onChange={next => { onDirty(); setOrganization(next); }} standard={mode === "standard" ? standardFields : undefined} />}
        {mode === "standard" && standard && <>
            <Field label="目标技能级别" required>
              <ChoiceSelect aria-label="目标技能级别" disabled={disabled} value={level?.level ?? ""}
                options={standard.levels.map(entry => ({ value: entry.level, label: entry.level }))}
                onValueChange={next => { onDirty(); setTargetLevel(next); }} />
            </Field>
            {level && <PositionLevelPreview level={level} />}
        </>}
      </div>
      <div className="ros-form-grid rw-position-details">
        <Field label="核定编制" required><input defaultValue={item?.authorizedHeadcount ?? 1} disabled={disabled} min={Math.max(1, item?.filledHeadcount ?? 0)} name="authorizedHeadcount" required type="number" /></Field>
        <Field label="在岗人数" required><input defaultValue={item?.filledHeadcount ?? 0} disabled={disabled} min="0" name="filledHeadcount" required type="number" /></Field>
        {item && <Field label="剩余空缺"><input disabled value={item.availableHeadcount} /></Field>}
        <Field label="招聘开始时间">
          <DateInput defaultValue={defaultStartDate} disabled={disabled} name="recruitmentStartDate" type="date" />
        </Field>
        <Field className="wide" label="岗位使命与摘要"><textarea defaultValue={item?.summary} disabled={disabled} name="summary" rows={4} /></Field>
      </div>
    </form>
    </OverlayBody>
    <OverlayFooter secondary={<Button disabled={Boolean(busy)} onClick={onCancel}>取消</Button>}
      primary={<Button icon={<Save size={16}/>} variant="primary" disabled={!canSave} loading={Boolean(busy)} type="submit" form={formId}>保存</Button>}/>
  </Drawer>;
}

function PositionLevelPreview({ level }: { level: AvailableRecruitmentRoleStandard["levels"][number] }) {
  return <section className="rw-position-level wide" aria-label="职级要点预览">
    <header><h3>{level.level} 职级要点</h3><span>{level.requirementCount} 项要求</span></header>
    {level.summary && <p>{level.summary}</p>}
    {level.dimensions.length > 0 && <ul aria-label="能力维度">
      {level.dimensions.map(dimension => <li key={dimension}><StatusTag status="info">{dimension}</StatusTag></li>)}
    </ul>}
  </section>;
}

function DocumentPanel({ workspace, ownerType, ownerId, act, upload, busy, label = "附件与结构化提取", compact = false, canUpload = true }: { workspace: RecruitmentWorkspace; ownerType: RecruitmentDocument["ownerType"]; ownerId: string; act: ActionFn; upload: UploadFn; busy: string; label?: string; compact?: boolean; canUpload?: boolean }) {
  const documents = workspace.documents.filter((item) => item.ownerType === ownerType && item.ownerId === ownerId);
  return <section className="ros-documents">{(label || canUpload) && <header>{label && <h4>{label}</h4>}{canUpload && <label className={workspace.readOnly ? "disabled" : ""}><Upload aria-hidden="true" size={17} strokeWidth={1.8} />上传附件<input accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv" disabled={workspace.readOnly || Boolean(busy)} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(ownerType, ownerId, file); event.target.value = ""; }} type="file" /></label>}</header>}{documents.length ? <div>{documents.map((item) => <DocumentCard key={item.id} workspace={workspace} item={item} act={act} busy={busy} />)}</div> : compact ? <p className="ros-interview-empty-attachments">暂无附件</p> : <EmptyState title="暂无附件" detail="支持上传岗位材料、简历或面试逐字稿。" />}</section>;
}

const documentFieldLabels: Record<string, string> = {
  name: "姓名", email: "邮箱", phone: "联系电话", currentTitle: "当前职位", education: "最高学历",
  experienceYears: "工作年限", location: "所在地", school: "毕业院校", major: "所学专业",
  skills: "技能与资格", summary: "工作履历摘要", careerSummary: "工作履历摘要", workHistory: "工作经历",
  educationHistory: "教育经历", certifications: "资格证书", title: "岗位名称", department: "部门", businessUnit: "中心",
};

function documentStatusLabel(status:RecruitmentDocument["status"]) {
  return ({uploaded:"已上传",extracting:"提取中",extracted:"已提取",needs_review:"待人工确认",confirmed:"已确认",failed:"处理失败"})[status] || status;
}

function documentFieldValue(value:unknown):React.ReactNode {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) {
    if (value.every(item=>typeof item!=="object"))return value.map(String).join("、") || "—";
    return <ul className="ros-field-values">{value.map((entry,index)=><li key={index}>{documentFieldValue(entry)}</li>)}</ul>;
  }
  if (typeof value==="object") {
    const labels:Record<string,string>={organization:"单位",company:"公司",institution:"院校",role:"职务",period:"时间",startDate:"开始日期",endDate:"结束日期",responsibilities:"职责",achievements:"成果",degree:"学历",description:"说明"};
    return <dl className="ros-field-object">{Object.entries(value).map(([key,entry])=><div key={key}><dt>{documentFieldLabels[key] || labels[key] || key}</dt><dd>{documentFieldValue(entry)}</dd></div>)}</dl>;
  }
  return String(value);
}

function DocumentCard({workspace,item,act,busy,review=false,onNext,drafts}:{workspace:RecruitmentWorkspace;item:RecruitmentDocument;act:ActionFn;busy:string;review?:boolean;onNext?:()=>void;drafts?:Map<string,DocumentTextDraft>}) {
  const dialogs=useDialogs(), submitting=useRef(false), editor=useRef<HTMLTextAreaElement>(null);
  const draftKey=[typeof document==="undefined" ? "" : document.documentElement.dataset.forgeAccountGroup,workspace.username,workspace.accountRole,item.id].join("|");
  const [draft,setDraft]=useState<DocumentTextDraft | undefined>(()=>drafts?.get(draftKey));
  const [textOpen,setTextOpen]=useState(Boolean(draft));
  const [reviewDeletion,setReviewDeletion]=useState(false);
  const deletionCancel=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(reviewDeletion)deletionCancel.current?.focus();},[reviewDeletion]);
  const editText=(value:DocumentTextDraft | undefined)=>{
    setDraft(value);
    if(value)drafts?.set(draftKey,value); else drafts?.delete(draftKey);
  };
  const isPhoto=["image/png","image/jpeg","image/webp"].includes(item.mimeType);
  const isTranscript=item.ownerType==="interview", confirmed=item.status==="confirmed", hasText=Boolean(item.extractedText.trim());
  const ownerRound=item.ownerType==="interview" ? workspace.interviews.find(i=>i.id===item.ownerId):undefined;
  const ownerApplication=workspace.applications.find(a=>a.id===(item.ownerType==="application" ? item.ownerId : ownerRound?.applicationId));
  const readOnly=Boolean(workspace.readOnly || workspace.accountRole==="visitor" || workspace.accountRole==="department_manager"
    || (item.ownerType==="candidate" && !professionalRecruitmentAccess(workspace)) || (ownerApplication && !canScheduleApplication(workspace,ownerApplication)));
  const disabled=readOnly || Boolean(busy);
  const suggestions=Object.entries(item.suggestions || {}), stored=Object.entries(item.confirmedFields || {});
  const fields=confirmed && stored.length ? stored : suggestions;
  const ext=item.fileName.split(".").pop()?.toUpperCase().slice(0,5) || "FILE";
  async function mutate(action:string,payload:Record<string,unknown>,notice:string) {
    if(submitting.current || disabled)return null;
    submitting.current=true;
    try {return await act(action,payload,notice);} finally {submitting.current=false;}
  }
  const confirm=()=>!draft && !confirmed && mutate("confirm_extraction",{documentId:item.id,confirmedFields:item.suggestions},"建议字段已由人工确认并写入正式档案。");
  const extract=()=>!draft && mutate("extract_document",{documentId:item.id},"已提取关键字段。");
  const hasConflict=Boolean(draft && draft.base!==item.extractedText);
  const finishEdit=()=>{editText(undefined);window.requestAnimationFrame(()=>editor.current?.focus({preventScroll:true}));};
  const saveText=async()=>{if(draft && !hasConflict && await mutate("update_document_text",{id:item.id,extractedText:draft.text},"附件证据文本修正已保存。"))finishEdit();};
  const remove=async()=>{
    if(review){setReviewDeletion(true);return;}
    if(await dialogs.confirm({title:`删除附件“${item.fileName}”？`,description:"删除后原文件将移除，已写入的档案字段不受影响。",confirmLabel:"删除附件",tone:"danger"}))await mutate("delete_document",{id:item.id},"附件已删除。");
  };
  const more=<Menu side="top" actionId="document-actions" className="ros-action-menu ros-document-menu" label="附件更多操作" triggerContent={<><Ellipsis aria-hidden="true" size={16}/>{!review && <span>更多操作</span>}</>}>
    {!isPhoto && <MenuItem actionId="save-document-text" disabled={disabled || !draft || hasConflict} onSelect={()=>void saveText()}>保存原文修正</MenuItem>}
    {!isPhoto && (confirmed || suggestions.length>0) && <MenuItem actionId="reextract-document" disabled={disabled || !hasText || Boolean(draft)} onSelect={()=>void extract()}>重新提取</MenuItem>}
    <MenuItem actionId="delete-document" disabled={disabled} onSelect={()=>void remove()} tone="danger">删除附件</MenuItem>
  </Menu>;
  const textEditor=!isPhoto && <details className="ros-evidence-text" open={textOpen} onToggle={event=>setTextOpen(event.currentTarget.open)}><summary>附件原文{draft && <small>未保存</small>}</summary>
    <label><span>核对或修正提取文本</span><textarea ref={editor} value={readOnly ? item.extractedText : draft?.text ?? item.extractedText} onChange={event=>editText(event.target.value===item.extractedText ? undefined : {text:event.target.value,base:draft?.base ?? item.extractedText})} disabled={disabled} id={`document-text-${item.id}`} rows={5}/></label>
    {draft && !readOnly && <div className="ros-document-edit-actions">{hasConflict && <p role="status">原文已有新版本。请复制要保留的修改，恢复当前原文后再核对。</p>}<Button size="small" variant="quiet" disabled={disabled || hasConflict} onClick={()=>void saveText()} icon={<Save size={15}/>}>保存原文修正</Button><Button size="small" variant="quiet" disabled={disabled} onClick={finishEdit}>{hasConflict?"恢复当前原文":"撤销修改"}</Button></div>}
  </details>;
  const fieldTitle=confirmed && stored.length ? "已确认字段" : suggestions.length ? "AI 提取的关键字段" : "字段核对";
  const records=fields.length>0 ? <dl className="ros-review-fieldlist">{fields.map(([key,value])=><div key={key}><dt>{documentFieldLabels[key] || key}</dt><dd>{documentFieldValue(value)}</dd></div>)}</dl> : null;
  const emptyText = isPhoto ? "照片附件无可核对字段。" : confirmed ? "这份附件已确认。" : item.status==="extracting" ? "正在提取关键字段。" : isTranscript ? (hasText ? "逐字稿文字已识别。":"逐字稿尚无可读文字。") : hasText ? "原文已识别，等待提取关键字段。" : "附件尚无可读文字。";
  const canExtract=!confirmed && !isPhoto && !isTranscript && !suggestions.length;
  const primary=!confirmed && !isPhoto && suggestions.length ? <Button variant={review?"primary":"secondary"} loading={busy==="confirm_extraction"} disabled={disabled || Boolean(draft)} icon={<Check size={16}/>} onClick={()=>void confirm()}>确认写入档案</Button>
    : canExtract ? <Button className="ros-ai-action" variant={review && hasText?"primary":"secondary"} disabled={disabled || !hasText || Boolean(draft) || item.status==="extracting"} icon={<FileUp size={16}/>} onClick={()=>void extract()}>{hasText ? "提取关键字段" : "请先补充附件原文"}</Button> : null;
  if (review) return <section className="ros-review-panel" aria-label="字段核对">
    <header><h3><ClipboardCheck aria-hidden="true" size={18}/>{fieldTitle}</h3>{fields.length>0 && <span>{fields.length} 项</span>}</header>
    {item.errorMessage && <p className="document-error" role="status">{item.errorMessage}</p>}
    {records || <p className="ros-review-empty">{emptyText}</p>}
    {textEditor}
    {reviewDeletion ? <div className="ros-document-delete-check" role="group" aria-label="确认删除附件"><p>确认删除“{item.fileName}”？</p><Button ref={deletionCancel} variant="quiet" disabled={disabled} onClick={()=>setReviewDeletion(false)}>取消</Button><Button variant="danger" disabled={disabled} onClick={async()=>{if(await mutate("delete_document",{id:item.id},"附件已删除。")){editText(undefined);onNext?.();}}}>确认删除附件</Button></div>
      : <footer><div>{primary}{onNext && <Button size="medium" aria-label="处理下一份待确认附件" variant={confirmed?"primary":"quiet"} disabled={Boolean(busy)} onClick={onNext}>{confirmed?"处理下一份待确认附件":"下一份"}<ChevronRight aria-hidden="true" size={15}/></Button>}</div>{more}</footer>}
  </section>;
  return <details className="ros-document" open={item.status==="needs_review" || item.status==="failed"}>
    <summary><span className="ros-document-kind">{ext}</span><div><b>{item.fileName}</b><span className="ros-document-meta"><small>{fileSize(item.size)}</small><StatusTag status={recruitmentStatusTone(item.status)}>{documentStatusLabel(item.status)}</StatusTag></span></div><small>{dateLabel(item.updatedAt)}</small></summary>
    <div className="ros-document-body">{item.errorMessage && <p className="document-error">{item.errorMessage}</p>}
      {!isPhoto && (records ? <section className="ros-document-fields"><header><b>{fieldTitle}</b><span>{fields.length} 项</span></header>{records}</section> : <p>{emptyText}</p>)}
      {textEditor}
      <ActionBar className="ros-document-actions" label={item.fileName+"附件操作"}>{primary}<ButtonLink variant="quiet" download={item.fileName} href={"/api/recruitment-os/files?id="+encodeURIComponent(item.id)} icon={<Download size={16}/>}>下载附件</ButtonLink>{more}</ActionBar>
    </div>
  </details>;
}

function AnalysisHistory({ workspace, analyses, act, busy, readOnly, paged = false, latestOnly = false }: { paged?:boolean; latestOnly?:boolean; workspace: RecruitmentWorkspace; analyses: RecruitmentAIAnalysis[]; act: ActionFn; busy: string; readOnly: boolean }) {
  const [report, setReport] = useState<RecruitmentAIAnalysis | null>(null);
  const sorted = paged ? analyses : [...analyses].sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt));
  const saved = latestOnly ? latestSavedAnalysisReport(sorted) : undefined;
  const newest = sorted[0];
  const newerTask = saved && newest?.id !== saved.id ? newest : undefined;
  const ordered = latestOnly ? (saved ? [saved] : sorted.slice(0, 1)) : sorted;
  return <>
    {ordered.length > 0 && <section className="ros-analysis">
      {(!paged || latestOnly) && <header><div><h4>分析报告</h4></div><small>{latestOnly ? (newerTask ? "上次报告" : saved ? "最新报告" : "最新任务") : `${ordered.length} 份`}</small></header>}
      {newerTask && <AnalysisRetryNotice item={newerTask} />}
      {ordered.map((item) => {
        const completed = hasSavedAnalysisReport(item);
        const emptyOutput = !completed && (analysisHasOutput(item) || item.status === "needs_review");
        const isMatch = item.analysisType === "application_match";
        const statusTone = emptyOutput ? "warning" : recruitmentStatusTone(item.status);
        const statusLabel = emptyOutput ? "未生成报告" : item.status === "running" ? analysisPhaseLabel(item.progressPhase) : {
          queued: "排队中", canceling: "正在取消", failed: "生成失败", cancelled: "已取消", needs_review: "待核对",
          completed: "已生成", reviewed: "已采纳", rejected: "已推翻", applied: "已应用", audited: "已留痕",
        }[item.status];
        return <article className={`ros-analysis-entry analysis-status-${item.status}`} key={item.id}>
          <ActionBar className="ros-analysis-entry-heading" surface="inline" leading={
            <div className="ros-analysis-id">
              <h5>{item.sourceKind === "recruitment_mail" ? "邮箱简历分析" : analysisTypeLabel(item.analysisType)}
                {item.positionTitle && ` · ${item.positionTitle}`}
              </h5>
              {item.analysisType === "candidate_profile" && <small>
                {item.sourceResume?.fileName && <span title={item.sourceResume.fileName}>{item.sourceResume.fileName}</span>}
                <time>{dateLabel(item.completedAt || item.createdAt)}</time>
              </small>}
            </div>
          }>
            {completed ? <>
              <Button icon={isMatch ? undefined : <FileText size={16} />} onClick={() => setReport(item)}>查看分析报告</Button>
              {isMatch && <Button icon={<Download size={16} />} onClick={() => {
                const application = workspace.applications.find(application => application.id === item.ownerId);
                downloadAssessmentHtml(item, {
                  candidateName: item.candidateSnapshot?.name || candidateName(workspace, application?.candidateId || (item.ownerType === "candidate" ? item.ownerId : "")),
                  positionTitle: item.positionTitle || (application ? applicationPositionName(workspace, application) : "岗位"),
                  interviewTitle: "简历筛选", generatedAt: item.completedAt || item.createdAt, assessmentKind: "match",
                });
              }}>导出 HTML</Button>}
            </> : <StatusTag status={statusTone}>{statusLabel}</StatusTag>}
          </ActionBar>
          {completed ? <>
            {paged && !latestOnly ? <>
              {item.status !== "completed" && <StatusTag status={statusTone}>{statusLabel}</StatusTag>}
              {item.conclusion && <p className="ros-analysis-conclusion">{item.conclusion}</p>}
            </> : <div className="ros-analysis-result-line"><StatusTag status={statusTone}>{statusLabel}</StatusTag><p className="ros-analysis-conclusion">{item.conclusion || "分析已完成"}</p></div>}
            {isMatch && <MatchRatingAssessment mode="brief" onOpenFullReport={() => setReport(item)} rating={item.matchRating} />}
            {item.risks?.length > 0 && <p className="ros-analysis-risks">待核实：{item.risks.slice(0, 2).join("；")}</p>}
          </> : emptyOutput ? <InlineNotice tone="warning">{item.errorMessage || "本次分析已结束，未生成报告正文。"}</InlineNotice>
            : <AnalysisRunState item={item} act={act} busy={busy} readOnly={readOnly} />}
        </article>;
      })}
    </section>}
    <AnalysisReportDialog report={report} workspace={workspace} onClose={() => setReport(null)} />
  </>;
}

function AnalysisRetryNotice({ item }: { item: RecruitmentAIAnalysis }) {
  const progress = item.status === "queued" ? "正在重新分析 · 排队中"
    : item.status === "running" ? analysisPhaseLabel(item.progressPhase, true)
    : item.status === "canceling" ? "正在取消重新分析" : "";
  if (progress) return <InlineNotice tone="info">{progress}</InlineNotice>;

  const message = item.status === "failed" ? "上次分析失败" : item.status === "cancelled" ? "上次分析已取消"
    : item.status === "rejected" ? "上次分析已推翻" : "上次分析未生成报告";
  return <InlineNotice tone={item.status === "failed" ? "error" : "warning"}>
    {message}{item.errorMessage && ` · ${item.errorMessage}`}
  </InlineNotice>;
}

function AnalysisReportDialog({ report, workspace, onClose }: { report: RecruitmentAIAnalysis | null; workspace: RecruitmentWorkspace; onClose: () => void }) {
  const swot = report?.swot;
  const item = report && swot && "weaknesses" in swot && Array.isArray(swot.weaknesses)
    ? { ...report, swot: { ...swot, gaps: mergeUniqueReportLines(swot.gaps, swot.weaknesses) } }
    : report;
  return <DialogPresence>{item && <ModalShell key={item.id} open title="分析报告" className="ros-report-dialog" onClose={onClose}>
    {item.analysisType === "candidate_profile" ? <><AnalysisTimeNodes item={item} /><ResumeExtractionReport item={item} /></>
      : <AnalysisOnePage item={item} workspace={workspace} />}
    {item.reviewNote && <section className="ros-report-review-note"><h4>历史人工复核</h4><p>{item.reviewNote}</p><small>{item.reviewedBy} · {dateLabel(item.reviewedAt)}</small></section>}
    {item.criteria?.length > 0 && <CriteriaMatrixSection criteria={item.criteria} />}
  </ModalShell>}</DialogPresence>;
}

function AnalysisRunState({ item, act, busy, readOnly }: { item: RecruitmentAIAnalysis; act: ActionFn; busy: string; readOnly: boolean }) {
  const active = item.status === "queued" || item.status === "running" || item.status === "canceling";
  const retryable = item.status === "failed" || item.status === "cancelled";
  const elapsed = analysisRecordedElapsed(item);
  return <section className={`ros-analysis-run ros-analysis-run-${item.status}`}>
    <div><span>任务状态</span><b>{item.status === "queued" ? "任务已入队，等待执行" : item.status === "running" ? analysisPhaseLabel(item.progressPhase) : item.status === "canceling" ? "正在取消任务" : item.status === "failed" ? "任务未完成" : item.status === "cancelled" ? "任务已取消" : item.status === "reviewed" ? "结果已采纳" : item.status === "rejected" ? "结果已推翻" : item.status === "applied" || item.status === "audited" ? "结果已应用" : "分析已完成"}</b><small>{active ? `已运行 ${durationLabel(elapsed)}` : item.errorMessage || `完成于 ${dateLabel(item.completedAt)}`}</small></div>
    {active && <progress max="100" value={Math.max(5, Math.min(99, item.progressPercent || 5))} />}
    <aside>{active && item.sourceKind!=="recruitment_mail" && <Button icon={<X size={16} strokeWidth={1.8}/>}  disabled={readOnly || Boolean(busy)} onClick={() => void act("cancel_analysis", { id: item.id }, "AI 分析已取消。")}>取消任务</Button>}{retryable && item.sourceKind!=="recruitment_mail" && <Button className="ros-ai-action" variant="secondary" disabled={readOnly || Boolean(busy)} onClick={() => void act("analyze", { analysisType: item.analysisType, subjectType: item.ownerType, subjectId: item.ownerId, ...(item.sourceDocumentId ? {documentId:item.sourceDocumentId}:{}), ...(item.applicationId ? {applicationId:item.applicationId}:{}), supersedesRunId: item.id }, "已重新提交 AI 分析。")}>重新运行</Button>}</aside>
  </section>;
}

function analysisStandardLabel(item: RecruitmentAIAnalysis, workspace: RecruitmentWorkspace) {
  const applicationId = item.applicationId || (item.ownerType === "application" ? item.ownerId
    : item.ownerType === "interview" ? workspace.interviews.find(interview => interview.id === item.ownerId)?.applicationId : undefined);
  const application = workspace.applications.find(entry => entry.id === applicationId);
  const requisitionId = item.ownerType === "requisition" ? item.ownerId
    : item.ownerType === "job" ? workspace.jobs.find(job => job.id === item.ownerId)?.requisitionId : undefined;
  const positionId = workspace.requisitions.find(entry => entry.id === requisitionId)?.positionId;
  const position = applicationPosition(workspace, application) ?? workspace.positions.find(entry => entry.id === positionId);
  const reference = item.roleStandardReference;
  const checklist = item.roleStandardChecklist ?? [];
  if (!reference && !checklist.length) return positionStandardLabel(position, workspace.availableRoleStandards);
  const levels = [...new Set(checklist.map(row => row.level).filter(Boolean))];
  const title = workspace.availableRoleStandards?.find(standard => standard.id === reference?.id)?.position
    || item.positionTitle || position?.title || "任职资格标准";
  return [title, levels.length === 1 ? levels[0] : reference?.version].filter(Boolean).join(" · ");
}

function exportAnalysisReportHtml(item: RecruitmentAIAnalysis, workspace: RecruitmentWorkspace) {
  const interview = item.ownerType === "interview"
    ? workspace.interviews.find(entry => entry.id === item.ownerId)
    : undefined;
  const applicationId = item.applicationId || interview?.applicationId || (item.ownerType === "application" ? item.ownerId : "");
  const application = workspace.applications.find(entry => entry.id === applicationId);
  const candidateId = application?.candidateId || (item.ownerType === "candidate" ? item.ownerId : "");
  const interviewReport = item.analysisType === "interview_transcript";
  downloadAssessmentHtml(item, {
    candidateName: item.candidateSnapshot?.name || candidateName(workspace, candidateId),
    positionTitle: item.positionTitle || (application ? applicationPositionName(workspace, application) : "岗位"),
    interviewTitle: interview?.roundName || item.candidateSnapshot?.interviewRound || (interviewReport ? "面试评估" : "简历筛选"),
    reportTitle: interviewReport ? (item.reportTitle || "候选人岗位面试评估报告") : "简历匹配度评估报告",
    generatedAt: item.completedAt || item.createdAt,
    assessmentKind: "match",
  });
}

function normalizeReportLine(value: string) {
  return value.trim().toLowerCase().replace(/：/gu, ":").replace(/[\s。，,；;、.!?！？"'“”‘’()（）[\]【】]/gu, "");
}

function mergeUniqueReportLines(...lists: Array<unknown[] | undefined>) {
  const keys: string[] = [];
  const merged: string[] = [];
  for (const list of lists) {
    for (const raw of assessmentList(list)) {
      const clean = raw.trim();
      const key = normalizeReportLine(clean);
      if (!key) continue;
      if (keys.some(existing => existing === key || (key.length >= 8 && existing.includes(key)))) continue;
      const superseded = keys.findIndex(existing => existing.length >= 8 && key.includes(existing));
      if (superseded >= 0) {
        keys[superseded] = key;
        merged[superseded] = clean;
      } else {
        keys.push(key);
        merged.push(clean);
      }
    }
  }
  return merged;
}

function judgmentTone(value: string): "positive" | "info" | "warning" | "danger" | "neutral" {
  const clean = value.trim();
  if (!clean) return "neutral";
  if (/不满足|未达标|未证明|缺失|明显不足|不符合/u.test(clean)) return "danger";
  if (/部分|基本|接近/u.test(clean)) return "info";
  if (/待核验|待确认|待补证|未知|需核实/u.test(clean)) return "warning";
  if (/满足|达标|符合|匹配|具备|通过/u.test(clean)) return "positive";
  return "neutral";
}

function confidenceDisplay(raw: string): { label: string; level: 3 | 2 | 1 | 0; tone: "positive" | "warning" | "muted" } {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "high" || normalized === "高") return { label: "高", level: 3, tone: "positive" };
  if (normalized === "medium" || normalized === "med" || normalized === "中") return { label: "中", level: 2, tone: "warning" };
  if (normalized === "low" || normalized === "低") return { label: "低", level: 1, tone: "muted" };
  return { label: raw.trim() || "—", level: 0, tone: "muted" };
}

function RoleStandardChecklistSection({ rows }: { rows: NonNullable<RecruitmentAIAnalysis["roleStandardChecklist"]> }) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [showChecklist, setShowChecklist] = useState(false);
  const checklistId = useId();
  const { headline, note, levels, missingCapabilities } = useMemo(() => qualificationLevelEstimate(rows), [rows]);
  const groups = useMemo(() => {
    const counts = new Map<string, { label: string; count: number; tone: ReturnType<typeof judgmentTone> }>();
    for (const row of rows) {
      const label = (row.status || "待核验").trim();
      const prev = counts.get(label);
      if (prev) prev.count += 1;
      else counts.set(label, { label, count: 1, tone: judgmentTone(label) });
    }
    return [...counts.values()];
  }, [rows]);
  const visibleRows = statusFilter === "all" ? rows : rows.filter(row => (row.status || "待核验").trim() === statusFilter);

  return <section className="ros-std-checklist">
    <header className="ros-std-checklist__head">
      <div className="ros-std-checklist__title">
        <h4>任职资格等级初步评估</h4>
        <div className="ros-std-checklist__summary">
          <span className="ros-summary-pill is-neutral">共 {rows.length} 项</span>
          {groups.map(group => (
            <span className={`ros-summary-pill is-${group.tone}`} key={group.label}>
              {group.label} {group.count}
            </span>
          ))}
        </div>
      </div>
      <Button onClick={() => setShowChecklist(current => !current)} size="small" variant="secondary"
        aria-expanded={showChecklist} aria-controls={checklistId}>
        {showChecklist ? "收起逐条对照" : `查看全部 ${rows.length} 项逐条对照`}
      </Button>
    </header>
    <div className="ros-std-checklist__estimate">
      <h5>{headline}</h5>
      <p>{note}</p>
    </div>
    {levels.length > 0 && <ul className="ros-std-checklist__levels" aria-label="各等级达标进度">
      {levels.map(level => (
        <li key={level.level} className="ros-std-checklist__level">
          <span className="ros-std-level">{level.level}</span>
          <div className="ros-std-checklist__bar" aria-hidden="true">
            <span style={{ width: `${level.metRate * 100}%` }} />
          </div>
          <span className="ros-std-checklist__level-counts">
            <strong>{level.met}/{level.total} 达标</strong> · {level.pending} 待核验
            {level.partial > 0 && ` · ${level.partial} 部分达标`}
            {level.gap > 0 && ` · ${level.gap} 未达标`}
          </span>
        </li>
      ))}
    </ul>}
    {missingCapabilities.length > 0 && <section className="ros-std-checklist__capabilities">
      <h5>缺少 / 待核验关键能力</h5>
      <ul>
        {missingCapabilities.slice(0, 8).map(({ level, name, status, brief }, index) => (
          <li className={`ros-summary-pill is-${judgmentTone(status)}`} key={`${level}-${name}-${index}`} title={brief || undefined}>
            {level && <b>{level}</b>}<span>{name}</span><small>{status}</small>
          </li>
        ))}
      </ul>
    </section>}
    <div id={checklistId} className="ros-std-checklist__details" hidden={!showChecklist}>
      {groups.length > 1 && (
        <div className="ros-std-checklist__filters" role="group" aria-label="按状态筛选标准项">
          <Button onClick={() => setStatusFilter("all")} size="small" aria-pressed={statusFilter === "all"} variant={statusFilter === "all" ? "secondary" : "quiet"}>
            全部 ({rows.length})
          </Button>
          {groups.map(group => (
            <Button key={group.label} onClick={() => setStatusFilter(group.label)} size="small"
              aria-pressed={statusFilter === group.label} variant={statusFilter === group.label ? "secondary" : "quiet"}>
              {group.label} ({group.count})
            </Button>
          ))}
        </div>
      )}
      <ul className="ros-std-checklist__grid">
        {visibleRows.map(row => {
          const statusText = (row.status || "待核验").trim();
          const tone = judgmentTone(statusText);
          return <li className={`ros-std-item is-${tone}`} key={row.ref}>
            <div className="ros-std-item__top">
              <div className="ros-std-item__name">
                {row.level && <span className="ros-std-level">{row.level}</span>}
                <strong>{row.name}</strong>
              </div>
              <span className={`ros-judge-pill is-${tone}`}>{statusText}</span>
            </div>
            {row.candidateEvidence && (
              <p className="ros-std-item__evidence">
                <span>候选人证据</span>
                {row.candidateEvidence}
              </p>
            )}
            {(row.requirement || row.expectedEvidence) && (
              <details className="ros-std-item__more">
                <summary>查看标准要求{row.expectedEvidence ? "与核验材料" : ""}</summary>
                <div>
                  {row.requirement && <p><b>标准要求</b>{row.requirement}</p>}
                  {row.expectedEvidence && <p><b>核验材料</b>{row.expectedEvidence}</p>}
                </div>
              </details>
            )}
          </li>;
        })}
      </ul>
    </div>
  </section>;
}

function CriteriaMatrixSection({ criteria }: { criteria: RecruitmentAIAnalysis["criteria"] }) {
  const counts = useMemo(() => {
    const map = new Map<string, { label: string; count: number; tone: ReturnType<typeof judgmentTone> }>();
    for (const row of criteria) {
      const label = (row.judgment || "待核验").trim();
      const prev = map.get(label);
      if (prev) prev.count += 1;
      else map.set(label, { label, count: 1, tone: judgmentTone(label) });
    }
    return [...map.values()];
  }, [criteria]);

  return <section className="ros-criteria-section">
    <header className="ros-criteria-section__head">
      <div>
        <h4>岗位要求逐项核验</h4>
        <p>共对照 {criteria.length} 项关键岗位要求</p>
      </div>
      <div className="ros-std-checklist__summary">
        {counts.map(entry => (
          <span className={`ros-summary-pill is-${entry.tone}`} key={entry.label}>
            {entry.label} {entry.count}
          </span>
        ))}
      </div>
    </header>
    <div className="ros-criteria-table" role="table" aria-label="岗位要求逐项核验">
      <div className="ros-criteria-table__head" role="row">
        <span role="columnheader">判断维度</span>
        <span role="columnheader">判断</span>
        <span role="columnheader">证据</span>
        <span role="columnheader">置信度</span>
      </div>
      {criteria.map((row, index) => {
        const jText = (row.judgment || "待核验").trim();
        const jTone = judgmentTone(jText);
        const conf = confidenceDisplay(row.confidence || "");
        return <div className="ros-criteria-table__row" key={index} role="row">
          <div className="ros-criteria-table__dim" role="cell">{row.criterion}</div>
          <div className="ros-criteria-table__judge" role="cell">
            <span className={`ros-judge-pill is-${jTone}`}>{jText}</span>
          </div>
          <div className="ros-criteria-table__evidence" role="cell">{row.evidence || "暂无明确证据"}</div>
          <div className="ros-criteria-table__conf" role="cell">
            <span className={`ros-conf-badge is-${conf.tone}`}>
              {conf.level > 0 && (
                <i className="ros-conf-dots" aria-hidden="true">
                  <em className={conf.level >= 1 ? "on" : undefined} />
                  <em className={conf.level >= 2 ? "on" : undefined} />
                  <em className={conf.level >= 3 ? "on" : undefined} />
                </i>
              )}
              {conf.label}
            </span>
          </div>
        </div>;
      })}
    </div>
  </section>;
}

function AnalysisOnePage({ item, workspace }: { item: RecruitmentAIAnalysis; workspace: RecruitmentWorkspace }) {
  const standardLabel = (item.analysisType === "application_match" || item.analysisType === "interview_transcript")
    ? analysisStandardLabel(item, workspace)
    : "";
  return <>
    <AnalysisOnePageContent
      item={item}
      onExportHtml={() => exportAnalysisReportHtml(item, workspace)}
      standardLabel={standardLabel}
    />
    {item.roleStandardChecklist?.length ? <RoleStandardChecklistSection rows={item.roleStandardChecklist} /> : null}
  </>;
}

function AnalysisTimeNodes({ item }: { item: RecruitmentAIAnalysis }) {
  const experience = item.experienceCalculation;
  return <><section className="ros-analysis-time"><span><b>材料快照时间</b>{dateLabel(item.snapshotAt || item.startedAt || item.createdAt)}</span><span><b>分析开始</b>{dateLabel(item.startedAt || item.createdAt)}</span><span><b>分析完成</b>{dateLabel(item.completedAt)}</span><span><b>实际耗时</b>{durationLabel(item.durationMs)}</span></section>{experience && <section className="ros-experience-clock"><header><h4>候选人经验年限计算</h4><strong>{experience.totalYears === null || experience.totalYears === undefined ? "待人工确认" : `${experience.totalYears} 年`}</strong></header><p>计算截止：{dateLabel(experience.asOf)} · 共 {experience.totalMonths ?? 0} 个不重复任职月{experience.confidence ? ` · 可信度 ${experience.confidence}` : ""}</p>{experience.excludedPeriods?.length ? <details><summary>查看未计入或待核验经历</summary><ul>{experience.excludedPeriods.map((period, index) => <li key={index}>{period.label || "未命名经历"}：{period.reason || "待核验"}</li>)}</ul></details> : null}</section>}</>;
}

function AnalysisOnePageContent({
  item,
  onExportHtml,
  standardLabel,
}: {
  item: RecruitmentAIAnalysis;
  onExportHtml?: () => void;
  standardLabel?: string;
}) {
  const swot = item.swot || { strengths: [], gaps: [], opportunities: [], threats: [] };
  const companyContext = item.companyContextAssessment;
  const snapshot = item.candidateSnapshot || {};
  const interviewReport = item.analysisType === "interview_transcript";
  const rating = item.matchRating?.version === "five-star-v1" ? item.matchRating : undefined;
  const legacyScore = !rating && ((item.overallScore !== null && item.overallScore !== undefined) || item.matchScore !== null);
  const overallNumeric = rating && typeof rating.overallStars === "number" && Number.isFinite(rating.overallStars) && rating.overallStars >= 1 && rating.overallStars <= 5
    ? rating.overallStars
    : null;
  const mergedStrengths = mergeUniqueReportLines(swot.strengths, item.strengths);
  const mergedGaps = mergeUniqueReportLines(swot.gaps, item.gaps);
  const mergedOpportunities = mergeUniqueReportLines(swot.opportunities);
  const mergedThreats = mergeUniqueReportLines(swot.threats, item.risks);
  const highlights = mergeUniqueReportLines(item.projectHighlights);
  return <section className={`ros-onepage ros-onepage--visual ${interviewReport ? "ros-interview-report" : ""}`}>
    <header className="ros-onepage-hero">
      <div className="ros-onepage-hero__top">
        <div className="ros-onepage-hero__eyebrow">
          <span className="ros-hero-kind">
            <i aria-hidden="true" />
            {interviewReport ? "面试综合评估报告" : "岗位匹配评估报告"}
          </span>
          {standardLabel && <span className="ros-hero-standard">对标标准 · {standardLabel}</span>}
        </div>
        <div className="ros-onepage-hero__actions ros-print">
          {onExportHtml && <Button icon={<Download size={15} />} onClick={onExportHtml} size="small" type="button" variant="primary">导出 HTML 报告</Button>}
          <Button icon={<Printer size={15} />} onClick={() => window.print()} size="small" type="button" variant="secondary">打印 / 保存 PDF</Button>
        </div>
      </div>
      <div className="ros-onepage-hero__main">
        <div className="ros-onepage-hero__copy">
          <h3>{interviewReport ? item.reportTitle || "候选人岗位面试评估报告" : item.conclusion || "候选人决策辅助一图流"}</h3>
          <ReadableText text={item.summary || "本次分析没有生成摘要。"} />
        </div>
        {rating ? (
          <aside className="ros-onepage-kpi" aria-hidden="true">
            <div className="ros-onepage-kpi__score">
              <b>{overallNumeric !== null ? overallNumeric.toFixed(1) : "—"}</b>
              <span>{overallNumeric !== null ? "/ 5.0" : "待补证"}</span>
            </div>
            <div className="ros-onepage-kpi__meta">
              {rating.recommendation && <strong>{rating.recommendation}</strong>}
              <small>覆盖度 {Math.max(0, Math.min(100, Math.round(rating.evidenceCoverage || 0)))}%</small>
            </div>
          </aside>
        ) : legacyScore ? (
          <p className="ros-match-score">
            <b>{item.overallScore ?? item.matchScore}{item.overallScore !== null && item.overallScore !== undefined ? "/100" : "%"}</b>
            <span>{item.grade ? `综合评级 ${item.grade}` : "岗位匹配参考"}</span>
          </p>
        ) : null}
      </div>
    </header>
    {interviewReport && <>
      <section className="ros-report-meta">
        <div><b>{snapshot.name || "候选人待确认"}</b><span>{snapshot.currentTitle || "当前职位待确认"}</span></div>
        <dl>
          <div><dt>目标岗位</dt><dd>{snapshot.targetRole || "待确认"}</dd></div>
          <div><dt>经验</dt><dd>{snapshot.experienceYears ?? "待确认"}{snapshot.experienceYears !== null && snapshot.experienceYears !== undefined ? " 年" : ""}</dd></div>
          <div><dt>学历</dt><dd>{snapshot.education || "待确认"}</dd></div>
          <div><dt>所在地</dt><dd>{snapshot.location || "待确认"}</dd></div>
          <div><dt>面试轮次</dt><dd>{snapshot.interviewRound || "待确认"}</dd></div>
          <div><dt>面试日期</dt><dd>{snapshot.interviewDate || "待确认"}</dd></div>
        </dl>
      </section>
      {item.careerTimeline?.length ? <section className="ros-report-timeline"><h4>关键工作经历</h4><div>{item.careerTimeline.map((entry, index) => <article key={index}><span>{entry.period || "时间待确认"}</span><div><b>{entry.organization || "组织待确认"} · {entry.role || "岗位待确认"}</b><ul>{(entry.achievements || []).map((achievement, achievementIndex) => <li key={achievementIndex}>{achievement}</li>)}</ul>{entry.evidence && <small>证据：{entry.evidence}</small>}</div></article>)}</div></section> : null}
      {item.criteria?.length ? <section className="ros-report-match"><h4>岗位要求匹配分析</h4><div><b>岗位要求</b><b>候选人证据</b><b>判断</b><b>评分</b>{item.criteria.map((row, index) => <React.Fragment key={index}><span>{row.criterion}</span><span>{row.evidence || "未取得证据"}</span><span>{row.judgment}</span><strong>{"score" in row && typeof row.score === "number" ? row.score : "待验证"}</strong></React.Fragment>)}</div></section> : null}
      {item.competencyScores?.length ? <section className="ros-competencies"><h4>能力评估</h4><div>{item.competencyScores.map((entry, index) => <article key={index}><b>{entry.competency || "能力项"}</b><strong>{typeof entry.score === "number" ? entry.score : "—"}</strong><span>{entry.rating || "待验证"}</span><small>{entry.evidence || "暂无充分证据"}</small></article>)}</div></section> : null}
    </>}
    <MatchRatingAssessment rating={item.matchRating} />
    <CompanyContextAssessment assessment={companyContext} title="公司情境与岗位适配" />
    {highlights.length > 0 && (
      <section className="ros-project-highlights">
        <header>
          <h4>过往项目经历价值</h4>
          <span>{highlights.length} 项亮点</span>
        </header>
        <ul className="ros-bullet-list">
          {highlights.map((entry, index) => <li key={index}>{entry}</li>)}
        </ul>
      </section>
    )}
    <section className="ros-swot-section">
      <header>
        <div>
          <h4>综合洞察与 SWOT 矩阵</h4>
        </div>
      </header>
      <div className="ros-swot">
        <AnalysisList badge="S" title="核心优势" tone="positive" items={mergedStrengths} />
        <AnalysisList badge="W" title="短板与待补证" tone="warning" items={mergedGaps} />
        <AnalysisList badge="O" title="机会与潜力" tone="info" items={mergedOpportunities} />
        <AnalysisList badge="T" title="风险与核验" tone="danger" items={mergedThreats} />
      </div>
    </section>
    {interviewReport && <div className="ros-report-actions">
      <AnalysisList title="录用 / 推进建议依据" tone="positive" items={item.recommendationReasons || []} />
      <AnalysisList title="复试与追问重点" tone="warning" items={item.followUpQuestions || []} />
      <AnalysisList title="培养与发展建议" tone="info" items={item.developmentSuggestions || []} />
      <AnalysisList title="对前序判断的修正" items={[...(item.supportsPrior || []), ...(item.revisesPrior || []), ...(item.overturnsPrior || [])]} />
    </div>}
  </section>;
}

function AnalysisList({ title, items, tone, badge }: { title: string; items: string[]; tone?: "positive" | "warning" | "info" | "danger"; badge?: string }) {
  return <section className={tone ? `is-tone-${tone}` : undefined}>
    <div className="ros-list-heading">
      <div>{badge && <i aria-hidden="true">{badge}</i>}<b>{title}</b></div>
      {items?.length > 0 && <span>{items.length}</span>}
    </div>
    {items?.length ? <ul className="ros-bullet-list">{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p className="ros-list-empty">暂无明确证据</p>}
  </section>;
}

function InboxWorkspace({ workspace, role, refresh, onOpenTalent, onOpenApplication }: { workspace: RecruitmentWorkspace; role: UserRole; refresh: () => void; onOpenTalent: (id: string) => void; onOpenApplication: (id: string) => void }) {
  const [legacyRecords, setLegacyRecords] = useState<RecruitmentLibraryRecord[]>(workspace.legacyRecords);
  useEffect(() => {
    const sync = window.setTimeout(() => setLegacyRecords(workspace.legacyRecords), 0);
    return () => window.clearTimeout(sync);
  }, [workspace.legacyRecords]);
  const operatingJobRecords: RecruitmentLibraryRecord[] = workspace.positions
    .filter((job) => job.status !== "archived")
    .map((job) => ({
      id: job.id,
      kind: "job",
      title: job.title,
      summary: job.summary,
      status: "active",
      linkedJobIds: [],
      sourceSubmodule: "recruitment-os",
      payload: { businessUnit: job.businessUnit, department: job.department, detailA: job.profile, positionId: job.id, positionStatus: job.status },
      createdBy: "recruitment-os",
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    }));
  const operatingIds = new Set(operatingJobRecords.map(job => job.id));
  const inboxRecords = [
    ...operatingJobRecords,
    ...legacyRecords.filter(record => !operatingIds.has(record.id)).map(record => record.kind === "job" ? { ...record, status: "archived" as const } : record),
  ];
  return <section className="ros-page"><FeishuResumeInbox layout="workspace" heading="简历收件箱" onOpenApplication={onOpenApplication} onOpenTalent={onOpenTalent} onTalentCreated={(talent) => { setLegacyRecords((current) => [talent, ...current.filter((item) => item.id !== talent.id)]); refresh(); }} records={inboxRecords} role={role} /></section>;
}

function ownerDisplayName(workspace: RecruitmentWorkspace, username: string) {
  if (!username) return "待分配";
  const account = username.toLowerCase();
  return workspace.people.find(person => person.username.toLowerCase() === account)?.displayName || username;
}

function selectableRecruitmentPerson(person: RecruitmentWorkspace["people"][number] & { displayOnly?: number }) {
  return !person.displayOnly && person.role !== "visitor" && Boolean(person.username);
}

function candidateName(workspace: RecruitmentWorkspace, id: string) {
  return workspace.candidates.find((item) => item.id === id)?.name || "候选人待确认";
}

function applicationPositionName(workspace: RecruitmentWorkspace, application: RecruitmentApplication) {
  return applicationPosition(workspace, application)?.title || workspace.requisitions.find(item => item.id === application.requisitionId)?.title || workspace.jobs.find(item => item.requisitionId === application.requisitionId)?.title || "岗位待确认";
}

function canExecutePosition(workspace: RecruitmentWorkspace, position: RecruitmentPosition) {
  return !workspace.readOnly && activeUserRole(workspace.accountRole) !== "visitor" && position.status !== "archived";
}

function ApplicationStageHistory({ workspace, applicationId }: { workspace: RecruitmentWorkspace; applicationId: string }) {
  const events = workspace.stageEvents.filter(entry => entry.applicationId === applicationId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return <><h4>阶段历史</h4>{events.length ? <ol className="ros-timeline">{events.map(event =>
    <li key={event.id}><i /><div><b>{stageLabel(event.fromStage)} → {stageLabel(event.toStage)}</b><ReadableText text={event.note || "未填写说明"} />{event.recordSource === "offline" && event.evidence && <span>依据 · {event.evidence}</span>}<small>{event.actorUsername} · {dateLabel(event.createdAt)}</small></div></li>
  )}</ol> : <p>尚无阶段历史。</p>}</>;
}

function stageLabel(stage: string) {
  if (!stage) return "开始";
  return stageLabels[stage as ApplicationStage] || stage;
}

function analysisTypeLabel(type: RecruitmentAIAnalysis["analysisType"]) {
  return ({ candidate_profile: "人才事实分析", application_match: "岗位匹配分析", interview_transcript: "逐字稿分析", job_extraction: "岗位材料提取" } as Record<string, string>)[type] || type;
}
