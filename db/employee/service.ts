import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import { includesEmployeeSalary, withoutEmployeeSalary } from "./salaryFields";
import { MAX_EMPLOYEE_IMPORT_ROWS, planEmployeeImport } from "./importPlanner";
import { boundedInteger, clip, numberOrNull, record } from "./mappers";
import { employeeRecyclePurgeDeadline, isEmployeeRecyclePurgeDue } from "./recyclePolicy";
import { employeeForArchive, requestForRoster, requireEditableRosterFields, withoutSystemNumber } from "./rosterFields";
import {
  employeeRoleCapabilities,
  emptyEmployeeGovernanceAccess,
  hrbpAccessFromScopes,
  resolveHrbpScopes,
  type EmployeeGovernancePolicy,
} from "./policy";
import type { EmployeeRepository } from "./repository";
import type { EmployeeQueries } from "./queries";
import type {
  EmployeeAccountRole,
  EmployeeBulkImportRow,
  EmployeeChangeRequest,
  EmployeeGovernanceAccess,
  EmployeeGovernanceActor,
  EmployeeGovernanceContext,
  EmployeeGovernanceSession,
  EmployeeGovernanceSnapshot,
  EmployeeHrbpScope,
  EmployeeManagerScope,
  EmployeeRecord,
  EmployeeScopeCoordinates,
} from "./types";

export type EmployeeAccessResolver = (session: EmployeeGovernanceSession) => Promise<EmployeeGovernanceContext>;

export type EmployeeServiceDependencies = {
  repository: EmployeeRepository;
  resolveAccess: EmployeeAccessResolver;
  createPolicy: (access: EmployeeGovernanceAccess) => EmployeeGovernancePolicy;
  clock: () => Date;
  idFactory: () => string;
};

export type EmployeeGovernanceService = {
  listEmployeeGovernance(session: EmployeeGovernanceSession): Promise<EmployeeGovernanceSnapshot>;
  grantEmployeeHrbpScope(session: EmployeeGovernanceSession, input: { userId?: unknown; username?: unknown; centerId?: unknown; departmentId?: unknown }): Promise<EmployeeHrbpScope | null>;
  revokeEmployeeHrbpScope(session: EmployeeGovernanceSession, scopeId: unknown): Promise<true>;
  grantEmployeeManagerScope(session: EmployeeGovernanceSession, input: { userId?: unknown; centerId?: unknown; departmentId?: unknown }): Promise<EmployeeManagerScope | null>;
  revokeEmployeeManagerScope(session: EmployeeGovernanceSession, scopeId: unknown): Promise<true>;
  revokeEmployeeScopesForAccountStateChange(session: EmployeeGovernanceSession, targetUserId: unknown): Promise<boolean>;
  normalizeEmployeePatch(input: unknown): Partial<EmployeeRecord>;
  createEmployee(session: EmployeeGovernanceSession, input: unknown): Promise<EmployeeRecord | null>;
  importEmployees(session: EmployeeGovernanceSession, input: unknown): Promise<{ created: number; updated: number; total: number }>;
  updateEmployee(session: EmployeeGovernanceSession, employeeId: string, input: unknown, reason: unknown, expectedVersion?: unknown): Promise<{ employee: EmployeeRecord | null } | { request: EmployeeChangeRequest | null }>;
  reviewEmployeeChange(session: EmployeeGovernanceSession, requestId: string, decision: "approved" | "rejected", note: unknown): Promise<true>;
  moveEmployeeToTrash(session: EmployeeGovernanceSession, employeeId: string): Promise<true>;
  restoreEmployee(session: EmployeeGovernanceSession, employeeId: string): Promise<true>;
  purgeEmployee(session: EmployeeGovernanceSession, employeeId: string): Promise<true>;
  getEmployeeById(session: EmployeeGovernanceSession, employeeId: string): Promise<EmployeeRecord | null>;
};

const EDITABLE_FIELDS = [
  "employeeNo", "name", "email", "centerId", "departmentId", "position", "jobLevel", "hireDate", "employmentStatus", "currentSalary", "salaryCurrency", "fixedSalary", "performanceSalary", "hasCommission", "currentJobGrade", "qualificationLevel", "qualificationResult", "qualificationHistory", "qualificationMaterials", "idpPlan", "idpProgress", "performanceHistory", "talentReviews",
] as const satisfies readonly (keyof EmployeeRecord)[];

