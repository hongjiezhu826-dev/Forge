import { hasCompensationPermissions, type UserRole } from "../../app/auth/roles";

export type CompensationView =
  | "payroll-drafts"
  | "overview"
  | "compa-ratio"
  | "market-fit"
  | "payroll-audit"
  | "merit-matrix"
  | "offer-pricing"
  | "job-grades"
  | "archive";

export type CompensationAnalysisType =
  | "payroll_audit"
  | "compa_ratio"
  | "market_fit"
  | "merit_matrix"
  | "offer_pricing";

export type LegacyCompensationAnalysisType =
  | "salary_analysis"
  | "employee_adjustment";

export type CompensationFileKind =
  | "payroll"
  | "correction"
  | "history"
  | "framework"
  | "evidence"
  | "market"
  | "snapshot"
  | "result";

export type CompensationSequenceType = "professional" | "management";

export type MoneyContext = {
  currency: string;
  payPeriod: "monthly" | "annual";
  sourceUnit: "yuan" | "cents";
  asOfDate: string;
};

export type CompensationEmployeeProjection = {
  id: string;
  employeeNo: string;
  name: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
  position: string;
  employmentStatus: "probation" | "active" | "leave" | (string & {});
  hireDate: string;
  currentSalaryCents: number | null;
  fixedSalaryCents: number | null;
  performanceSalaryCents: number | null;
  hasCommission: boolean;
  salaryCurrency: string;
  jobLevel: string;
  currentJobGrade: string;
  qualificationLevel: string;
  qualificationResult: string;
  idpProgress: number;
  performanceHistory: unknown[];
  talentReviews: unknown[];
  version: number;
};

export type CompensationAccess = {
  role: UserRole;
  restricted: boolean;
  readOnly: boolean;
  canManageJobGrades: boolean;
  scopeSummary: string;
};

export type CompensationAnalysisRun = {
  id: string;
  analysisType: CompensationAnalysisType | LegacyCompensationAnalysisType;
  title: string;
  status: "completed" | "needs_review";
  primaryFileIds: string[];
  correctionFileIds: string[];
  inputSummary: Record<string, unknown>;
  result: Record<string, unknown>;
  skillReceipt: Record<string, unknown>;
  employeeId: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type CompensationFile = {
  id: string;
  kind: CompensationFileKind;
  originalName: string;
  contentType: string;
  size: number;
  ownerUsername: string;
  entityType: string;
  entityId: string;
  createdAt: string;
};

export type JobGradeFrameworkView<
  TModel = Record<string, unknown>,
  TBand = Record<string, unknown>,
> = {
  id: string;
  name: string;
  sequenceType: CompensationSequenceType;
  model: TModel;
  bands: TBand[];
  status: "draft" | "active" | "archived";
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PublishedJobGradeProjection<
  TModel = Record<string, unknown>,
  TBand = Record<string, unknown>,
> = {
  id: string;
  name: string;
  sequenceType: CompensationSequenceType;
  model: TModel;
  bands: TBand[];
  status: "active";
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type CompensationFullWorkspaceResponse = {
  mode: "full";
  runs: CompensationAnalysisRun[];
  frameworks: JobGradeFrameworkView[];
  files: CompensationFile[];
  employees: CompensationEmployeeProjection[];
  access: CompensationAccess;
  draftFrameworks?: JobGradeFrameworkView[];
  positions?: Array<{
    id: string;
    title: string;
    centerId: string;
    departmentId: string;
    version: number;
  }>;
};

export type JobGradeReadonlyWorkspaceResponse = {
  mode: "job-grades-readonly";
  publishedFrameworks: PublishedJobGradeProjection[];
  access: CompensationAccess;
};

export type JobGradeEditableWorkspaceResponse = {
  mode: "job-grades-editable";
  publishedFrameworks: PublishedJobGradeProjection[];
  draftFrameworks: JobGradeFrameworkView[];
  positions: Array<{
    id: string;
    title: string;
    centerId: string;
    departmentId: string;
    version: number;
  }>;
  access: CompensationAccess;
};

export type CompensationWorkspaceResponse =
  | CompensationFullWorkspaceResponse
  | JobGradeEditableWorkspaceResponse
  | JobGradeReadonlyWorkspaceResponse;

export type CompensationRunSnapshot = {
  schemaVersion: "compensation-run-snapshot/v1" | "compensation-run-snapshot/v2";
  salaryBasisVersion?: "monthly-current-or-components/v1";
  source: "employee-governance";
  asOfDate: string;
  createdAt: string;
  scope: Array<{ centerId: string; departmentId: string }>;
  employeeRecords: Array<{
    id: string;
    version: number;
    fields: Record<string, string | number | boolean | null>;
  }>;
  includedCount: number;
  excludedCount: number;
  exclusionReasons: Record<string, number>;
};

export function canReadJobGradeMatrix(role: UserRole) { return hasCompensationPermissions(role); }
export function canManageJobGradeMatrix(role: UserRole) { return hasCompensationPermissions(role); }
