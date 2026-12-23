import type { CapabilityId } from "./accessTypes";

export type ModuleAvailability = "available" | "temporarily-closed" | "removed";

export const MODULE_AVAILABILITY: Readonly<Record<CapabilityId, ModuleAvailability>> = {
  operations: "available",
  projects: "available",
  knowledge: "available",
  "knowledge.governance": "available",
  recruitment: "available",
  compensation: "removed",
  "compensation.job-grades": "removed",
  performance: "removed",
  qualification: "available",
  "accounts.governance": "available",
  "employees.governance": "available",
  "ai.runs": "available",
  "ai.execute": "available",
  talent: "available",
  talentMap: "available",
  probation: "available",
};
