export type ForgeRouteCode =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H";

export type ForgeSkillSurface =
  | "quickstart"
  | "workbench"
  | "rookie"
  | "qa"
  | "recruitment"
  | "compensation";

export type ForgeDepth = "L0" | "L1" | "L2" | "L3";

export type ForgeDomain =
  | "organization-diagnosis"
  | "hr-planning"
  | "performance"
  | "compensation"
  | "job-qualification"
  | "talent-development"
  | "recruitment"
  | "workforce-planning"
  | "hr-digitalization"
  | "employee-relations"
  | "hr-operations"
  | "change-management"
  | "people-analytics";

export type ForgeWorkMode =
  | "single-domain"
  | "multi-domain"
  | "artifact-only";

export type ForgeDecisionMode = "evidence-first" | "personal-overlay";

export type ForgeFlag =
  | "evidence"
  | "legal"
  | "external-research"
  | "artifact";

export type ForgePhilosophyLoad =
  | "constitution-only"
  | "operating-checklist"
  | "theory-domain";

export type ForgeSkillReference = {
  id: string;
  title: string;
};

export type ForgeKnowledgeReceipt = {
  background: ForgeSkillReference[];
  cases: ForgeSkillReference[];
  methods: ForgeSkillReference[];
};

export type ForgeLegalTrace = {
  triggered: boolean;
  reasons: string[];
  requiresJurisdiction: boolean;
};

export type ForgeKernelTrace = {
  depth: ForgeDepth;
  domains: ForgeDomain[];
  workMode: ForgeWorkMode;
  decisionMode: ForgeDecisionMode;
  decisionModeReason: string;
  flags: ForgeFlag[];
  philosophyLoad: ForgePhilosophyLoad;
  legal: ForgeLegalTrace;
};

export type ForgeSkillReceipt = {
  name: "FORGE HR OS";
  version: "4.1.0";
  kernel: {
    snapshot: "private-full";
    contractVersion: "forge-kernel-trace/v1";
  };
  hash: string;
  routeProfile: ForgeRouteCode;
  references: ForgeSkillReference[];
  knowledge: ForgeKnowledgeReceipt;
  surface: ForgeSkillSurface;
  trace: ForgeKernelTrace;
};