function now(clock: () => Date) { return clock().toISOString(); }
function asRole(value: string): EmployeeAccountRole { return value as EmployeeAccountRole; }
function mergeEmployee(employee: EmployeeRecord, patch: Partial<EmployeeRecord>): EmployeeRecord { return { ...employee, ...patch, id: employee.id, version: employee.version, status: employee.status }; }
function requireActor(context: EmployeeGovernanceContext): EmployeeGovernanceActor { if (!context.actor) throw expectedHttpError("access_denied"); return context.actor; }
function requireOwner(context: EmployeeGovernanceContext): EmployeeGovernanceActor { const actor = requireActor(context); if (actor.role !== "owner" && actor.role !== "site_admin") throw expectedHttpError("access_denied"); return actor; }

function requireSalaryWriteAccess(access: EmployeeGovernanceAccess, fields: object) {
  if (!access.canManageSalary && includesEmployeeSalary(fields)) throw expectedHttpError("access_denied");
}

function visibleRecord(employee: EmployeeRecord, access: EmployeeGovernanceAccess) {
  const archived = employeeForArchive(employee);
  return access.canManageSalary ? archived : withoutEmployeeSalary(archived);
}

function requireManualIntake(access: EmployeeGovernanceAccess) {
  if (access.rosterManaged && access.canEditDirectly) throw new DomainError({
    code: "EMPLOYEE_ARCHIVE_ROSTER_MANAGED", status: 409, reasonCode: "employee_archive_roster_managed",
    publicMessage: "本企业的员工名单来自飞书花名册。请在花名册中新增或导入人员。",
  });
  if (!access.canCreate) throw expectedHttpError("access_denied");
}

function requireArchiveSourceBoundary(employee: EmployeeRecord, patch: Partial<EmployeeRecord>) {
  const qualification = ["qualificationLevel", "qualificationResult", "qualificationHistory", "qualificationMaterials"] as const;
  const linkedPlan = employee.qualificationEmployeeId || employee.idpPlan?.id || employee.idpPlan?.source;
  if (!linkedPlan && (patch.idpPlan?.id || patch.idpPlan?.source)) throw expectedHttpError("state_conflict");
  const protectedFields: Array<keyof EmployeeRecord> = [
    ...(employee.qualificationEmployeeId ? qualification : []),
    ...(linkedPlan ? ["idpPlan", "idpProgress"] as const : []),
    "performanceHistory", "talentReviews",
  ];
  if (protectedFields.some((key) => key in patch && JSON.stringify(patch[key]) !== JSON.stringify(employee[key]))) throw expectedHttpError("state_conflict");
}

export function normalizeEmployeePatch(input: unknown): Partial<EmployeeRecord> {
  const value = record(input);
  const patch: Partial<EmployeeRecord> = {};
  for (const key of EDITABLE_FIELDS) {
    if (!(key in value)) continue;
    if (key === "currentSalary" || key === "fixedSalary" || key === "performanceSalary") (patch as Record<string, unknown>)[key] = numberOrNull(value[key]);
    else if (key === "hasCommission") patch.hasCommission = value[key] === true || value[key] === 1 || value[key] === "1" || value[key] === "是" || value[key] === "yes";
    else if (key === "idpProgress") patch.idpProgress = boundedInteger(value[key]);
    else if (key === "qualificationHistory" || key === "qualificationMaterials" || key === "performanceHistory" || key === "talentReviews") (patch as Record<string, unknown>)[key] = Array.isArray(value[key]) ? value[key] : [];
    else if (key === "idpPlan") patch.idpPlan = Object.keys(record(value[key])).length ? record(value[key]) : null;
    else if (key === "employmentStatus") patch.employmentStatus = value[key] === "probation" || value[key] === "leave" ? value[key] : "active";
    else (patch as Record<string, unknown>)[key] = clip(value[key], 240);
  }
  return patch;
}

