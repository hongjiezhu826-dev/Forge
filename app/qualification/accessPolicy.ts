import { hasCapability } from "../auth/capabilities";

export type QualificationOwnerRole = "owner" | "site_admin" | "hrvp" | "hr_specialist";

export function hasQualificationOwnerAuthority(role: string): role is QualificationOwnerRole {
  return hasCapability(role, "qualification.workspace.adminWrite");
}
