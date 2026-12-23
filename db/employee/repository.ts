import type { EmployeeAccessInputs, EmployeeChangeRequest, EmployeeGovernanceAccess, EmployeeGovernanceActor, EmployeeGovernanceRows, EmployeeOrganizationSelection, EmployeeRecord, EmployeeScopeCoordinates, HiredCandidateProjectionSource } from "./types";
import { requireTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { createTenantEmployeeRepository } from "./tenantRepository";

export type EmployeePersistenceCommand =
  | { type: "grant-hrbp-scope" | "revoke-hrbp-scope" | "grant-manager-scope" | "revoke-manager-scope" | "revoke-account-scopes"; input: Record<string, unknown> }
  | { type: "create" | "update" | "review-change" | "trash" | "restore" | "purge"; input: Record<string, unknown> }
  | { type: "sync-hired-candidate" | "sync-qualification"; input: Record<string, unknown> }
  | { type: "bulk-import"; input: { actorUsername: string; now: string; items: Array<{ row: number; mode: "create" | "update"; employee: EmployeeRecord; expectedVersion?: number; before?: EmployeeRecord | null }> } }
  | { type: "submit-change"; input: { request: EmployeeChangeRequest; actorUsername: string; before: EmployeeRecord; after: EmployeeRecord; now: string } };

export type EmployeeRepository = {
  findById(id: string): Promise<EmployeeRecord | null>;
  listVisible(access: EmployeeGovernanceAccess): Promise<EmployeeRecord[]>;
  insert(input: EmployeeRecord): Promise<EmployeeRecord>;
  update(id: string, expectedVersion: number, patch: Partial<EmployeeRecord>, updatedAt?: string): Promise<EmployeeRecord>;
  findChangeRequest(id: string): Promise<EmployeeChangeRequest | null>;
  loadAccessInputs(actor: EmployeeGovernanceActor): Promise<EmployeeAccessInputs>;
  loadActiveHrbpResponsibilityScopes(actor: EmployeeGovernanceActor): Promise<EmployeeScopeCoordinates[]>;
  loadGovernanceRows(input: { actorUsername: string; elevated: boolean; includeScopes: boolean }): Promise<EmployeeGovernanceRows>;
  findActiveAccount(input: { userId: string; username?: never } | { username: string; userId?: never }): Promise<EmployeeGovernanceActor | null>;
  findAccountById(userId: string): Promise<EmployeeGovernanceActor | null>;
  findActiveOrganizationByIds(centerId: string, departmentId: string): Promise<EmployeeOrganizationSelection | null>;
  findActiveOrganizationsByLabels(rows: readonly Pick<EmployeeOrganizationSelection, "centerName" | "departmentName">[]): Promise<ReadonlyMap<number, EmployeeOrganizationSelection>>;
  findByEmployeeNos(employeeNos: readonly string[]): Promise<EmployeeRecord[]>;
  findHiredCandidateSource(applicationId: string): Promise<HiredCandidateProjectionSource | null>;
  findBySourceApplicationId(applicationId: string): Promise<EmployeeRecord | null>;
  findBySourceCandidateId(candidateId: string): Promise<EmployeeRecord | null>;
  findQualificationTarget(employeeRecordId: string): Promise<EmployeeRecord | null>;
  apply(command: EmployeePersistenceCommand): Promise<Record<string, unknown> | null>;
};


/** Compatibility factory: all executable persistence lives in the scoped repository. */
export function createEmployeeRepository(database: D1Database, accountGroup?: TenantScope | null): EmployeeRepository {
  return createTenantEmployeeRepository(database, requireTenantScope({ accountGroup }));
}
