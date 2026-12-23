import type { AccountGroupContext } from "../accountGroupTypes";
import type { UserRole } from "../../app/auth/roles";

export type EmployeeAccountRole = UserRole;

export type EmployeeGovernanceSession = {
  userId: string;
  username: string;
  role: EmployeeAccountRole;
  accountGroup?: AccountGroupContext;
};

export type FormalQualificationSource = {
  canOpenSource?: boolean;
  caseId:string;standardId:string;standardVersion:string;targetLevel:string;decision:'pass'|'not_pass';decidedAt:string;
};
export type EmployeeRecord = {
  formalQualificationSources?: FormalQualificationSource[];
  rosterNumber?: { value: string; verified: boolean };
  id: string; employeeNo: string; name: string; email: string;
  centerId: string; centerName: string; departmentId: string; departmentName: string;
  position: string; jobLevel: string; hireDate: string;
  employmentStatus: "probation" | "active" | "leave" | (string & {});
  currentSalary: number | null; salaryCurrency: string; fixedSalary: number | null; performanceSalary: number | null; hasCommission: boolean;
  salaryStandard: string; currentJobGrade: string; qualificationLevel: string; qualificationResult: string;
  qualificationHistory: unknown[]; qualificationMaterials: unknown[]; idpPlan: Record<string, unknown> | null; idpProgress: number;
  performanceHistory: unknown[]; talentReviews: unknown[];
  sourceCandidateId: string; sourceApplicationId: string; qualificationEmployeeId: string;
  version: number; status: "active" | "deleted"; deletedAt: string; deletedBy: string;
  createdBy: string; createdAt: string; updatedBy: string; updatedAt: string;
};

export type EmployeeChangeRequest = {
  rosterFieldsLocked?: boolean;
  id: string; employeeId: string; employeeName: string; requestedBy: string; requestorRole: string; businessUnitScope: string;
  baseVersion: number; patch: Partial<EmployeeRecord>; reason: string; status: "pending" | "approved" | "rejected";
  reviewedBy: string; reviewedAt: string; reviewNote: string; createdAt: string; updatedAt: string;
};

export type EmployeeAuditEvent = {
  id: string; employeeId: string; actorUsername: string; action: string; detail: string;
  beforeSnapshot: Record<string, unknown>; afterSnapshot: Record<string, unknown>; createdAt: string;
};

export type EmployeeHrbpScope = {
  id: string; username: string; centerId: string; centerName: string; departmentId: string; departmentName: string;
  status: "active" | "revoked"; assignedBy: string; createdAt: string; updatedAt: string;
};

export type EmployeeManagerScope = {
  id: string; userId: string; username: string; centerId: string; centerName: string; departmentId: string; departmentName: string;
  status: "active" | "revoked"; assignedByUserId: string; assignedBy: string; createdAt: string; updatedAt: string;
};

export type EmployeeGovernanceAccess = {
  canManageSalary: boolean;
  rosterManaged?: boolean;
  canView: boolean; canCreate: boolean; canEditDirectly: boolean; canSubmitChanges: boolean; canDelete: boolean;
  canRestore: boolean; canApprove: boolean; canManageScopes: boolean; departmentManagerReadOnly: boolean;
  scopes: Array<Pick<EmployeeHrbpScope, "centerId" | "departmentId" | "centerName" | "departmentName">>;
  legacyReadOnly: boolean; legacyBusinessUnits: string[]; businessUnits: string[];
};

export type EmployeeGovernanceSnapshot = {
  access: EmployeeGovernanceAccess; employees: EmployeeRecord[]; trash: EmployeeRecord[]; requests: EmployeeChangeRequest[];
  audit: EmployeeAuditEvent[]; scopes: EmployeeHrbpScope[]; managerScopes: EmployeeManagerScope[];
};

export type EmployeeBulkImportRow = {
  sourceRow: number; employeeNo: string; name: string; centerName: string; departmentName: string;
  position?: string; jobLevel?: string; currentJobGrade?: string; hireDate?: string; employmentStatus?: string; email?: string;
  currentSalaryYuan?: string | number; salaryCurrency?: string; fixedSalaryYuan?: string | number; performanceSalaryYuan?: string | number;
  hasCommission?: string | boolean | number; qualificationLevel?: string; qualificationResult?: string; idpProgress?: string | number;
};

export type EmployeeGovernanceActor = { id: string; username: string; role: EmployeeAccountRole };
export type EmployeeGovernanceContext = { actor: EmployeeGovernanceActor | null; access: EmployeeGovernanceAccess };
export type EmployeeOrganizationSelection = Pick<EmployeeRecord, "centerId" | "centerName" | "departmentId" | "departmentName">;
export type EmployeeGovernanceRows = { employees: EmployeeRecord[]; requests: EmployeeChangeRequest[]; audit: EmployeeAuditEvent[]; scopes: EmployeeHrbpScope[]; managerScopes: EmployeeManagerScope[] };
export type EmployeeScopeCoordinates = Pick<EmployeeHrbpScope, "centerId" | "departmentId" | "centerName" | "departmentName">;
export type EmployeeAccessInputs = {
  activeHrbpScopes: EmployeeScopeCoordinates[]; activeManagerScopes: EmployeeScopeCoordinates[];
  legacyHrbpMemberships: Array<{ role: "hrbp"; businessUnit: string; status: "active" }>;
  organizationCenters: Array<{ id: string; label: string; status: string }>;
  hasAnyConfiguredHrbpScope: boolean;
};
export type HiredCandidateProjectionSource = {
  candidateId: string; applicationId: string; name: string; email: string; currentTitle: string;
  centerName: string; departmentName: string; requisitionTitle: string;
};

export type QualificationProjectionInput = {
  employees: Array<{
    id: string;
    employeeRecordId?: string;
    qualificationHistory?: Array<{ id?: string; level?: unknown; conclusion?: unknown; decidedAt?: unknown }>;
    materials?: unknown[];
  }>;
  reviews: Array<{ employeeId: string; status?: unknown; conclusion?: unknown; updatedAt?: unknown }>;
  idps: Array<{ employeeId: string; actions?: Array<{ progress?: unknown }>; updatedAt?: unknown }>;
};
