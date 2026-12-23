export type Employee = {
  id: string;
  employeeNo: string;
  name: string;
  position: string;
};
export type EmployeeReviewLocation = {
  employeeId: string;
  roleId: string;
  roleTitle: string;
  periodId: string;
  start: string;
  end: string;
};
export type Grade = [number, number];
export type AbilityObservation = { grade: Grade; source: string; by: string; at: string };
export type Source = {
  raw: string;
  period: string;
  source: string;
  date: string;
  band: number;
};
export type Evidence = {
  text: string;
  source: string;
  date: string;
};
export type Revision = {
  op: string;
  before: Grade | null;
  after: Grade;
  reason: string;
  by: string;
  at: string;
};
export type Assessment = {
  employeeId: string;
  initial: Grade | null;
  grade: Grade | null;
  performance: Evidence;
  potential: Evidence;
  skills: string;
  owner: string;
  due: string;
  material?: Source;
  history: Revision[];
};
export type Readiness = "ready" | "developing" | "pending";
export type Action = {
  id: string;
  task: string;
  assignee: string;
  assigneeUserId?: string;
  reviewer: string;
  reviewerUserId?: string;
  reviewerChanges?: { from:string; fromUserId?:string; to:string; toUserId:string; by:string; at:string }[];
  due: string;
  acceptance: string;
  communicated: boolean;
  evidence: string;
  signedBy: string;
  signedAt: string;
  reason: string;
};
export type Nomination = {
  probationEvidence?: import('../../lib/probation/evidenceReference').ProbationEvidenceRef;
  employeeId: string;
  readiness: Readiness;
  willingness: string;
  confirmedOn: string;
  gap: string;
  reviewOn: string;
  actions: Action[];
};
export type NominationConclusion = Pick<Nomination, "readiness" | "willingness" | "confirmedOn" | "gap" | "reviewOn">;
export type PeriodRole = {
  id: string;
  title: string;
  standard: string;
  department: string;
  nextLevel: string;
  confirmed?: {
    by: string;
    at: string;
  };
  nominations: Nomination[];
  abilityImports?: { source: string; by: string; at: string; rows: { employeeId: string; grade: Grade }[] }[];
  publication?: {
    by: string;
    at: string;
    version: number;
    entries: Entry[];
    start: string;
    end: string;
    performanceBands: string[];
    potentialBands: string[];
    standard: string;
    title: string;
    department: string;
  };
  corrections: {
    employeeId: string;
    revision: Revision;
    supplement?: Assessment;
  }[];
};
export type Entry = {
  abilityHistory?: AbilityObservation[];
  availableProbationEvidence?: import('../../lib/probation/evidenceReference').ProbationEvidence[];
  probationEvidence?: import('../../lib/probation/evidenceReference').ProbationEvidence;
  employee: Employee;
  assessment: Assessment | null;
  nomination: Nomination | null;
  publishedNomination?: NominationConclusion | null;
  conflict: boolean;
  priority: boolean;
  hasPriority: boolean;
};
export type Period = {
  reviewerUserId?: string;
  performanceBands: string[];
  potentialBands: string[];
  roster: string[];
  assessments: Assessment[];
  roles: PeriodRole[];
  priorities: {
    candidates: string[];
    employeeId: string;
    roleId: string;
    reason: string;
    by: string;
    at: string;
  }[];
};
export type PeriodRow = {
  id: string;
  version: number;
  center_id: string;
  department_id: string;
  starts_on: string;
  ends_on: string;
  document: string;
};
export type InternalView = {
  assignedReview: boolean;
  periods: {
    id: string;
    label: string;
    attached: boolean;
  }[];
  available: Employee[];
  version: number;
  periodId: string;
  entries: Entry[];
  performanceBands: string[];
  potentialBands: string[];
  standard: string;
  nextLevel: string;
  published: boolean;
  publishedBy: string;
  publishedAt: string;
  frozenTitle: string;
  frozenDepartment: string;
  canManage: boolean;
  canSign: boolean;
};
export type ReviewDepartment = {
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
};
export type ReviewLaunch = {
  employees: Employee[];
  reviewers: { id: string; name: string; username: string }[];
};
export type ReviewTaskSummary = Pick<ReviewDepartment, "centerName" | "departmentName"> & {
  id: string;
  start: string;
  end: string;
  pending: number;
};
export type ReviewTask = ReviewTaskSummary & {
  version: number;
  selectedCount: number;
  employees: (Employee & { grade: Grade | null })[];
};
export type PersonalAction = Pick<Action, "id" | "task" | "assignee" | "reviewer" | "due" | "acceptance" | "evidence" | "signedAt"> & {
  periodId: string;
  roleId: string;
  version: number;
};
export type CsvRow = {
  row: number;
  employeeId: string;
  employeeNo: string;
  name: string;
  issue: string;
  warning: string;
  material: Source;
};
export type AbilityImportRow = Pick<CsvRow, "row" | "employeeId" | "employeeNo" | "name" | "issue"> & { grade: Grade | null };
