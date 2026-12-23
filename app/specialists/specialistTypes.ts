import type { ForgeSkillReceipt } from "../ai/forgeSkillTypes";

export type SpecialistMode = "recruitment" | "compensation";

export type RecruitmentSubmodule =
  | "job-profile"
  | "resume-inbox"
  | "talent-library"
  | "job-library"
  | "recruitment-dashboard"
  | "recruitment-strategy";

export type CompensationSubmodule =
  | "incentive"
  | "band"
  | "adjustment"
  | "structure-analysis"
  | "data-analysis"
  | "governance"
  | "payroll-audit"
  | "historical-salary-analysis"
  | "job-grade-modeling";

export type SpecialistSubmodule = RecruitmentSubmodule | CompensationSubmodule;
export type SpecialistInput = Record<string, string>;

export type SpecialistAttachment = {
  name: string;
  size: number;
  mimeType: string;
  excerpt: string;
  content: string;
  locations: string[];
};

export type RecruitmentLibraryKind = "job" | "talent";

export type RecruitmentLibraryRecord = {
  id: string;
  kind: RecruitmentLibraryKind;
  title: string;
  summary: string;
  status: "draft" | "active" | "archived";
  linkedJobIds: string[];
  sourceSubmodule: string;
  payload: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type DecisionBasis = {
  conclusion: string;
  confirmedFacts: string[];
  professionalRules: string[];
  assumptions: string[];
  rejectedAlternatives: Array<{ option: string; reason: string }>;
  unknowns: string[];
  changeConditions: string[];
  confidence: "high" | "medium" | "low";
};

export type DeliverableTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

export type SpecialistResult = {
  kind: SpecialistMode;
  submodule: SpecialistSubmodule;
  title: string;
  directAnswer: string;
  status: "ready" | "need_evidence" | "human_review";
  basis: DecisionBasis;
  deliverable: {
    code: string;
    title: string;
    subtitle: string;
    summaryFields: Array<{ label: string; value: string }>;
    sections: Array<{ title: string; items: string[] }>;
    tables: DeliverableTable[];
    decisionBoundary: string;
  };
  cautions: string[];
  questionsToConfirm: string[];
  nextAction: string;
};

export type SpecialistApiResponse = {
  result?: SpecialistResult;
  skill?: ForgeSkillReceipt;
  configured?: boolean;
  error?: string;
};

export type SpecialistField = {
  key: string;
  label: string;
  hint: string;
  placeholder: string;
  required?: boolean;
  rows?: number;
  options?: Array<{ value: string; label: string }>;
};
