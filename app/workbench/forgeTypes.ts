export type HrRelevance =
  | "unreviewed"
  | "hr_led"
  | "joint"
  | "business_led"
  | "non_hr"
  | "insufficient_evidence";

export type EvidenceState = "confirmed" | "pending" | "refuted";
export type EvidencePosition = "supports_hr" | "supports_business" | "neutral";

export type EvidenceRow = {
  id: string;
  claim: string;
  sourceType: string;
  sourceDetail: string;
  position: EvidencePosition;
  state: EvidenceState;
  owner: string;
  validationTask: string;
};

export type HypothesisRow = {
  id: string;
  title: string;
  category: string;
  evidenceFor: string;
  evidenceAgainst: string;
  validationTask: string;
  owner: string;
  status: EvidenceState;
};

export type CausalityDecision = {
  classification: HrRelevance;
  confidence: number;
  rationale: string;
  causalChain: string;
  hrRole: string;
  businessOwner: string;
  falsifiers: string[];
  confirmedByHuman: boolean;
  reviewedAt: string;
};

export type RouteDecision = {
  primary: string;
  secondary: string[];
  rationale: string;
};

export type Contradiction = {
  id: string;
  title: string;
  facts: string;
  rootCause: string;
  businessImpact: string;
  priority: "P1" | "P2" | "P3";
};

export type LeverRow = {
  id: string;
  name: string;
  contradictionId: string;
  problemSolved: string;
  owner: string;
  expectedResult: string;
  risk: string;
  pilotScope: string;
};

export type MechanismRow = {
  id: string;
  leverId: string;
  object: string;
  metric: string;
  standard: string;
  dataSource: string;
  cadence: string;
  accountable: string;
  responsible: string;
  trigger: string;
  action: string;
  escalation: string;
  exceptionRule: string;
  resultApplication: string;
  review: string;
  successSignal: string;
};

export type PilotAction = {
  id: string;
  action: string;
  owner: string;
  dueDate: string;
  status: "未开始" | "进行中" | "已完成" | "已阻塞";
  resultSignal: string;
  reviewNote: string;
};

export type AiDecisionSnapshot = {
  stage: number;
  summary: string;
  classification: HrRelevance;
  confidence: number;
  rationale: string;
  createdAt: string;
};

export type DiagnosticIntent =
  | "explore"
  | "converge"
  | "levers"
  | "mechanism"
  | "tools";

export type DiagnosticTurn = {
  id: string;
  userMessage: string;
  aiSummary: string;
  judgmentChange: string;
  challenge: string;
  nextQuestion: string;
  questionRationale: string;
  sourceNotes: string[];
  classification: HrRelevance;
  confidence: number;
  intent: DiagnosticIntent;
  createdAt: string;
};

export type HumanReviewState = {
  factsConfirmedAt: string;
  primaryContradictionId: string;
  contradictionConfirmedAt: string;
  decisionConfirmedAt: string;
};

export type ProjectMaterial = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  addedAt: string;
  status: "ready" | "error";
  excerpt: string;
  locations: string[];
};

export type MethodRecommendation = {
  name: string;
  problemSolved: string;
  whyFit: string;
  applicationSteps: string[];
  boundary: string;
  supportingMethods: Array<{
    name: string;
    purpose: string;
  }>;
};

export type GeneratedTool = {
  id: string;
  name: string;
  purpose: string;
  decisionSupported: string;
  owner: string;
  cadence: string;
  usageRule: string;
  fields: string[];
  prefilledRows: string[][];
};

export type AiLeverCandidate = {
  name: string;
  problemSolved: string;
  whyNow: string;
  evidenceBasis: string[];
  expectedImpact: string;
  controllability: "high" | "medium" | "low";
  prerequisite: string;
  keyRisk: string;
  pilotScope: string;
  successSignal: string;
  tradeoff: string;
};

export type LeverCandidate = AiLeverCandidate & {
  id: string;
};

