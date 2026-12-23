import type { QualificationCriterionKind, QualificationReviewScoreSummary } from "./reviewScoring";

export type QualificationMaterialStatus = "ready" | "needs-review" | "failed";

export type QualificationAssessmentStatus = "met" | "partial" | "gap" | "insufficient";

export type QualificationConclusion = "pending" | "pass" | "conditional" | "not-pass";

export type QualificationCriterionCategory = "key-difference" | "key-capability" | "key-contribution";

export interface Material {
  id: string;
  name: string;
  size: number;
  type: string;
  status: QualificationMaterialStatus;
  excerpt: string;
  /** Whether text extraction produced content that AI review can actually read. */
  analysisStatus?: "ready" | "unreadable";
  /** Character count retained for AI analysis after extraction and safety limits. */
  extractedChars?: number;
  objectKey?: string;
  uploadedAt: string;
}

export type QualificationMaterial = Material;

export interface Requirement {
  id: string;
  /** Editor-only identity that keeps unfinished first-level capability groups separate. */
  draftGroupId?: string;
  /** New standards use one of the three independent criterion groups. Optional only for read-only legacy snapshots. */
  category?: QualificationCriterionCategory;
  /** Stable first-level grouping code, for example AA-DOC-01 or KC-CASE. */
  groupCode?: string;
  dimension: string;
  /** Stable business code used by AI, review snapshots, exports and IDP actions. */
  code?: string;
  /** Human-readable second-level capability name; independent from its code and verifiable requirement. */
  name?: string;
  description: string;
  /** @deprecated Historical suggested-evidence copy. New standards omit this field. */
  evidence?: string;
}

export interface QualificationLevel {
  level: string;
  applicableJobLevels?: string[];
  summary: string;
  title?: string;
  decisionGrade?: number;
  decisionScope?: string;
  qualificationCode?: string;
  qualificationName?: string;
  requirements: Requirement[];
}

export interface QualificationStandard {
  id: string;
  ownerName?: string;
  /** Stable organization coordinates are authoritative; labels are display-only. */
  centerId?: string;
  centerName?: string;
  departmentId?: string;
  departmentName?: string;
  positionId?: string;
  jobFamily: string;
  position: string;
  sequenceCode?: string;
  sequenceName?: string;
  sourceName?: string;
  sourceNote?: string;
  version: string;
  status: "draft" | "published" | "retired";
  levels: QualificationLevel[];
  attachments: Material[];
  updatedAt: string;
}

export interface QualificationRecord {
  id: string;
  reviewId: string;
  standardId: string;
  standardVersion: string;
  position: string;
  level: string;
  conclusion: QualificationConclusion;
  reviewer: string;
  note: string;
  decidedAt: string;
}

export interface QualificationEmployee {
  id: string;
  employeeNo?: string;
  /** Stable link to the canonical employee archive. Never infer this from a name. */
  employeeRecordId?: string;
  /** Stable organization IDs used for authorization; labels are display-only. */
  centerId?: string;
  centerName?: string;
  departmentId?: string;
  name: string;
  department: string;
  position: string;
  currentJobLevel: string;
  currentLevel: string;
  targetLevel: string;
  /** Pending values are HRBP drafts and must not overwrite certified employee-master data. */
  qualificationProfileStatus?: "pending" | "verified";
  summary: string;
  experiences: string[];
  achievements: string[];
  certifications: string[];
  qualificationHistory: QualificationRecord[];
  materials: Material[];
  updatedAt: string;
}

export interface QualificationEmployeeRecordOption {
  id: string;
  employeeNo: string;
  name: string;
  centerName: string;
  departmentName: string;
  position: string;
  jobLevel: string;
  currentJobGrade: string;
  qualificationLevel: string;
}

export interface ReviewItem {
  id: string;
  requirementId?: string;
  category?: QualificationCriterionKind;
  dimension: string;
  name?: string;
  requirement: string;
  systemStatus: QualificationAssessmentStatus;
  finalStatus: QualificationAssessmentStatus;
  score?: number | null;
  maxScore?: number;
  evidenceState?: "supported" | "partial" | "not-found" | "unreadable";
  evidence: string;
  note: string;
}

export interface QualificationReview {
  id: string;
  employeeId: string;
  standardId: string;
  targetLevel: string;
  status: "draft" | "calibration" | "completed";
  items: ReviewItem[];
  strengths: string[];
  gaps: string[];
  conclusion: QualificationConclusion;
  reviewer: string;
  calibrationNote: string;
  scoreSummary?: QualificationReviewScoreSummary;
  standardSnapshot?: QualificationStandard;
  employeeSnapshot?: QualificationEmployee;
  capturedAt?: string;
  updatedAt: string;
}

export interface IdpAction {
  id: string;
  gap: string;
  category: string;
  title: string;
  owner: string;
  dueDate: string;
  completionStandard: string;
  progress: number;
  evidence: string;
  status: "not-started" | "in-progress" | "overdue" | "completed";
  /** New IDP plans use one goal with four explicit quarterly milestones. */
  quarters?: IdpQuarterPlan[];
}

export type IdpQuarter = "Q1" | "Q2" | "Q3" | "Q4";

export interface IdpQuarterPlan {
  quarter: IdpQuarter;
  milestone: string;
  deliverable: string;
}

interface IdpBase {
  id: string;
  employeeId: string;
  status: "draft" | "active" | "completed";
  startDate: string;
  endDate: string;
  actions: IdpAction[];
  /** Strategy metadata is optional for legacy plans and required for new plans. */
  strategy?: "next-level-gap" | "current-gap-next-level" | "current-level-gap";
  strategyLabel?: string;
  currentLevel?: string;
  comparisonLevel?: string;
  strategyRationale?: string;
  employeeName?: string;
  employeePosition?: string;
  targetLevel?: string;
  employeeSnapshot?: QualificationEmployee;
  reviewSnapshot?: QualificationReview;
  updatedAt: string;
}

export type QualificationIdp=IdpBase & (
 | {reviewId:string;source?:import('../../lib/idp/sourceTypes').QualificationIdpSource}
 | {reviewId?:never;source:import('../../lib/idp/sourceTypes').TalentIdpSource}
);

export type QualificationEntityType = "standard" | "employee" | "review" | "idp";

interface QualificationTrashBase {
  id: string;
  entityId: string;
  title: string;
  deletedAt: string;
  deletedBy: string;
}

export type QualificationTrashItem =
  | (QualificationTrashBase & { entityType: "standard"; snapshot: QualificationStandard })
  | (QualificationTrashBase & { entityType: "employee"; snapshot: QualificationEmployee })
  | (QualificationTrashBase & { entityType: "review"; snapshot: QualificationReview })
  | (QualificationTrashBase & { entityType: "idp"; snapshot: QualificationIdp });

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  entityType: "workspace" | "standard" | "employee" | "review" | "idp" | "material";
  entityId: string;
  detail: string;
  createdAt: string;
}

export interface QualificationWorkspaceData {
  version: number;
  parameterRevision?: number;
  standardGroupOrder?: string[];
  standards: QualificationStandard[];
  employees: QualificationEmployee[];
  reviews: QualificationReview[];
  idps: QualificationIdp[];
  trash: QualificationTrashItem[];
  audit: AuditEntry[];
}

// Short alias used by client-side state helpers.
export type WorkspaceData = QualificationWorkspaceData;