export async function resolveEmployeeGovernanceAccess(repository: EmployeeQueries, session: EmployeeGovernanceSession): Promise<EmployeeGovernanceContext> {
  const actor = await repository.findActiveAccount({ userId: session.userId });
  if (!actor) return { actor: null, access: emptyEmployeeGovernanceAccess() };
  const capabilities = employeeRoleCapabilities(actor.role);
  if (capabilities.canView) return {
    actor: { ...actor, role: asRole(actor.role) },
    access: { ...emptyEmployeeGovernanceAccess(), canManageSalary: capabilities.canManageSalary, canView: capabilities.canView, canCreate: capabilities.canCreate, canEditDirectly: capabilities.canEditDirectly, canDelete: capabilities.canDelete, canRestore: capabilities.canRestore, canApprove: capabilities.canApprove, canManageScopes: capabilities.canManageScopes, businessUnits: ["*"] },
  };
  if (actor.role === "department_manager") {
    const inputs = await repository.loadAccessInputs(actor);
    if (!inputs.activeManagerScopes.length) return { actor, access: emptyEmployeeGovernanceAccess() };
    return { actor, access: { ...emptyEmployeeGovernanceAccess(), canView: true, departmentManagerReadOnly: true, scopes: inputs.activeManagerScopes.map(({ centerId, departmentId, centerName, departmentName }) => ({ centerId, departmentId, centerName, departmentName })), businessUnits: [...new Set(inputs.activeManagerScopes.map((scope) => scope.centerName))] } };
  }
  if (actor.role !== "hrbp") return { actor, access: emptyEmployeeGovernanceAccess() };
  const inputs = await repository.loadAccessInputs(actor);
  const scopes = resolveHrbpScopes({ stableScopes: inputs.activeHrbpScopes, memberships: inputs.legacyHrbpMemberships, centers: inputs.organizationCenters });
  const access = hrbpAccessFromScopes(scopes);
  if (access) return { actor, access };
  if (inputs.hasAnyConfiguredHrbpScope) return { actor, access: emptyEmployeeGovernanceAccess() };
  const legacyBusinessUnits = inputs.legacyHrbpMemberships.map((item) => String(item.businessUnit)).filter((label) => label === "*" || !inputs.organizationCenters.some((center) => center.status === "active" && center.label.toLocaleLowerCase() === label.toLocaleLowerCase()));
  return { actor, access: { ...emptyEmployeeGovernanceAccess(), canView: legacyBusinessUnits.length > 0, canSubmitChanges: legacyBusinessUnits.length > 0, legacyReadOnly: legacyBusinessUnits.length > 0, legacyBusinessUnits, businessUnits: legacyBusinessUnits } };
}

export async function resolveEmployeeHrbpResponsibilityScopes(repository: EmployeeQueries, session: EmployeeGovernanceSession): Promise<EmployeeScopeCoordinates[]> {
  const actor = await repository.findActiveAccount({ userId: session.userId });
  if (!actor) return [];
  if (actor.role === "owner") return repository.loadActiveHrbpResponsibilityScopes(actor);
  if (actor.role !== "hrbp") return [];
  const inputs = await repository.loadAccessInputs(actor);
  return resolveHrbpScopes({
    stableScopes: inputs.activeHrbpScopes,
    memberships: inputs.legacyHrbpMemberships,
    centers: inputs.organizationCenters,
  });
}

async function validatedPatch(repository: EmployeeRepository, input: unknown, current?: EmployeeRecord, requireOrganization = false) {
  const value = record(input);
  if (current) requireEditableRosterFields(current, value);
  const patch = normalizeEmployeePatch(value);
  if ("centerId" in value || "departmentId" in value || requireOrganization) {
    const organization = await repository.findActiveOrganizationByIds(String(patch.centerId ?? current?.centerId ?? ""), String(patch.departmentId ?? current?.departmentId ?? ""));
    if (!organization) throw expectedHttpError("invalid_request");
    Object.assign(patch, organization);
  }
  return patch;
}

