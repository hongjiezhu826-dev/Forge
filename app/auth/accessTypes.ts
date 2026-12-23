import type { UserRole } from "./roles";

export const CAPABILITY_IDS = [
  "operations",
  "projects",
  "knowledge",
  "knowledge.governance",
  "recruitment",
  "compensation",
  "compensation.job-grades",
  "performance",
  "qualification",
  "accounts.governance",
  "employees.governance",
  "ai.runs",
  "ai.execute",
  "talent",
  "talentMap",
  "probation",
] as const;

export type CapabilityId = typeof CAPABILITY_IDS[number];
export type AccessState =
  | "available"
  | "read-only"
  | "request-access"
  | "temporarily-closed";

export type CapabilityAccess = {
  state: AccessState;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  reason: string;
};

export type AccessManifest = {
  /** Display role from the authenticated account and its active membership. */
  role: UserRole;
  scopeSummary: string;
  qualificationFormalReview?: boolean;
  capabilities: Record<CapabilityId, CapabilityAccess>;
};

export function canEnter(manifest: AccessManifest, capability: CapabilityId) {
  const entry = manifest.capabilities[capability];
  return Boolean(entry && entry.state !== "request-access");
}

export function canViewProtectedData(manifest: AccessManifest, capability: CapabilityId) {
  return manifest.capabilities[capability].canView;
}

export function canWrite(manifest: AccessManifest, capability: CapabilityId) {
  const access = manifest.capabilities[capability];
  return access.state === "available" && (access.canCreate || access.canEdit || access.canDelete);
}
