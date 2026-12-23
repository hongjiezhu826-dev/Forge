import { hasCompensationPermissions, type UserRole } from "../../auth/roles";
import type { AccessManifest } from "../../auth/accessTypes";

export function analyticsSections(role: UserRole, manifest: AccessManifest) {
  if (role === "visitor") return [];
  const sections: { value: "pay" | "funnel" | "org"; label: string }[] = [];
  if (hasCompensationPermissions(role)) sections.push({ value: "pay", label: "薪资总盘" });
  if (manifest.capabilities.recruitment.canView && (
    manifest.scopeSummary.includes("recruitment:all-members") || manifest.scopeSummary.includes("recruitment:managed-departments")
  )) sections.push({ value: "funnel", label: "招聘漏斗" });
  if (role !== "recruitment_specialist") sections.push({ value: "org", label: "组织资格" });
  return sections;
}
