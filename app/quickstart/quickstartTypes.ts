export type ThinkMode =
  | "clarify"
  | "challenge"
  | "options"
  | "evidence";

export type ReasoningDepth = "focused" | "deep" | "max";

export type QuickStartInput = {
  task: string;
  objective: string;
  whyNow: string;
  initialJudgment: string;
  basis: string;
  uncertainty: string;
  constraints: string;
};

export type ThinkingOption = {
  id: string;
  title: string;
  suitableWhen: string;
  actions: string[];
  tradeoff: string;
  validation: string;
};

export type ThinkResult = {
  taskType: "diagnosis" | "execution" | "exploration";
  taskTypeReason: string;
  restatement: string;
  confirmedInputs: string[];
  assumptions: string[];
  blindSpots: string[];
  alternativeHypotheses: Array<{
    title: string;
    whyPossible: string;
    validation: string;
  }>;
  questions: string[];
  options: ThinkingOption[];
  evidenceChecks: Array<{
    claim: string;
    currentState: "supported" | "unsupported" | "unknown";
    neededEvidence: string;
  }>;
  challenge: string;
  nextAction: string;
  weakestAssumption?: string;
  whatChanged?: string;
  questionRationale?: string;
  grillStatus?: "continue" | "ready_to_act" | "need_evidence";
  confidence?: number;
};

export type GrillRound = {
  id: string;
  answer: string;
  result: ThinkResult;
};

export type HumanDecision = {
  selectedOptionIds: string[];
  finalDecision: string;
  reason: string;
  rejectedAdvice: string;
  verificationPlan: string;
  confirmed: boolean;
};

export type ToolPack = {
  title: string;
  purpose: string;
  humanDecision: string;
  usageNotes: string[];
  preparation: string[];
  executionSteps: Array<{
    step: string;
    action: string;
    owner: string;
    output: string;
  }>;
  sections: Array<{
    title: string;
    objective: string;
    prompts: Array<{
      prompt: string;
      followUp: string;
      evidenceToCapture: string;
    }>;
  }>;
  recordFields: string[];
  completionCheck: string[];
  cautions: string[];
  nextAction: string;
};
