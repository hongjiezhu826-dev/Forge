import type { UserRole } from "../auth/roles";
import type { RecruitmentLibraryRecord } from "../specialists/specialistTypes";
import type { InterviewDecision, InterviewFeedbackEvaluation, InterviewFeedbackMode, InterviewRecommendation } from "../../lib/recruitment/interviewEvaluation";
import type { RecruitmentMatchRating } from "../../lib/recruitment/matchRating";
import type { RoleStandardChecklist } from "../../lib/recruitment/roleStandardAssessment";
import type { OfferDeliveryStatus } from "../../lib/recruitmentOffer/delivery";

export const offerSummaryLabels: Record<OfferDeliveryStatus, string> = {
  draft: "待提交审批",
  pending_owner: "等待负责人审批",
  approved: "已批准待发送",
  rejected: "已退回",
  sending: "正在发送",
  sent: "已发送",
  uncertain: "发送结果待核对",
  accepted: "已接受",
  declined: "已拒绝",
  revoked: "已撤销",
};

export type RecruitmentView =
  | "dashboard"
  | "applications"
  | "interviews"
  | "offers"
  | "analytics"
  | "talents"
  | "recycle"
  | "jobs"
  | "inbox";

export type RecruitmentRole = "hrbp" | "recruiter" | "recruitment_lead";
export type RequisitionStatus = "position_direct" | "draft" | "submitted" | "clarification" | "approved" | "assigned" | "open" | "on_hold" | "filled" | "staffed" | "closed" | "cancelled" | "rejected";
export type ApplicationStage = "new" | "screening" | "interview" | "interview_passed" | "offer" | "accepted" | "hired" | "rejected" | "withdrawn" | "talent_pool";

export type RecruitmentPerson = {
  username: string;
  displayName: string;
  role: UserRole;
};

export type RecruitmentAssignment = {
  id: string;
  requisitionId: string;
  role: RecruitmentRole;
  username: string;
  displayName?: string;
  businessUnit?: string;
  isPrimary?: boolean;
  createdAt?: string;
};

