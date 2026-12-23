import { env } from "cloudflare:workers";
import { accountGroupError, requireTenantScope } from "../app/auth/accountGroupContext";

import { unexpectedDomainError } from "../lib/server/httpErrors";
import { createEmployeeGovernancePolicy, employeeWithinScope } from "./employee/policy";
import { syncQualificationWorkspaceToEmployees as syncQualification } from "./employee/projections";
import { syncHiredEmployeeProjection } from "./employee/hiredProjection";
import { createEmployeeRepository } from "./employee/repository";
import { createEmployeeQueries } from "./employee/queries";
import { employeeDirectorySettings, type EmployeeDirectory } from "./employee/archiveRoster";
import { employeeReviewLocations } from "./talentMap/internalRead";
import { employeeProbationTargets } from "./probation/people";
import { employeeFormalQualifications } from "./employee/formalQualificationSources";
import { createTenantEmployeeRepository } from "./employee/tenantRepository";
import type { TenantScope } from "./accountGroupTypes";
import { createEmployeeGovernanceQueryService, createEmployeeGovernanceService, normalizeEmployeePatch as normalizePatch, resolveEmployeeGovernanceAccess, resolveEmployeeHrbpResponsibilityScopes } from "./employee/service";
import { ensureEmployeeSchema } from "./employee/schema";
import type { EmployeeGovernanceSession, QualificationProjectionInput } from "./employee/types";

export { ensureEmployeeSchema, createEmployeeGovernancePolicy, createEmployeeRepository, employeeWithinScope };
export type { EmployeeGovernancePolicy } from "./employee/policy";
export type { EmployeePersistenceCommand, EmployeeRepository } from "./employee/repository";
export type { EmployeeGovernanceService, EmployeeServiceDependencies, EmployeeAccessResolver } from "./employee/service";
export type {
  EmployeeAccessInputs, EmployeeAccountRole, EmployeeAuditEvent, EmployeeBulkImportRow, EmployeeChangeRequest, EmployeeGovernanceAccess,
  EmployeeGovernanceActor, EmployeeGovernanceContext, EmployeeGovernanceRows, EmployeeGovernanceSession, EmployeeGovernanceSnapshot,
  EmployeeHrbpScope, EmployeeManagerScope, EmployeeOrganizationSelection, EmployeeRecord, EmployeeScopeCoordinates, HiredCandidateProjectionSource,
  QualificationProjectionInput,
} from "./employee/types";

function database() {
  const value = (env as { DB?: D1Database }).DB;
  if (!value) throw unexpectedDomainError();
  return value;
}

function accessForDirectory(repository: ReturnType<typeof createEmployeeQueries>, rosterManaged: boolean) {
  return async (session: EmployeeGovernanceSession) => {
    const context = await resolveEmployeeGovernanceAccess(repository, session);
    if (rosterManaged && context.access.canView) {
      return { ...context, access: { ...context.access, rosterManaged: true, canCreate: false } };
    }
    return context;
  };
}

async function governance(session: EmployeeGovernanceSession, directory: EmployeeDirectory = "master") {
  const scope = employeeScope(session);
  const db = database();
  const settings = await employeeDirectorySettings(db, scope.accountGroupId, directory);
  const repository = createTenantEmployeeRepository(db, scope, settings.directory);
  const clock = () => new Date();
  return {
    repository,
    service: createEmployeeGovernanceService({ repository, resolveAccess: accessForDirectory(repository, settings.managed), createPolicy: createEmployeeGovernancePolicy, clock, idFactory: () => crypto.randomUUID() }),
    clock,
  };
}

function employeeScope(session: EmployeeGovernanceSession) {
  const scope = requireTenantScope(session);
  if (scope.actorUserId !== session.userId || scope.actorUsername.toLowerCase() !== session.username.toLowerCase()) {
    throw accountGroupError("ACCOUNT_GROUP_AUTH_REQUIRED", 401, "账号与企业上下文不一致，请重新登录。");
  }
  return scope;
}

async function queryGovernance(session: EmployeeGovernanceSession, directory: EmployeeDirectory = "master") {
  const scope = employeeScope(session);
  const db = database();
  const settings = await employeeDirectorySettings(db, scope.accountGroupId, directory);
  const repository = createEmployeeQueries(db, scope, settings.directory);
  const resolveAccess = accessForDirectory(repository, settings.managed);
  return {
    repository, resolveAccess,
    service: createEmployeeGovernanceQueryService({ repository, resolveAccess, createPolicy: createEmployeeGovernancePolicy }),
  };
}

export async function getEmployeeGovernanceAccess(session: EmployeeGovernanceSession, directory: EmployeeDirectory = "archive") {
  const current = await queryGovernance(session, directory);
  return (await current.resolveAccess(session)).access;
}
export async function getEmployeeHrbpResponsibilityScopes(session: EmployeeGovernanceSession, target?: Pick<EmployeeGovernanceSession, "userId" | "username" | "role">) {
  const current = await queryGovernance(session);
  return resolveEmployeeHrbpResponsibilityScopes(current.repository, target ?? session);
}

export async function listEmployeeGovernance(session: EmployeeGovernanceSession, directory: EmployeeDirectory = "archive") { return (await queryGovernance(session, directory)).service.listEmployeeGovernance(session); }
export async function listEmployeeArchiveDirectory(session: EmployeeGovernanceSession) {
  const snapshot = await listEmployeeGovernance(session);
  const ids = snapshot.employees.map(employee => employee.id);
  const scope = employeeScope(session);
  const db = database();
  const [reviewLocations, probationTargets, employees] = await Promise.all([
    employeeReviewLocations(db, scope, ids),
    employeeProbationTargets(db, scope, ids),
    employeeFormalQualifications(db, scope, snapshot.employees),
  ]);
  return { ...snapshot, employees, reviewLocations, probationTargets };
}