export type SolutionCoCreation = {
  phase: "diagnosis" | "lever" | "mechanism" | "tools" | "ready";
  candidates: LeverCandidate[];
  selectedCandidateId: string;
  selectionNote: string;
  updatedAt: string;
};

export type MaterialPayload = ProjectMaterial & {
  content: string;
};

export type ForgeProject = {
  version: 2;
  id: string;
  updatedAt: string;
  projectName: string;
  businessUnit: string;
  owner: string;
  currentResult: string;
  targetResult: string;
  gapLocation: string;
  urgency: string;
  impact: string;
  evidence: EvidenceRow[];
  hypotheses: HypothesisRow[];
  causality: CausalityDecision;
  route: RouteDecision;
  contradictions: Contradiction[];
  managementDecision: string;
  levers: LeverRow[];
  mechanisms: MechanismRow[];
  pilotActions: PilotAction[];
  selectedArtifacts: string[];
  aiHistory: AiDecisionSnapshot[];
  materials: ProjectMaterial[];
  diagnosticTurns: DiagnosticTurn[];
  humanReview: HumanReviewState;
  methodology: MethodRecommendation;
  generatedTools: GeneratedTool[];
  solutionCoCreation: SolutionCoCreation;
};

export type AiFieldSuggestion = {
  field: string;
  value: string;
  reason: string;
};

export type AiForgeAnalysis = {
  summary: string;
  judgmentChange: string;
  decision: {
    classification: HrRelevance;
    confidence: number;
    rationale: string;
    causalChain: string;
    hrRole: string;
    businessOwner: string;
    falsifiers: string[];
  };
  evidenceReview: Array<{
    claim: string;
    evidenceState: "fact" | "hypothesis" | "missing";
    supportingEvidence: string;
    counterEvidence: string;
    nextValidation: string;
  }>;
  questions: string[];
  questionRationale?: string;
  route: {
    primary: string;
    secondary: string[];
    rationale: string;
  };
  contradictions: Array<{
    title: string;
    facts: string;
    rootCause: string;
    businessImpact: string;
    priority: "P1" | "P2" | "P3";
  }>;
  leverCandidates: AiLeverCandidate[];
  mechanisms: Array<{
    lever: string;
    problemSolved: string;
    object: string;
    metric: string;
    standard: string;
    cadence: string;
    responsible: string;
    trigger: string;
    escalation: string;
    resultApplication: string;
    successSignal: string;
  }>;
  methodology: MethodRecommendation;
  artifacts: Array<{
    name: string;
    purpose: string;
    decisionSupported: string;
    owner: string;
    cadence: string;
    usageRule: string;
    fields: string[];
    prefilledRows: string[][];
  }>;
  suggestions: AiFieldSuggestion[];
  nextAction: string;
};

export const sourceOptions = [
  "经营 / 财务数据",
  "人员 / 组织数据",
  "制度与执行记录",
  "业务流程",
  "访谈与关键事件",
  "同范围对照数据",
  "外部市场 / 客户事实",
] as const;

export const hypothesisCategories = [
  "市场 / 客户",
  "战略 / 产品",
  "资源 / 财务",
  "流程 / 权责",
  "组织 / 协同",
  "能力 / 人才",
  "干部 / 管理",
  "绩效 / 激励",
] as const;

export const routeOptions = [
  ["A", "诊断与问题收敛", "事实 → 假设 → 交叉验证 → 主要矛盾"],
  ["B", "体系架构与标准建模", "价值链 → 标准 → 分级 → 证据"],
  ["C", "机制设计与规则治理", "对象 → 规则 → 触发 → 应用"],
  ["D", "参数建模与测算", "基准 → 参数 → 情景 → 风险"],
  ["E", "人才与干部发展", "关键任务 → 里程碑 → 验收"],
  ["F", "HRBP 解决方案集成", "业务差距 → 关键战役 → 项目组合"],
  ["G", "工具化与产品化交付", "场景 → 字段 → 规则 → 工具"],
  ["H", "外部研究与合规", "法规 / 市场事实 → 风险边界"],
] as const;