function importRows(input: unknown, access: EmployeeGovernanceAccess): EmployeeBulkImportRow[] {
  if (!Array.isArray(input) || !input.length) throw expectedHttpError("invalid_request");
  if (input.length > MAX_EMPLOYEE_IMPORT_ROWS) throw expectedHttpError("payload_too_large");
  return input.map((item, index) => {
    const value = record(item);
    requireSalaryWriteAccess(access, value);
    return {
      sourceRow: Number(value.sourceRow) || index + 2, employeeNo: clip(value.employeeNo, 80), name: clip(value.name, 120), centerName: clip(value.centerName), departmentName: clip(value.departmentName),
      position: clip(value.position), jobLevel: clip(value.jobLevel), currentJobGrade: clip(value.currentJobGrade), hireDate: clip(value.hireDate, 32), employmentStatus: clip(value.employmentStatus, 32), email: clip(value.email), currentSalaryYuan: value.currentSalaryYuan as string | number | undefined, salaryCurrency: clip(value.salaryCurrency), fixedSalaryYuan: value.fixedSalaryYuan as string | number | undefined, performanceSalaryYuan: value.performanceSalaryYuan as string | number | undefined, hasCommission: value.hasCommission as string | boolean | number | undefined, qualificationLevel: clip(value.qualificationLevel), qualificationResult: clip(value.qualificationResult), idpProgress: value.idpProgress as string | number | undefined,
    };
  });
}

