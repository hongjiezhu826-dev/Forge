import { accountGroupError, requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { activeUserRole, type UserRole } from "../../app/auth/roles";
import { exactManagedDepartment } from "../recruitmentAccessPolicy.mjs";
import type { RecruitmentActor } from "./types";
import type { TenantScope } from '../accountGroupTypes';
import { tenantMutationGuard } from '../tenantScope';
import { interviewerAliases } from './interviewDirectory';
import { interviewFeedbackMode } from '../../lib/recruitment/interviewEvaluation';

export type RecruitmentMembershipRole = "hrbp" | "recruiter" | "recruitment_lead";
export type RecruitmentMembershipDecision = "allow" | "access_denied" | "state_conflict";

export type RecruitmentScope = {
  actor: RecruitmentActor;
  elevated: boolean;
  memberships: Array<{ role: RecruitmentMembershipRole; businessUnit: string }>;
  managerDepartments: Array<{ businessUnit: string; department: string; centerId?: string; departmentId?: string }>;
  assignedRequisitionIds: ReadonlySet<string>;
  participantRequisitionIds: ReadonlySet<string>;
  interviewApplicationIds: ReadonlySet<string>;
  interviewerAliases?: readonly string[];
  readOnly: boolean;
  /** Active recruiter/lead assignments; distinct from broad read assignments. */
  executableRequisitionIds: ReadonlySet<string>;
  leadRequisitionIds?: ReadonlySet<string>;
  hrbpRequisitionIds?: ReadonlySet<string>;
  /** Requisitions implied by a named, non-cancelled interview. */
  interviewRequisitionIds: ReadonlySet<string>;
};

export type RecruitmentTarget = {
  id: string;
  businessUnit: string;
  department: string;
  createdBy: string;
  hrbpUsername: string;
  status: string;
};

type ApplicationTarget = { id: string; requisition: RecruitmentTarget };

export const APPLICATION_LIBRARY_SOURCES: Readonly<Record<string, string>> = {
  rejected: "application_rejected",
  withdrawn: "application_withdrawn",
  talent_pool: "manual_talent_pool",
};
export const RETAINED_LIBRARY_SOURCES = [...Object.values(APPLICATION_LIBRARY_SOURCES), "application_restored"];

export function hasRecruitmentWorkbenchAccess(role: RecruitmentActor["role"]) {
  const current = activeUserRole(role);
  return current === 'owner' || current === 'site_admin' || current === 'hrvp' || current === 'hr_specialist' || current === 'recruitment_specialist';
}

/** Full professional access is separate from requisition and interview collaboration. */
export async function hasRecruitmentWorkbenchAccessWithDb(database: D1Database, scope: TenantScope) {
  const current = await revalidateTenantScope(database, scope);
  return hasRecruitmentWorkbenchAccess(current.effectiveRole);
}

/** Embed this predicate in writes so a grant revoked during I/O cannot authorize commit. */
export function recruitmentWorkbenchAccessGuard(scope: TenantScope) {
  return hasRecruitmentWorkbenchAccess(scope.effectiveRole) ? tenantMutationGuard(scope) : { sql:'0', bindings:[] as unknown[] };
}

function owns(scope: RecruitmentScope, target: RecruitmentTarget) {
  const username = scope.actor.username.toLowerCase();
  return [target.createdBy, target.hrbpUsername].some((owner) => owner.toLowerCase() === username);
}

export function canAccessRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  if (scope.actor.role === 'department_manager') return hasManagedRecruitmentDepartment(scope, target.businessUnit, target.department);
  return scope.elevated || scope.assignedRequisitionIds.has(target.id) || scope.participantRequisitionIds.has(target.id);
}

export function hasManagedRecruitmentDepartment(scope: RecruitmentScope, businessUnit: string, department: string) {
  return exactManagedDepartment(scope.managerDepartments, businessUnit, department)
    || scope.managerDepartments.some(owner => owner.centerId === businessUnit && owner.departmentId === department);
}