export type RecruitmentMembership = {
  id: string;
  username: string;
  role: RecruitmentRole;
  businessUnit: string;
  status: "active" | "revoked";
  assignedBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type RecruitmentRequisition = {
  talentMapHandoff?: boolean;
  id: string;
  positionId: string;
  title: string;
  businessUnit: string;
  department: string;
  businessReason: string;
  headcount: number;
  targetDate: string;
  priority: "normal" | "high" | "critical";
  status: RequisitionStatus;
  roleOutcomes: string;
  jobProfile: string;
  jobProfilePayload?: Record<string, unknown>;
  approvalNote: string;
  createdBy: string;
  hrbpUsername?: string;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  approvedAt?: string;
  version?: number;
};

export type RecruitmentPosition = import('../../lib/recruitment/positionStandardBinding').PositionStandardBinding & {
  qualificationStandard?: import('../../lib/qualificationRoleStandard').RoleStandard | null;
  orgPositionId?: string;
  orgStandardUnbound?: number;
  id: string;
  title: string;
  businessUnit: string;
  department: string;
  authorizedHeadcount: number;
  filledHeadcount: number;
  reservedHeadcount: number;
  availableHeadcount: number;
  summary: string;
  profile: string;
  isKeyPosition?: boolean;
  recruitmentStartDate?: string;
  recruitmentClosedAt?: string;
  status: "active" | "paused" | "archived";
  maintainedBy: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export const positionStatusLabels: Record<RecruitmentPosition["status"], string> = {
  active: "开放中",
  paused: "未开放",
  archived: "已归档",
};

export type RecruitmentJob = {
  id: string;
  requisitionId: string;
  title: string;
  businessUnit: string;
  department: string;
  summary: string;
  profile: string;
  status: "draft" | "active" | "archived" | "closed";
  headcount?: number;
  createdAt: string;
  updatedAt: string;
  openedAt?: string;
};

export type RecruitmentCandidate = {
  positionCategoryIds?: string[];
  talentMapFollowups?: import("../../db/talentMap/candidateFollowups").TalentMapFollowup[];
  id: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  currentTitle: string;
  education: string;
  experienceYears: number | null;
  summary: string;
  resumeText: string;
  source: string;
  libraryEntrySource?: "manual_talent_pool" | "hired_auto" | string;
  school?: string;
  major?: string;
  skills?: string[];
  profilePayload?: {externalRegistration?: unknown; school?: string; major?: string; skills?: string[]; [key: string]: unknown};
  status: "pending_review" | "active" | "hired" | "archived" | "deleted";
  createdAt: string;
  updatedAt: string;
  version?: number;
};

export type RecruitmentApplication = {
  duplicateScreeningCard?: boolean;
  qualificationStandard?: import('../../lib/qualificationRoleStandard').RoleStandard | null;
  id: string;
  canScheduleInterview?: boolean;
  canDecide?: boolean;
  legacyOfferDispatch?: import('../../db/recruitment/applicationWorkflowFacts').LegacyOfferDispatch;
  nextInterview?: import('../../db/recruitment/applicationWorkflowFacts').NextInterview;
  latestFeedbackAt?:string;
  canViewOffer?: boolean;
  offer?: import('../../lib/recruitmentOffer/delivery').OfferActionSummary;
  interviewPositionStatus?: RecruitmentPosition['status'] | 'unlinked';
  positionId?: string;
  candidateId: string;
  requisitionId: string;
  jobId?: string;
  stage: ApplicationStage;
  currentStage?: ApplicationStage;
  ownerUsername: string;
  source: string;
  stageEnteredAt: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
};

export type RecruitmentCandidateArchive = {
  id: string;
  applicationId: string;
  candidateId: string;
  archiveType: "resume_recycle" | "hired_library";
  sourceStage: "rejected" | "withdrawn" | "hired";
  status: "active" | "restored";
  reason: string;
  archivedAt: string;
  restoredAt?: string;
  restoredBy?: string;
};

export type RecruitmentRecycleItem = {
  id: string;
  entityType: "candidate" | "position" | "offer";
  entityId: string;
  title: string;
  detail: string;
  /** 简历最近关联的岗位或录用通知书对应的岗位。 */
  jobGroup?: string;
  /** 已删除岗位或录用通知书在回收站中的组织归属。 */
  businessUnit?: string;
  department?: string;
  status: "active" | "restored";
  deletedBy: string;
  deletedAt: string;
  restoredBy?: string;
  restoredAt?: string;
};

export type ApplicationStageEvent = {
  id: string;
  applicationId: string;
  fromStage: ApplicationStage | "";
  toStage: ApplicationStage;
  note: string;
  evidence?: string;
  recordSource?: "offline";
  occurredOn?: string;
  actorUsername: string;
  createdAt: string;
};

export type RecruitmentInterview = {
  directoryInterviewers?: Record<string,string>;
  feedbackMode?: InterviewFeedbackMode | null;
  feedbackSubmitted?: boolean;
  feedbackComplete?: boolean;
  canManage?: boolean;
  meetingUrl?: string;
  version?: number;
  feishuCalendar?: { status: "pending" | "syncing" | "synced" | "unbound" | "failed" | "uncertain" | "cancelled" | "disabled"; syncedAt: string; errorCode: string };
  id: string;
  applicationId: string;
  roundNumber: number;
  roundName: string;
  scheduledAt: string;
  durationMinutes: number;
  interviewers: string[];
  scorecard: string;
  status: "scheduled" | "completed" | "cancelled";
  completedAt?: string;
  transcriptText: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
};

export type InterviewFeedback = {
  version?: number;
  hrAssessment?: import('../../lib/recruitment/hrAssessment').HrAssessment;
  evaluation?: InterviewFeedbackEvaluation;
  id: string;
  interviewId: string;
  interviewerUsername: string;
  recommendation: InterviewRecommendation | InterviewDecision | "uncertain";
  evidence: string;
  risks: string;
  submittedAt: string;
};

export type RecruitmentDecision = {
  followUpOn?:string;
  id: string;
  applicationId: string;
  outcome: "employer_hire" | "recommend_hire" | "advance" | "offer" | "hire" | "onboard" | "reject" | "hold" | "talent_pool";
  rationale: string;
  evidence: string;
  decidedBy: string;
  createdAt: string;
};

export type RecruitmentDocument = {
  id: string;
  reusedResume?: boolean;
  ownerType: "requisition" | "job" | "candidate" | "application" | "interview";
  ownerId: string;
  fileName: string;
  mimeType: string;
  size: number;
  status: "uploaded" | "extracting" | "extracted" | "needs_review" | "confirmed" | "failed";
  extractedText: string;
  suggestions: Record<string, unknown>;
  confirmedFields?: Record<string, unknown>;
  errorMessage: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
};

export type RecruitmentAIAnalysis = {
  sourceKind?: "recruitment_mail";
  hasSavedOutput?: boolean;
  basicInfo?: Record<string,unknown>;
  skills?: string[];
  resumeEvidence?: string[];
  sourceResume?: {fileName:string; uploadedAt:string};
  sourceDocumentId?: string;
  positionTitle?: string;
  applicationId?: string;
  id: string;
  ownerType: "candidate" | "application" | "interview" | "job" | "requisition";
  ownerId: string;
  analysisType: "candidate_profile" | "application_match" | "interview_transcript" | "job_extraction";
  version: number;
  status: "queued" | "running" | "canceling" | "completed" | "failed" | "cancelled" | "needs_review" | "reviewed" | "rejected" | "applied" | "audited";
  queuedAt?: string;
  progressPhase?: "queued" | "preparing" | "reasoning" | "validating" | "saving" | "completed" | "failed" | "cancelled" | string;
  progressPercent?: number;
  heartbeatAt?: string;
  cancelRequestedAt?: string;
  errorMessage?: string;
  model?: string;
  promptVersion?: string;
  schemaVersion?: string;
  inputSources?: Array<{ type: string; label: string; id?: string }>;
  conclusion: string;
  summary: string;
  matchScore: number | null;
  matchRating?: RecruitmentMatchRating;
  roleStandardChecklist?: RoleStandardChecklist;
  roleStandardReference?: { id: string; version: string };
  strengths: string[];
  gaps: string[];
  risks: string[];
  projectHighlights: string[];
  swot: { strengths: string[]; gaps: string[]; opportunities: string[]; threats: string[] };
  evidence: string[];
  criteria: Array<{ criterion: string; requirement?: string; judgment: string; evidence: string; confidence: string; score?: number | null; sourceLocation?: string; verificationQuestion?: string }>;
  companyContextAssessment?: {
    summary?: string;
    overallFit?: "较匹配" | "部分匹配" | "明显不匹配" | "信息不足";
    relevantFactors?: Array<{
      knowledgeId?: string;
      title?: string;
      focus?: string;
      importance?: "关键" | "重要" | "补充";
      companyRequirement?: string;
      candidateEvidence?: string;
      fitJudgment?: "匹配" | "部分匹配" | "不匹配" | "待核验";
      impactOnRoleFit?: string;
      candidateImplication?: string;
      verificationQuestion?: string;
      evidenceGrade?: string;
      boundary?: string;
    }>;
    opportunities?: string[];
    constraints?: string[];
    uncertainties?: string[];
  };
  companyBackgroundSources?: Array<{ id: string; title: string; evidenceGrade?: string; reviewDue?: string; sourceRef?: string; boundary?: string }>;
  reportTitle?: string;
  overallScore?: number | null;
  grade?: string;
  candidateSnapshot?: { name?: string; currentTitle?: string; experienceYears?: number | null; education?: string; location?: string; targetRole?: string; interviewRound?: string; interviewDate?: string; interviewers?: string[] };
  careerTimeline?: Array<{ period?: string; startDate?: string; endDate?: string; employmentType?: string; organization?: string; role?: string; scope?: string; achievements?: string[]; evidence?: string }>;
  experienceCalculation?: { asOf?: string; method?: string; totalMonths?: number | null; totalYears?: number | null; confidence?: string; includedPeriods?: Array<{ label?: string; startDate?: string; endDate?: string; employmentType?: string }>; excludedPeriods?: Array<{ label?: string; startDate?: string; endDate?: string; employmentType?: string; reason?: string }> };
  competencyScores?: Array<{ competency?: string; score?: number | null; rating?: string; evidence?: string }>;
  recommendationReasons?: string[];
  developmentSuggestions?: string[];
  followUpQuestions?: string[];
  supportsPrior?: string[];
  revisesPrior?: string[];
  overturnsPrior?: string[];
  contradictions?: string[];
  uncoveredCriteria?: string[];
  missingEvidence?: string[];
  uncertainties?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  snapshotAt?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number | null;
  reviewStatus?: "accepted" | "revised" | "overruled" | "accepted_with_edits" | "overturned" | "pending";
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  applyTargetType?: "recruitment-candidate-autofill" | "recruitment-document-proposal" | "recruitment-analysis-review";
  applyTargetId?: string;
  applyTargetVersionBefore?: number;
};

export type RecruitmentMailResumeStat = {
  id: string;
  receivedAt: string;
  status: string;
  linkedJobIds: string[];
};

export type RecruitmentWorkspace = {
  availableRoleStandards?: readonly import('../../lib/recruitment/positionStandardBinding').AvailableRecruitmentRoleStandard[];
  interviewerAliases?: readonly string[];
  canManageInbox?: boolean;
  mailResumes?: RecruitmentMailResumeStat[];
  username: string;
  accountRole: UserRole;
  recruitmentRoles: RecruitmentRole[];
  recruitmentMemberships: RecruitmentMembership[];
  readOnly: boolean;
  people: RecruitmentPerson[];
  requisitions: RecruitmentRequisition[];
  positions: RecruitmentPosition[];
  assignments: RecruitmentAssignment[];
  jobs: RecruitmentJob[];
  candidates: RecruitmentCandidate[];
  applications: RecruitmentApplication[];
  stageEvents: ApplicationStageEvent[];
  interviews: RecruitmentInterview[];
  feedback: InterviewFeedback[];
  decisions: RecruitmentDecision[];
  documents: RecruitmentDocument[];
  analyses: RecruitmentAIAnalysis[];
  candidateArchives: RecruitmentCandidateArchive[];
  recycleItems: RecruitmentRecycleItem[];
  legacyRecords: RecruitmentLibraryRecord[];
  generatedAt?: string;
  currentUser?: { username: string; displayName?: string; systemRole: UserRole };
};

export type RecruitmentApiResponse = {
  code?: string;
  handoff?: import('./RecruitmentArrival').RecruitmentHandoff;
  workspace?: Partial<RecruitmentWorkspace> | null;
  warning?: string;
  item?: unknown;
  run?: unknown;
  receipt?: unknown;
  feishuEvaluationPush?: { sent: number; skipped: number; failed: number };
  error?: string;
  message?: string;
};

export const EMPTY_RECRUITMENT_WORKSPACE: RecruitmentWorkspace = {
  username: "",
  accountRole: "member",
  recruitmentRoles: [],
  recruitmentMemberships: [],
  readOnly: false,
  people: [],
  requisitions: [],
  positions: [],
  assignments: [],
  jobs: [],
  candidates: [],
  applications: [],
  candidateArchives: [],
  recycleItems: [],
  stageEvents: [],
  interviews: [],
  feedback: [],
  decisions: [],
  documents: [],
  analyses: [],
  legacyRecords: [],
};
