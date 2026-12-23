export type Person = { id: string; name: string };
export type PersonOption = Person & {
  username?: string;
  canManageCase?: boolean;
};
export type ManagerAssignment = "department" | "case";
export type CaseRights = {
  employee: boolean;
  manager: boolean;
  hr: boolean;
  approver: boolean;
};
export type GoalKind = "quantity" | "threshold" | "deliverable";
export type GoalItem = {
  roleStandard?: import('../qualificationRoleStandard').GoalStandardRef;
  id: string;
  title: string;
  standard: string;
  dueOn: string;
  kind: GoalKind;
  target: number | null;
  unit: string;
  direction: "gte" | "lte";
  source: string;
  period?: string;
  fileIds: string[];
  carryIds: string[];
};
export type Receipt = { userId: string; name: string; at: string };
export type EmployeeProbationTarget = { employeeId: string } & ({ caseId: string } | { create: true });
export type GoalVersion = {
  /** Server-only immutable destination for a Feishu-issued goal; stripped from ordinary case responses. */
  feishuRecipient?: {sourceId:string; tenantKey:string; webApp:string; hrApp:string; webOpenId:string; hrOpenId:string; unionId:string; bindingId:string};
  offeredTo?: Person;
  number: number;
  status:
    | "draft"
    | "offered"
    | "active"
    | "returned"
    | "withdrawn"
    | "superseded";
  items: GoalItem[];
  reason: string;
  feedback: string;
  manager: Receipt | null;
  employee: Receipt | null;
};
export type Checkin = {
  id: string;
  version: number;
  goalId: string;
  note: string;
  amount: number | null;
  fileIds: string[];
  submitted: Receipt;
  status: "pending" | "accepted" | "supplement";
  acceptedAmount: number | null;
  feedback: string;
  reviewed: Receipt | null;
  nextOn: string;
  previousId: string;
};
export type GoalJudgment = { goalId: string; met: boolean; note: string };
export type ProbationExtension = {
  previousEndsOn: string;
  newEndsOn: string;
  complianceConfirmed: boolean;
  by: Receipt;
  reason: string;
  review: FinalReview | null;
};
export type FinalReview = {
  history?: {
    at: string;
    to: "self" | "manager";
    note: string;
    by: Receipt;
    dueOn: string;
    review: Omit<FinalReview, "history">;
  }[];
  selfItems?: { goalId: string; note: string }[];
  supplementTo?: "self" | "manager";
  version: number;
  evidenceIds: string[];
  started: Receipt;
  selfNote: string;
  selfBy: Receipt | null;
  judgments: GoalJudgment[];
  managerNote: string;
  managerBy: Receipt | null;
  decision: string;
  rationale: string;
  effectiveOn: string;
  decided: Receipt | null;
  manualClosure?: {
    by: Receipt;
    reason: string;
    basis: string;
    deliveryChannel?: string;
    deliveryProofFileIds?: string[];
  };
  archiveRef: string;
  recorded: Receipt | null;
  received: Receipt | null;
};
export type Stage =
  | "goals"
  | "tracking"
  | "self"
  | "manager"
  | "approval"
  | "closing"
  | "archived";
export type CaseEvent = {
  id: string;
  at: string;
  actor: Person;
  action: string;
  note: string;
  version: number | null;
  internal?: boolean;
};
export type CaseSummary = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNo: string;
  department: string;
  position: string;
  employeeUserId: string;
  goalDelivery?: "linked" | "roster-ready" | "needs-review" | "unavailable";
  manager: Person;
  managerAssignment?: ManagerAssignment;
  hr: Person;
  /** Present only on records created by the former approval workflow. */
  approver?: Person;
  startsOn: string;
  endsOn: string;
  checkOn: string;
  stage: Stage;
  revision: number;
  activeVersion: number | null;
  pendingVersion: number | null;
  updatedAt: string;
  openTasks?: {
    key: string;
    title: string;
    assigneeId: string;
    dueOn: string;
  }[];
  outcome?: { met: number; evaluated: number; total: number };
};
export type ProbationCase = CaseSummary & {
  versions: GoalVersion[];
  checkins: Checkin[];
  review: FinalReview | null;
  extensions?: ProbationExtension[];
  events: CaseEvent[];
};
export type ProbationIntake = {
  id: string; employeeId: string; employeeName: string; department: string; position: string; orgPositionId: string;
  suggestedStartsOn: string; suggestedEndsOn: string; suggestedProbationMonths: number;
  suggestedManagerUserId: string; suggestedManagerName: string; organizationReady: boolean;
  standardReady: boolean; evidenceCount: number;
};
export type CreateCaseInput = {
  intakeQueueId?: string;
  employeeId: string;
  managerUserId: string;
  managerAssignment?: ManagerAssignment;
  approverUserId?: string;
  startsOn: string;
  endsOn: string;
  checkOn: string;
};
export type CaseOptions = {
  employees: {
    id: string;
    name: string;
    employeeNo: string;
    department: string;
    position: string;
    hireDate: string;
    employeeUserId: string;
    managerIds: string[];
  }[];
  managers: PersonOption[];
  managerCandidates?: PersonOption[];
  /** Kept for clients reading a previous options response. */
  approvers?: PersonOption[];
};
export type CaseView = {
  recruitmentEvidence?: { id: string; label: string; summaryExcerpt: string; visibility?: string; hiddenByHr?: boolean }[];
  accountReview?: import("./rosterTypes").RosterAccountReview;
  applicableStandard?: import('../qualificationRoleStandard').RoleStandard;
  record: ProbationCase;
  rights: CaseRights;
  canManuallyClose?: boolean;
  rebindCandidate?: PersonOption;
  bindingRoleConflict?: "manager" | "approver";
  files?: Record<string, string>;
};
export type CaseList = {
  cases: (CaseSummary & { rights: CaseRights })[];
  total: number;
  overview?: CaseOverview;
  assignees?: Person[];
  managedDepartments?: {id:string; name:string; centerName:string}[];
  canCreate: boolean;
  availableViews?: ("mine" | "team" | "hr" | "department")[];
  defaultView?: "mine" | "team" | "hr" | "department";
};
export type CaseOverview = {
  stages: Partial<Record<Stage, number>>;
  overdueStages?: Partial<Record<Stage, number>>;
  overdue: number;
  incomplete: number;
  ending: number;
  overdueTasks?: number;
  missingItems?: number;
  endingThisWeek?: number;
  unfiled?: number;
};
export type CaseAction =
  | "draft"
  | "edit"
  | "issue"
  | "confirm"
  | "return"
  | "withdraw"
  | "checkin"
  | "checkin-review"
  | "start"
  | "self"
  | "manager"
  | "review-return"
  | "decide"
  | "record"
  | "acknowledge"
  | "transfer"
  | "rebind"
  | "check-date"
  | "extend"
  | "transfer-approver"
  | "manual-close";
export type CaseCommand = {
  action: CaseAction;
  version?: number;
  checkinId?: string;
  input: Record<string, unknown>;
};
export type Actor = {
  userId: string;
  name: string;
  rights: CaseRights;
  now: string;
  eventId: string;
  recipientUnavailable?: boolean;
};