async function hiredMasterId(session: EmployeeGovernanceSession, applicationId: string) {
  const { repository } = await queryGovernance(session);
  const { access } = await resolveEmployeeGovernanceAccess(repository, session);
  if (!access.canView) return null;
  const source = await repository.findHiredCandidateSource(applicationId);
  if (!source) return null;
  const employee = await repository.findBySourceApplicationId(source.applicationId)
    ?? await repository.findBySourceCandidateId(source.candidateId);
  return employee?.status === "active" && createEmployeeGovernancePolicy(access).canRead(employee) ? employee.id : null;
}
export async function visibleHiredEmployeeId(session: EmployeeGovernanceSession, applicationId: string) {
  const id = await hiredMasterId(session, applicationId);
  return id ? visibleEmployeeArchiveId(session, id) : null;
}
export async function visibleEmployeeArchiveId(session: EmployeeGovernanceSession, employeeId: string) {
  if (!employeeId || employeeId.length > 80) return null;
  const archive = await getEmployeeById(session, employeeId);
  return archive?.status === "active" && archive.id === employeeId ? archive.id : null;
}
export async function hiredEmployeeHandoff(session: EmployeeGovernanceSession, applicationId: string) {
  const masterId = await hiredMasterId(session, applicationId);
  if (!masterId) return { employeeId: null, probation: null };
  const [employeeId, [target]] = await Promise.all([
    visibleEmployeeArchiveId(session, masterId),
    employeeProbationTargets(database(), employeeScope(session), [masterId]),
  ]);
  if (!target) return { employeeId, probation: null };
  if ("caseId" in target) return { employeeId, probation: { caseId: target.caseId } };
  return { employeeId, probation: { create: true as const, ...(!employeeId && { employeeId: masterId }) } };
}
export async function grantEmployeeHrbpScope(session: EmployeeGovernanceSession, input: { userId?: unknown; username?: unknown; centerId?: unknown; departmentId?: unknown }) { return (await governance(session)).service.grantEmployeeHrbpScope(session, input); }
export async function revokeEmployeeHrbpScope(session: EmployeeGovernanceSession, scopeId: unknown) { return (await governance(session)).service.revokeEmployeeHrbpScope(session, scopeId); }
export async function grantEmployeeManagerScope(session: EmployeeGovernanceSession, input: { userId?: unknown; centerId?: unknown; departmentId?: unknown }) { return (await governance(session)).service.grantEmployeeManagerScope(session, input); }
export async function revokeEmployeeManagerScope(session: EmployeeGovernanceSession, scopeId: unknown) { return (await governance(session)).service.revokeEmployeeManagerScope(session, scopeId); }
export async function revokeEmployeeScopesForAccountStateChange(session: EmployeeGovernanceSession, targetUserId: unknown) { return (await governance(session)).service.revokeEmployeeScopesForAccountStateChange(session, targetUserId); }
export function normalizeEmployeePatch(input: unknown) { return normalizePatch(input); }
export async function createEmployee(session: EmployeeGovernanceSession, input: unknown) { return (await governance(session, "archive")).service.createEmployee(session, input); }
export async function importEmployees(session: EmployeeGovernanceSession, input: unknown) { return (await governance(session, "archive")).service.importEmployees(session, input); }
export async function updateEmployee(session: EmployeeGovernanceSession, employeeId: string, input: unknown, reason: unknown, expectedVersion?: unknown) { return (await governance(session, "archive")).service.updateEmployee(session, employeeId, input, reason, expectedVersion); }
export async function reviewEmployeeChange(session: EmployeeGovernanceSession, requestId: string, decision: "approved" | "rejected", note: unknown) { return (await governance(session, "archive")).service.reviewEmployeeChange(session, requestId, decision, note); }
export async function moveEmployeeToTrash(session: EmployeeGovernanceSession, employeeId: string) { return (await governance(session, "archive")).service.moveEmployeeToTrash(session, employeeId); }
export async function restoreEmployee(session: EmployeeGovernanceSession, employeeId: string) { return (await governance(session, "archive")).service.restoreEmployee(session, employeeId); }
export async function purgeEmployee(session: EmployeeGovernanceSession, employeeId: string) { return (await governance(session, "archive")).service.purgeEmployee(session, employeeId); }
export async function syncHiredCandidateToEmployee(value: D1Database, applicationId: string, updatedAt: string, hireDate?: string, context?: TenantScope) {
  return syncHiredEmployeeProjection(value, requireTenantScope({ accountGroup: context }), applicationId, updatedAt, hireDate);
}
export async function syncQualificationWorkspaceToEmployees(value: D1Database, workspace: QualificationProjectionInput, actorUsername: string, scope: TenantScope) {
  const repository = createTenantEmployeeRepository(value, scope);
  return syncQualification({ repository, clock: () => new Date(), idFactory: () => crypto.randomUUID() }, workspace, actorUsername);
}
export async function getEmployeeById(session: EmployeeGovernanceSession, employeeId: string, directory: EmployeeDirectory = "archive") { return (await queryGovernance(session, directory)).service.getEmployeeById(session, employeeId); }
