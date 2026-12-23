import type { QualificationCriterionCategory, QualificationEmployee, QualificationReview, QualificationStandard } from "./types";
import type { QualificationReviewScoreSummary } from "./reviewScoring";

export type QualificationReviewCaseStatus =
  | "awaiting_ai_pre_review"
  | "awaiting_distribution"
  | "in_review"
  | "ready_for_synthesis"
  | "recommended"
  | "completed"
  | "rejected"
  | "cancelled";

export type QualificationReviewAssignmentStatus =
  | "assigned"
  | "draft"
  | "submitted"
  | "cancelled";

export type QualificationReviewRating = "unrated" | "met" | "partial" | "gap" | "insufficient";
export type QualificationReviewRecommendation = "pass" | "conditional" | "not_pass";
export type QualificationReviewDecision = "pass" | "not_pass";

export type QualificationPreReviewSnapshot = {
  mode: "provider" | "rules-fallback" | "audited-override";
  runKey: string;
  reviewId: string;
  items: QualificationReview["items"];
  strengths: string[];
  gaps: string[];
  conclusion: QualificationReview["conclusion"];
  calibrationNote: string;
  scoreSummary?: QualificationReviewScoreSummary;
  completedAt: string;
  overrideReason: string;
  overriddenBy: string;
};

export type QualificationReviewItemInput = {
  requirementId: string;
  category?: QualificationCriterionCategory;
  groupCode?: string;
  dimension: string;
  name?: string;
  requirement: string;
  score: number | null;
  rating: QualificationReviewRating;
  comment: string;
};

export type QualificationReviewCenter = {
  centerId: string;
  centerName: string;
};

export type QualificationReviewerPoolMember = {
  id: string;
  reviewerUserId: string;
  reviewerUsername: string;
  displayName: string;
  accountStatus: string;
  accountRole: string;
  status: "active" | "inactive";
  expertiseTags: string[];
  capacity: number;
  notes: string;
  maintainedBy: string;
  createdAt: string;
  updatedAt: string;
  scopes: Array<QualificationReviewCenter & {
    departmentId: string;
    departmentName: string;
  }>;
};

export type QualificationWorkflowPersonOption = {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  scopes: Array<{
    centerId: string;
    centerName: string;
    departmentId: string;
    departmentName: string;
  }>;
};

export type QualificationReviewAssignment = {
  id: string;
  caseId: string;
  reviewerUserId: string;
  reviewerUsername: string;
  reviewerDisplayName: string;
  status: QualificationReviewAssignmentStatus;
  dueAt: string;
  reviewItems: QualificationReviewItemInput[];
  scoreSummary: QualificationReviewScoreSummary;
  recommendation: QualificationReviewRecommendation | "pending";
  overallComment: string;
  version: number;
  submittedAt: string;
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
};

export type QualificationReviewCase = {
  availableProbationEvidence?: import('../../lib/probation/evidenceReference').ProbationEvidence[];
  probationEvidence?: import('../../lib/probation/evidenceReference').ProbationEvidence;
  id: string;
  qualificationEmployeeId: string;
  employeeRecordId: string;
  employeeName: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
  position: string;
  standardId: string;
  standardVersion: string;
  targetLevel: string;
  employeeSnapshot: QualificationEmployee;
  standardSnapshot: QualificationStandard;
  status: QualificationReviewCaseStatus;
  aiRunKey: string;
  aiPreReviewStarted?: boolean;
  aiPreReviewSnapshot: QualificationPreReviewSnapshot | null;
  aiCompletedAt: string;
  aiOverrideReason: string;
  hrbpUserId: string;
  hrbpUsername: string;
  hrbpDisplayName: string;
  recommendation: QualificationReviewRecommendation | "pending";
  synthesisNote: string;
  feedbackNote: string;
  recommendedAt: string;
  finalDecision: QualificationReviewDecision | "pending";
  decisionNote: string;
  decisionAuthority?: string;
  decisionFallbackReason?: string;
  decidedBy: string;
  decidedAt: string;
  archivedAt: string;
  archivedBy: string;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  viewerMode: "governance" | "hrbp" | "assignment" | "department_feedback" | "department_observer";
  editableAssignmentId?: string;
  assignments: QualificationReviewAssignment[];
};

export type QualificationReviewWorkflowData = {
  createdCaseId?: string;
  role: string;
  reviewCenters: QualificationReviewCenter[];
  pool: QualificationReviewerPoolMember[];
  managerOptions: QualificationWorkflowPersonOption[];
  hrbpOptions: QualificationWorkflowPersonOption[];
  cases: QualificationReviewCase[];
};