export function canEditRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  if (scope.elevated) return true;
  return !scope.readOnly && ["draft", "clarification"].includes(target.status) && owns(scope, target)
    && Boolean(scope.hrbpRequisitionIds?.has(target.id));
}

export function canSubmitRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  return canEditRequisition(scope, target);
}

export function canManageRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  if (scope.elevated) return true;
  return !scope.readOnly && (Boolean(scope.leadRequisitionIds?.has(target.id))
    || (owns(scope, target) && Boolean(scope.hrbpRequisitionIds?.has(target.id))));
}

export function canGovernRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  return scope.elevated || (!scope.readOnly && Boolean(scope.leadRequisitionIds?.has(target.id)));
}

export function canExecuteRequisition(scope: RecruitmentScope, target: RecruitmentTarget): boolean {
  return scope.elevated || (!scope.readOnly && scope.executableRequisitionIds.has(target.id));
}

export function canAccessApplication(scope: RecruitmentScope, target: ApplicationTarget): boolean {
  return scope.interviewApplicationIds.has(target.id) || canAccessRequisition(scope, target.requisition);
}

export function canExecuteApplication(scope: RecruitmentScope, target: ApplicationTarget): boolean {
  return canExecuteRequisition(scope, target.requisition);
}

export function isActorInterviewer(scope: RecruitmentScope, value: unknown) {
  if (typeof value !== "string") return false;
  const ref = value.toLowerCase();
  return ref.startsWith("feishu:") ? Boolean(scope.interviewerAliases?.includes(ref)) : ref === scope.actor.username.toLowerCase();
}

export function interviewActorRefs(username: string, verifiedAliases: readonly string[] = []) {
  const refs = [...verifiedAliases];
  if (!username.toLowerCase().startsWith("feishu:")) refs.push(username.toLowerCase());
  return refs;
}

export function interviewFeedbackModeForActor(
  scope: RecruitmentScope,
  input: { applicationId: string; interviewerUsernames: string[]; interviewStatus: string; roundNumber: number },
) {
  if (input.interviewStatus !== "completed" || scope.actor.role === 'visitor') return null;
  const assigned = (scope.elevated || scope.interviewApplicationIds.has(input.applicationId))
    && input.interviewerUsernames.some(name => isActorInterviewer(scope, name));
  return assigned ? interviewFeedbackMode(input.roundNumber, scope.actor.role) : null;
}

export function canGovernRecruitmentMemberships(actor: RecruitmentActor) {
  return actor.role === "owner" || actor.role === "hrvp";
}

export function recruitmentMembershipDecision(
  actor: RecruitmentActor,
  targetRole: UserRole,
  membershipRole: RecruitmentMembershipRole,
): RecruitmentMembershipDecision {
  if (!canGovernRecruitmentMemberships(actor)) return "access_denied";
  if (targetRole === "owner") {
    if (actor.role !== "owner") return "access_denied";
    return membershipRole === "hrbp" ? "allow" : "state_conflict";
  }
  if (targetRole === "hrvp" || targetRole === "department_manager") return "state_conflict";
  return "allow";
}

const assignedJobs = `SELECT a.requisition_id,a.assignment_role FROM recruitment_assignments a
    INNER JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=?1 AND lower(a.username)=lower(?2)`;
const participatingJobs = `SELECT p.requisition_id FROM recruitment_participants p JOIN recruitment_requisitions r
    ON r.account_group_id=p.account_group_id AND r.id=p.requisition_id AND r.deleted_at=''
    WHERE p.account_group_id=?1 AND lower(p.username)=lower(?2) AND p.status='active' AND p.participant_role<>'interviewer'`;

export async function hasAssignedRecruitmentWorkWithDb(database: D1Database, scope: TenantScope) {
  const current = await revalidateTenantScope(database,scope);
  if (current.effectiveRole !== "member") return false;
  return Boolean(await database.prepare(`SELECT 1 WHERE EXISTS(${assignedJobs}) OR EXISTS(${participatingJobs})`)
    .bind(current.accountGroupId,current.actorUsername).first());
}

