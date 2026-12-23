export type RookieScenario =
  | "recruitment"
  | "performance"
  | "employee_relation"
  | "training"
  | "other";

export type RookieInput = {
  task: string;
  background: string;
  expectedResult: string;
  deadline: string;
  stakeholders: string;
  notes: string;
};

export type RookieCoachResult = {
  scenario: RookieScenario;
  scenarioLabel: string;
  taskRestatement: string;
  completion: number;
  mentorNote: string;
  confirmedFacts: string[];
  hypotheses: string[];
  missingInformation: string[];
  nextQuestions: string[];
  actionPlan: Array<{
    step: string;
    action: string;
    owner: string;
    output: string;
  }>;
  recruitment?: {
    readiness: "need_clarification" | "ready_for_profile" | "profile_draft";
    whyHire: string;
    businessProblem: string;
    result3Months: string;
    result6To12Months: string;
    mustHaves: Array<{
      requirement: string;
      evidence: string;
      verification: string;
    }>;
    relaxable: string[];
    redLines: string[];
    sourcingDirection: string[];
    interviewerSplit: string[];
  };
  taskCard: {
    goal: string;
    currentJudgment: string;
    nextAction: string;
    deliverables: string[];
    checkpoints: string[];
    cautions: string[];
  };
};