function importedSalary(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" && typeof value !== "string") throw expectedHttpError("invalid_request");
  const text = String(value).trim();
  if (!text) return undefined;
  const source = text.replace(/[￥¥,，\s]/gu, "");
  if (text.length > 80 || !/^\d+(?:\.\d{1,2})?$/u.test(source)) throw expectedHttpError("invalid_request");
  const amount = Number(source);
  if (!Number.isFinite(amount) || amount > 100_000_000) throw expectedHttpError("invalid_request");
  return Math.round(amount * 100);
}
function importedCommission(value: unknown) {
  const flag = typeof value === "string" ? value.trim() : value;
  if (flag === undefined || flag === "") return undefined;
  if (flag === true || flag === 1 || flag === "1" || flag === "是" || flag === "yes") return true;
  if (flag === false || flag === 0 || flag === "0" || flag === "否" || flag === "no") return false;
  throw expectedHttpError("invalid_request");
}
function importedStatus(value: unknown): EmployeeRecord["employmentStatus"] | undefined { const source = clip(value, 32).toLocaleLowerCase(); if (!source) return undefined; if (source === "试用期" || source === "probation") return "probation"; if (source === "在职" || source === "active") return "active"; if (["离职/离岗", "离职", "离岗", "leave"].includes(source)) return "leave"; throw expectedHttpError("invalid_request"); }
function importedDate(value: unknown) { const source = clip(value, 32); if (!source) return undefined; const match = source.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/u); if (!match) throw expectedHttpError("invalid_request"); const text = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`; if (Number.isNaN(new Date(`${text}T00:00:00.000Z`).valueOf())) throw expectedHttpError("invalid_request"); return text; }
function importedPatch(value: EmployeeBulkImportRow, organization: Pick<EmployeeRecord, "centerId" | "centerName" | "departmentId" | "departmentName">): Partial<EmployeeRecord> {
  const idpProgress = value.idpProgress === undefined || value.idpProgress === "" ? undefined : boundedInteger(value.idpProgress);
  const commission = importedCommission(value.hasCommission);
  const patch: Partial<EmployeeRecord> = { employeeNo: clip(value.employeeNo, 80), name: clip(value.name, 120), ...organization };
  const optionalTextFields: Array<keyof Pick<EmployeeRecord, "position" | "jobLevel" | "currentJobGrade" | "email" | "salaryCurrency" | "qualificationLevel" | "qualificationResult">> = [
    "position", "jobLevel", "currentJobGrade", "email", "salaryCurrency", "qualificationLevel", "qualificationResult",
  ];
  for (const field of optionalTextFields) {
    const imported = clip(value[field], 240);
    if (imported) (patch as Record<string, unknown>)[field] = field === "salaryCurrency" ? imported.toUpperCase() : imported;
  }
  const hireDate = importedDate(value.hireDate);
  const employmentStatus = importedStatus(value.employmentStatus);
  const currentSalary = importedSalary(value.currentSalaryYuan);
  const fixedSalary = importedSalary(value.fixedSalaryYuan);
  const performanceSalary = importedSalary(value.performanceSalaryYuan);
  if (hireDate) patch.hireDate = hireDate;
  if (employmentStatus) patch.employmentStatus = employmentStatus;
  if (currentSalary !== undefined) patch.currentSalary = currentSalary;
  if (fixedSalary !== undefined) patch.fixedSalary = fixedSalary;
  if (performanceSalary !== undefined) patch.performanceSalary = performanceSalary;
  if (commission !== undefined) patch.hasCommission = commission;
  if (idpProgress !== undefined) patch.idpProgress = idpProgress;
  return patch;
}
function newImportedEmployee(patch: Partial<EmployeeRecord>, actor: string, timestamp: string, id: string): EmployeeRecord {
  return { id, employeeNo: patch.employeeNo ?? "", name: patch.name ?? "", email: patch.email ?? "", centerId: patch.centerId ?? "", centerName: patch.centerName ?? "", departmentId: patch.departmentId ?? "", departmentName: patch.departmentName ?? "", position: patch.position ?? "", jobLevel: patch.jobLevel ?? "", hireDate: patch.hireDate ?? "", employmentStatus: patch.employmentStatus ?? "active", currentSalary: patch.currentSalary ?? null, salaryCurrency: patch.salaryCurrency || "CNY", fixedSalary: patch.fixedSalary ?? null, performanceSalary: patch.performanceSalary ?? null, hasCommission: patch.hasCommission ?? false, salaryStandard: "", currentJobGrade: patch.currentJobGrade ?? "", qualificationLevel: patch.qualificationLevel ?? "", qualificationResult: patch.qualificationResult ?? "", qualificationHistory: [], qualificationMaterials: [], idpPlan: null, idpProgress: patch.idpProgress ?? 0, performanceHistory: [], talentReviews: [], sourceCandidateId: "", sourceApplicationId: "", qualificationEmployeeId: "", version: 1, status: "active", deletedAt: "", deletedBy: "", createdBy: actor, createdAt: timestamp, updatedBy: actor, updatedAt: timestamp };
}

export function createEmployeeGovernanceQueryService(dependencies: {
  repository: EmployeeQueries;
  resolveAccess: EmployeeAccessResolver;
  createPolicy: EmployeeServiceDependencies["createPolicy"];
}) {
  const access = (session: EmployeeGovernanceSession) => dependencies.resolveAccess(session);
  const listEmployeeGovernance = async (session: EmployeeGovernanceSession): Promise<EmployeeGovernanceSnapshot> => {
    const context = await access(session); const actor = context.actor;
    if (!context.access.canView || !actor) return { access: context.access, employees: [], trash: [], requests: [], audit: [], scopes: [], managerScopes: [] };
    const elevated = context.access.businessUnits.includes("*");
    const rows = await dependencies.repository.loadGovernanceRows({ actorUsername: actor.username, elevated, includeScopes: context.access.canManageScopes });
    const policy = dependencies.createPolicy(context.access); const visible = rows.employees.filter((item) => policy.canRead(item)); const ids = new Set(visible.map((item) => item.id));
    const rosterIds = new Set(visible.filter(employee => employee.rosterNumber).map(employee => employee.id));
    return {
      access: context.access, employees: visible.filter(item => item.status === "active").map(employee => visibleRecord(employee, context.access)),
      trash: context.access.canRestore ? visible.filter(item => item.status === "deleted").map(employee => visibleRecord(employee, context.access)) : [],
      requests: rows.requests.filter(item => ids.has(item.employeeId) && (context.access.canManageSalary || !includesEmployeeSalary(item.patch))).map(item => rosterIds.has(item.employeeId) ? requestForRoster(item) : item),
      audit: rows.audit.filter(item => ids.has(item.employeeId)).map(item => rosterIds.has(item.employeeId)
        ? { ...item, beforeSnapshot: withoutSystemNumber(item.beforeSnapshot), afterSnapshot: withoutSystemNumber(item.afterSnapshot) } : item)
        .map(item => context.access.canManageSalary ? item : { ...item,
          detail: ["submit_change", "change_approved", "change_rejected"].includes(item.action) ? "" : item.detail,
          beforeSnapshot: withoutEmployeeSalary(item.beforeSnapshot), afterSnapshot: withoutEmployeeSalary(item.afterSnapshot) }),
      scopes: rows.scopes, managerScopes: rows.managerScopes,
    };
  };
  const getEmployeeById = async (session: EmployeeGovernanceSession, employeeId: string) => {
    const context = await access(session);
    if (!context.access.canView) return null;
    const employee = await dependencies.repository.findById(clip(employeeId, 80));
    if (!employee || (employee.status === "deleted" && !context.access.canRestore)) return null;
    return dependencies.createPolicy(context.access).canRead(employee) ? visibleRecord(employee, context.access) : null;
  };
  return { listEmployeeGovernance, getEmployeeById };
}

export function createEmployeeGovernanceService(dependencies: EmployeeServiceDependencies): EmployeeGovernanceService {
  const access = (session: EmployeeGovernanceSession) => dependencies.resolveAccess(session);
  const { listEmployeeGovernance, getEmployeeById } = createEmployeeGovernanceQueryService(dependencies);
  const grantEmployeeHrbpScope = async (session: EmployeeGovernanceSession, input: { userId?: unknown; username?: unknown; centerId?: unknown; departmentId?: unknown }) => {
    const actor = requireOwner(await access(session)); const userId = clip(input.userId, 80); const username = clip(input.username, 80); if (!userId && !username) throw expectedHttpError("invalid_request");
    const target = userId ? await dependencies.repository.findActiveAccount({ userId }) : await dependencies.repository.findActiveAccount({ username });
    if (!target || (target.role !== "owner" && target.role !== "hrbp") || (userId && username && target.username.toLocaleLowerCase() !== username.toLocaleLowerCase())) throw expectedHttpError("invalid_request");
    const organization = await dependencies.repository.findActiveOrganizationByIds(clip(input.centerId, 80), clip(input.departmentId, 80)); if (!organization) throw expectedHttpError("invalid_request");
    return (await dependencies.repository.apply({ type: "grant-hrbp-scope", input: { id: dependencies.idFactory(), username: target.username, centerId: organization.centerId, departmentId: organization.departmentId, actorUsername: actor.username, now: now(dependencies.clock) } })) as unknown as EmployeeHrbpScope | null;
  };
  const revokeEmployeeHrbpScope = async (session: EmployeeGovernanceSession, scopeId: unknown): Promise<true> => { const actor = requireOwner(await access(session)); await dependencies.repository.apply({ type: "revoke-hrbp-scope", input: { id: clip(scopeId, 80), actorUsername: actor.username, now: now(dependencies.clock) } }); return true; };
  const grantEmployeeManagerScope = async (session: EmployeeGovernanceSession, input: { userId?: unknown; centerId?: unknown; departmentId?: unknown }) => {
    const actor = requireOwner(await access(session));
    const userId = clip(input.userId, 80);
    if (!userId) throw expectedHttpError("invalid_request");
    const target = await dependencies.repository.findActiveAccount({ userId });
    const departmentId = clip(input.departmentId, 80);
    if (target?.role !== (departmentId ? "department_manager" : "owner")) throw expectedHttpError("invalid_request");
    const organization = await dependencies.repository.findActiveOrganizationByIds(clip(input.centerId, 80), departmentId);
    if (!organization) throw expectedHttpError("invalid_request");
    return (await dependencies.repository.apply({ type: "grant-manager-scope", input: { id: dependencies.idFactory(), userId: target.id, username: target.username, centerId: organization.centerId, departmentId: organization.departmentId, actorId: actor.id, actorUsername: actor.username, now: now(dependencies.clock) } })) as unknown as EmployeeManagerScope | null;
  };
  const revokeEmployeeManagerScope = async (session: EmployeeGovernanceSession, scopeId: unknown): Promise<true> => { const actor = requireOwner(await access(session)); await dependencies.repository.apply({ type: "revoke-manager-scope", input: { id: clip(scopeId, 80), actorId: actor.id, actorUsername: actor.username, now: now(dependencies.clock) } }); return true; };
  const revokeEmployeeScopesForAccountStateChange = async (session: EmployeeGovernanceSession, targetUserId: unknown) => { const actor = requireOwner(await access(session)); const result = await dependencies.repository.apply({ type: "revoke-account-scopes", input: { userId: clip(targetUserId, 80), actorId: actor.id, actorUsername: actor.username, now: now(dependencies.clock) } }); return result?.revoked === true; };
  const createEmployee = async (session: EmployeeGovernanceSession, input: unknown) => {
    const context = await access(session); const actor = requireActor(context); requireManualIntake(context.access); requireSalaryWriteAccess(context.access, record(input)); const patch = await validatedPatch(dependencies.repository, input, undefined, true); if (!patch.name) throw expectedHttpError("invalid_request"); const timestamp = now(dependencies.clock);
    if (patch.idpPlan?.id || patch.idpPlan?.source || patch.performanceHistory?.length || patch.talentReviews?.length) throw expectedHttpError("state_conflict");
    const employee = {
      ...newImportedEmployee(patch, actor.username, timestamp, dependencies.idFactory()),
      qualificationHistory: patch.qualificationHistory ?? [],
      qualificationMaterials: patch.qualificationMaterials ?? [],
      idpPlan: patch.idpPlan ?? null,
    };
    const result = await dependencies.repository.apply({ type: "create", input: { employee } }); const saved = result?.employee as EmployeeRecord | null; return saved ? visibleRecord(saved, context.access) : null;
  };
  const importEmployees = async (session: EmployeeGovernanceSession, input: unknown) => {
    const context = await access(session);
    const actor = requireActor(context);
    requireManualIntake(context.access);
    if (!context.access.canEditDirectly) throw expectedHttpError("access_denied");
    const rows = importRows(input, context.access);
    const organizationsByIndex = await dependencies.repository.findActiveOrganizationsByLabels(rows);
    const existing = await dependencies.repository.findByEmployeeNos(rows.map((item) => item.employeeNo));
    const existingByEmployeeNo = new Map(existing.map((item) => [item.employeeNo.toLocaleLowerCase(), item]));
    const plan = planEmployeeImport(rows, { organizationsByIndex, existingByEmployeeNo });
    if (plan.errors.length) throw expectedHttpError("invalid_request");
    const timestamp = now(dependencies.clock);
    const items = plan.valid.map((item) => {
      const patch = importedPatch(item.value, item.organization);
      const before = existingByEmployeeNo.get(item.value.employeeNo.toLocaleLowerCase()) ?? null;
      if (before) requireArchiveSourceBoundary(before, patch);
      const employee = before ? mergeEmployee(before, patch) : newImportedEmployee(patch, actor.username, timestamp, dependencies.idFactory());
      return { row: item.row, mode: item.mode, employee, expectedVersion: item.expectedVersion, before };
    });
    const result = await dependencies.repository.apply({ type: "bulk-import", input: { actorUsername: actor.username, now: timestamp, items } }); return { created: Number(result?.created ?? 0), updated: Number(result?.updated ?? 0), total: Number(result?.total ?? 0) };
  };
  const updateEmployee = async (session: EmployeeGovernanceSession, employeeId: string, input: unknown, reason: unknown, expectedVersion?: unknown) => {
    const context = await access(session); const actor = requireActor(context); if (!context.access.canView) throw expectedHttpError("access_denied"); const employee = await dependencies.repository.findById(clip(employeeId, 80)); if (!employee || employee.status !== "active") throw expectedHttpError("resource_not_found"); const policy = dependencies.createPolicy(context.access); if (!policy.canRead(employee)) throw expectedHttpError("access_denied"); requireSalaryWriteAccess(context.access, record(input)); const patch = await validatedPatch(dependencies.repository, input, employee); if (!Object.keys(patch).length || ("name" in patch && !patch.name)) throw expectedHttpError("invalid_request"); const timestamp = now(dependencies.clock);
    if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion !== employee.version)) throw expectedHttpError("state_conflict");
    requireArchiveSourceBoundary(employee, patch);
    if (context.access.canEditDirectly) {
      const result = await dependencies.repository.apply({ type: "update", input: { employeeId: employee.id, expectedVersion: employee.version, patch, actorUsername: actor.username, now: timestamp, detail: "更新员工档案" } });
      const saved = result?.employee as EmployeeRecord | null;
      return { employee: saved ? visibleRecord(saved, context.access) : null };
    }
    if (!context.access.canSubmitChanges) throw expectedHttpError("access_denied"); const requestReason = clip(reason, 1_200); if (!requestReason) throw expectedHttpError("invalid_request"); const request: EmployeeChangeRequest = { id: dependencies.idFactory(), employeeId: employee.id, employeeName: employee.name, requestedBy: actor.username, requestorRole: "hrbp", businessUnitScope: employee.centerName, baseVersion: employee.version, patch, reason: requestReason, status: "pending", reviewedBy: "", reviewedAt: "", reviewNote: "", createdAt: timestamp, updatedAt: timestamp }; const result = await dependencies.repository.apply({ type: "submit-change", input: { request, actorUsername: actor.username, before: employee, after: mergeEmployee(employee, patch), now: timestamp } }); return { request: (result?.request ?? null) as EmployeeChangeRequest | null };
  };
  const reviewEmployeeChange = async (session: EmployeeGovernanceSession, requestId: string, decision: "approved" | "rejected", note: unknown): Promise<true> => { const context = await access(session); const actor = requireActor(context); if (!context.access.canApprove) throw expectedHttpError("access_denied"); const request = await dependencies.repository.findChangeRequest(clip(requestId, 80)); if (!request || request.status !== "pending") throw expectedHttpError("resource_not_found"); const employee = await dependencies.repository.findById(request.employeeId); if (!employee || employee.status !== "active") throw expectedHttpError("resource_not_found"); if (!dependencies.createPolicy(context.access).canApprove(employee)) throw expectedHttpError("access_denied"); requireSalaryWriteAccess(context.access, request.patch); const patch = decision === "approved" ? await validatedPatch(dependencies.repository, request.patch, employee) : undefined; if (patch) requireArchiveSourceBoundary(employee, patch); await dependencies.repository.apply({ type: "review-change", input: { requestId: request.id, decision, note: clip(note, 1_200), actorUsername: actor.username, now: now(dependencies.clock), ...(patch ? { patch } : {}) } }); return true; };
  const moveEmployeeToTrash = async (session: EmployeeGovernanceSession, employeeId: string): Promise<true> => { const context = await access(session); const actor = requireActor(context); if (!context.access.canDelete) throw expectedHttpError("access_denied"); await dependencies.repository.apply({ type: "trash", input: { employeeId: clip(employeeId, 80), actorUsername: actor.username, now: now(dependencies.clock) } }); return true; };
  const restoreEmployee = async (session: EmployeeGovernanceSession, employeeId: string): Promise<true> => { const context = await access(session); const actor = requireActor(context); if (!context.access.canRestore) throw expectedHttpError("access_denied"); await dependencies.repository.apply({ type: "restore", input: { employeeId: clip(employeeId, 80), actorUsername: actor.username, now: now(dependencies.clock) } }); return true; };
  const purgeEmployee = async (session: EmployeeGovernanceSession, employeeId: string): Promise<true> => {
    const context = await access(session); const actor = requireActor(context); if (!context.access.canDelete) throw expectedHttpError("access_denied");
    const timestamp = now(dependencies.clock); const employee = await dependencies.repository.findById(clip(employeeId, 80));
    const deadline = employee?.status === "deleted" ? employeeRecyclePurgeDeadline(employee.deletedAt) : null;
    if (!employee || !deadline || !isEmployeeRecyclePurgeDue(employee.deletedAt, new Date(timestamp))) throw expectedHttpError("state_conflict");
    await dependencies.repository.apply({ type: "purge", input: { employeeId: employee.id, actorUsername: actor.username, now: timestamp, purgeBefore: new Date(new Date(timestamp).valueOf() - 30 * 24 * 60 * 60 * 1000).toISOString() } });
    return true;
  };
  return { listEmployeeGovernance, grantEmployeeHrbpScope, revokeEmployeeHrbpScope, grantEmployeeManagerScope, revokeEmployeeManagerScope, revokeEmployeeScopesForAccountStateChange, normalizeEmployeePatch, createEmployee, importEmployees, updateEmployee, reviewEmployeeChange, moveEmployeeToTrash, restoreEmployee, purgeEmployee, getEmployeeById };
}