export async function resolveRecruitmentScope(database: D1Database, actor: RecruitmentActor): Promise<RecruitmentScope> {
  const tenant = requireTenantScope(actor);
  const live = await revalidateTenantScope(database, tenant);
  if (tenant.actorUsername.toLowerCase() !== actor.username.toLowerCase() || (actor.userId && actor.userId !== live.actorUserId)
    || live.effectiveRole !== activeUserRole(actor.role)
    || live.membershipVersion !== tenant.membershipVersion || live.platformRole !== tenant.platformRole) {
    throw accountGroupError("ACCOUNT_GROUP_FORBIDDEN", 403, "招聘权限上下文已变化。");
  }
  const departmentManager = actor.role === "department_manager";
  const elevated = hasRecruitmentWorkbenchAccess(live.effectiveRole);
  const managerDepartments = departmentManager
    ? await database.prepare(`SELECT c.id AS center_id,d.id AS department_id,c.label AS business_unit,d.label AS department
        FROM employee_manager_scopes s
        INNER JOIN forge_users u ON u.id=s.user_id AND u.status='active'
        INNER JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
        INNER JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.kind='department' AND d.status='active' AND d.center_id=c.id
        WHERE s.account_group_id=? AND lower(u.username)=lower(?) AND s.status='active'
        ORDER BY c.sort_order,c.label,d.sort_order,d.label`)
      .bind(tenant.accountGroupId, actor.username).all<{ center_id: string; department_id: string; business_unit: string; department: string }>()
    : { results: [] as Array<{ center_id: string; department_id: string; business_unit: string; department: string }> };
  const assignments = departmentManager ? { results: [] as Array<{ requisition_id: string; assignment_role: RecruitmentMembershipRole }> } : await database.prepare(assignedJobs)
    .bind(tenant.accountGroupId, actor.username).all<{ requisition_id: string; assignment_role: RecruitmentMembershipRole }>();
  const participants = departmentManager
    ? { results: [] as Array<{ requisition_id: string }> }
    : await database.prepare(participatingJobs)
      .bind(tenant.accountGroupId, actor.username).all<{ requisition_id: string }>();
  const aliases = await interviewerAliases(database, tenant.accountGroupId, live.actorUserId);
  const refs = interviewActorRefs(actor.username, aliases);
  const interviewApplications = await database.prepare(`SELECT DISTINCT i.application_id,a.requisition_id
    FROM recruitment_interviews i
    INNER JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
    INNER JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    INNER JOIN json_each(i.interviewer_usernames) interviewer
    WHERE i.account_group_id=? AND lower(CAST(interviewer.value AS TEXT)) IN (SELECT value FROM json_each(?)) AND i.status<>'cancelled'`)
    .bind(tenant.accountGroupId, JSON.stringify(refs)).all<{ application_id: string; requisition_id: string }>();
  return {
    actor,
    elevated,
    memberships: [],
    managerDepartments: (managerDepartments.results ?? []).map(manager => ({ businessUnit: manager.business_unit, department: manager.department,
      centerId:manager.center_id,departmentId:manager.department_id })),
    assignedRequisitionIds: new Set((assignments.results ?? []).map((item) => item.requisition_id)),
    participantRequisitionIds: new Set((participants.results ?? []).map((item) => item.requisition_id)),
    interviewerAliases: aliases,
    interviewApplicationIds: new Set((interviewApplications.results ?? []).map((item) => item.application_id)),
    readOnly: actor.role === "visitor" || departmentManager || (!elevated && !assignments.results.length),
    leadRequisitionIds: new Set(assignments.results.filter(item => item.assignment_role==="recruitment_lead").map(item=>item.requisition_id)),
    hrbpRequisitionIds: new Set(assignments.results.filter(item => item.assignment_role==="hrbp").map(item=>item.requisition_id)),
    executableRequisitionIds: new Set((assignments.results ?? [])
      .filter((item) => item.assignment_role === "recruiter" || item.assignment_role === "recruitment_lead")
      .map((item) => item.requisition_id)),
    interviewRequisitionIds: new Set((interviewApplications.results ?? []).map((item) => item.requisition_id)),
  };
}
