import { isActiveUserRole, type ActiveUserRole } from "./roles";

const tenantOwners = ["owner", "site_admin"] as const;
const administrators = [...tenantOwners, "hrvp"] as const;
const hrOperators = [...administrators, "hr_specialist"] as const;
const recruitmentOperators = [...hrOperators, "recruitment_specialist"] as const;

const capabilities = {
  "tenant.integrations.configure": tenantOwners,
  "assessment.governance": tenantOwners,
  "recruitment.workbench.operate": recruitmentOperators,
  "talentMap.manage": hrOperators,
  "employee.master.reconcileHire": recruitmentOperators,
  "employee.master.commitProbationOutcome": hrOperators,
  "probation.hr.manage": hrOperators,
  "recruitment.hire.overrideRevokedBgCheck": administrators,
  "recruitment.offer.handoverOperate": hrOperators,
  "qualification.workspace.adminWrite": hrOperators,
  "qualification.self.read": [...hrOperators, "department_manager", "member"],
  "qualification.review.fallbackDecide": hrOperators,
  "talentMap.action.reassignOrSignFallback": [...hrOperators, "department_manager"],
  "hrBot.monitor.view": tenantOwners,
  "hrBot.leaveBalance.manage": [...tenantOwners, "hr_specialist"],
} as const satisfies Record<string, readonly ActiveUserRole[]>;

export type CapabilityKey = keyof typeof capabilities;

export function hasCapability(role: unknown, capability: CapabilityKey): boolean {
  return isActiveUserRole(role) && capabilities[capability].some(allowed => allowed === role);
}
