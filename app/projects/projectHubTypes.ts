export type LedgerState = "pending" | "confirmed" | "disputed";
export type LedgerType = "fact" | "hypothesis" | "gap";
export type ProjectRole =
  | "sponsor"
  | "pm"
  | "pmo"
  | "sup"
  | "lead"
  | "contributor"
  | "viewer";

export const assignableProjectRoles: readonly ProjectRole[] = ["sponsor", "pm", "pmo", "contributor"];

export const projectRoleLabels: Record<ProjectRole, string> = {
  sponsor: "项目发起人",
  pm: "项目负责人",
  pmo: "项目办公室",
  sup: "项目督导",
  lead: "负责人",
  contributor: "协作者",
  viewer: "只读",
};

export type ProjectAccountOption = {
  username: string;
  displayName: string;
};

export type LedgerItem = {
  id: string;
  type: LedgerType;
  state: LedgerState;
  statement: string;
  source: string;
  nextValidation: string;
};

export type ProjectAction = {
  id: string;
  version?: number;
  task: string;
  owner: string;
  startDate: string;
  dueDate: string;
  milestoneId: string;
  dependsOn: string[];
  progress: number;
  deliverable: string;
  status: "todo" | "doing" | "done" | "blocked";
  sourceType?: string;
  sourceId?: string;
  itemType?: string;
  priority?: string;
};

export type ProjectMilestone = {
  id: string;
  title: string;
  startDate: string;
  dueDate: string;
  owner: string;
  deliverable: string;
  status: "planned" | "doing" | "done" | "blocked";
};

export type ProjectVerification = {
  signal: string;
  baseline: string;
  target: string;
  reviewDate: string;
  correction: string;
};

export type ProjectOnboardingPath = "unclear" | "challenge" | "execute" | "";

export type ProjectOnboardingTurn = {
  id: string;
  role: "forge" | "user";
  content: string;
  createdAt: string;
};

export type ProjectOnboarding = {
  path: ProjectOnboardingPath;
  turns: ProjectOnboardingTurn[];
  organized: LedgerItem[];
  readyForDraft: boolean;
  draft: {
    name: string;
    currentJudgment: string;
    majorContradiction: string;
    managementDecision: string;
  };
  completed: boolean;
};

export type ProjectHub = {
  lifecycle?: import('../../lib/projects/collaboration').ProjectLifecycle;
  id: string;
  version: number;
  workspaceId: string;
  name: string;
  workspaceType: "forge" | "delivery";
  source: "blank" | "workbench" | "quickstart" | "rookie" | "forge";
  templateSource: { id: string; version: number } | null;
  status: "framing" | "validating" | "executing" | "reviewing" | "closed";
  currentJudgment: string;
  majorContradiction: string;
  managementDecision: string;
  evidence: LedgerItem[];
  actions: ProjectAction[];
  milestones: ProjectMilestone[];
  verification: ProjectVerification;
  onboarding: ProjectOnboarding;
  ownerUsername: string;
  accessRole: ProjectRole;
  hasDirectAccess?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ProjectForgeSuggestion = {
  diagnosis: string;
  concretePrompt: string;
  questions: string[];
  judgmentDraft: string;
  majorContradictionDraft: string;
  decisionQuestion: string;
  evidence: Array<{
    type: LedgerType;
    statement: string;
    source: string;
    nextValidation: string;
  }>;
  actions: Array<{
    task: string;
    owner: string;
    dueDate: string;
    deliverable: string;
  }>;
  verification: ProjectVerification;
};

export type ProjectDeliveryPlan = {
  rationale: string;
  actions: Array<{
    task: string;
    owner: string;
    startDate: string;
    dueDate: string;
    milestoneId: string;
    dependsOn: string[];
    deliverable: string;
  }>;
  milestones: Array<{
    id: string;
    title: string;
    startDate: string;
    dueDate: string;
    owner: string;
    deliverable: string;
  }>;
  assumptions: string[];
};

export type ProjectOnboardingResult = {
  reply: string;
  nextQuestion: string;
  readyForDraft: boolean;
  organized: Array<{
    type: LedgerType;
    statement: string;
    source: string;
    nextValidation: string;
  }>;
  projectDraft: {
    name: string;
    currentJudgment: string;
    majorContradiction: string;
    managementDecision: string;
  };
};