export const leverOptions = [
  "流程 SOP",
  "组织与权责",
  "目标与绩效",
  "干部辅导",
  "人才选用",
  "激励规则",
  "协同节奏",
  "数据看板",
] as const;

export const artifactOptions = [
  {
    id: "intervention",
    name: "HR 介入判定表",
    description: "保留归因结论、证据、反证、置信度和责任边界。",
  },
  {
    id: "evidence",
    name: "证据—假设—反证台账",
    description: "逐条记录事实、待验证假设和下一步取证任务。",
  },
  {
    id: "interview",
    name: "数据需求与访谈采集表",
    description: "按缺口生成数据需求、访谈追问和责任人。",
  },
  {
    id: "mechanism",
    name: "机制运行表",
    description: "把每个抓手拆到标准、节奏、触发、升级和结果应用。",
  },
  {
    id: "pilot",
    name: "试点推进与复盘表",
    description: "用真实动作、期限、结果信号和复盘意见跑样板。",
  },
] as const;

function id() {
  return crypto.randomUUID();
}

export function createEmptyProject(): ForgeProject {
  return {
    version: 2,
    id: id(),
    updatedAt: new Date().toISOString(),
    projectName: "",
    businessUnit: "",
    owner: "",
    currentResult: "",
    targetResult: "",
    gapLocation: "",
    urgency: "",
    impact: "",
    evidence: [
      {
        id: id(),
        claim: "",
        sourceType: "经营 / 财务数据",
        sourceDetail: "",
        position: "neutral",
        state: "pending",
        owner: "",
        validationTask: "",
      },
      {
        id: id(),
        claim: "",
        sourceType: "人员 / 组织数据",
        sourceDetail: "",
        position: "neutral",
        state: "pending",
        owner: "",
        validationTask: "",
      },
    ],
    hypotheses: [
      {
        id: id(),
        title: "",
        category: "市场 / 客户",
        evidenceFor: "",
        evidenceAgainst: "",
        validationTask: "",
        owner: "",
        status: "pending",
      },
      {
        id: id(),
        title: "",
        category: "组织 / 协同",
        evidenceFor: "",
        evidenceAgainst: "",
        validationTask: "",
        owner: "",
        status: "pending",
      },
    ],
    causality: {
      classification: "unreviewed",
      confidence: 0,
      rationale: "",
      causalChain: "",
      hrRole: "",
      businessOwner: "",
      falsifiers: [],
      confirmedByHuman: false,
      reviewedAt: "",
    },
    route: {
      primary: "A",
      secondary: ["C", "G"],
      rationale: "",
    },
    contradictions: [
      {
        id: id(),
        title: "",
        facts: "",
        rootCause: "",
        businessImpact: "",
        priority: "P1",
      },
    ],
    managementDecision: "",
    levers: [],
    mechanisms: [],
    pilotActions: [
      {
        id: id(),
        action: "",
        owner: "",
        dueDate: "",
        status: "未开始",
        resultSignal: "",
        reviewNote: "",
      },
    ],
    selectedArtifacts: artifactOptions.map((item) => item.id),
    aiHistory: [],
    materials: [],
    diagnosticTurns: [],
    humanReview: {
      factsConfirmedAt: "",
      primaryContradictionId: "",
      contradictionConfirmedAt: "",
      decisionConfirmedAt: "",
    },
    methodology: {
      name: "",
      problemSolved: "",
      whyFit: "",
      applicationSteps: [],
      boundary: "",
      supportingMethods: [],
    },
    generatedTools: [],
    solutionCoCreation: {
      phase: "diagnosis",
      candidates: [],
      selectedCandidateId: "",
      selectionNote: "",
      updatedAt: "",
    },
  };
}
