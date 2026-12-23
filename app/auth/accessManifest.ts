import "server-only";

import type { AuthenticatedUser } from "./singleUserAuth";
import { accountRoleForDisplay, canonicalUserRole, hasOwnerPermissions } from "./roles";
import {
  CAPABILITY_IDS,
  type AccessManifest,
  type CapabilityAccess,
  type CapabilityId,
} from "./accessTypes";
import { MODULE_AVAILABILITY } from "./moduleAvailability";
import { revalidateTenantScope } from './accountGroupContext';
import { hasPersonalMapActions as readPersonalMapActions } from "../../db/talentMap/internalPersonal";

type QualificationScope = string | null;

export type AccessManifestDependencies = {
  getQualificationScope(session: AuthenticatedUser): Promise<QualificationScope>;
  hasDevelopmentAccess?(session: AuthenticatedUser): Promise<boolean>;
  hasAssignedDirectoryInterview?(session: AuthenticatedUser): Promise<boolean>;
  hasAssignedRecruitmentWork?(session: AuthenticatedUser): Promise<boolean>;
  getManagerPersonalAccess?(session: AuthenticatedUser): Promise<{ qualification: boolean; talentMap: boolean }>;
  hasPersonalMapActions?(session: AuthenticatedUser): Promise<boolean>;
};

const available = (): CapabilityAccess => ({
  state: "available",
  canView: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  reason: "已获得访问权限。",
});

const readOnly = (): CapabilityAccess => ({
  state: "read-only",
  canView: true,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  reason: "当前角色为只读访问。",
});

const requestAccess = (): CapabilityAccess => ({
  state: "request-access",
  canView: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  reason: "请申请访问权限。",
});

const temporarilyClosed = (): CapabilityAccess => ({
  state: "temporarily-closed",
  canView: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  reason: "该模块暂时关闭。",
});

const BASE_ACCESS: Record<ReturnType<typeof canonicalUserRole>, Record<Exclude<CapabilityId, "probation" | "talentMap">, CapabilityAccess>> = {
  owner: {
    talent: available(),
    operations: available(), projects: available(), knowledge: available(), "knowledge.governance": available(),
    recruitment: available(), compensation: available(), "compensation.job-grades": available(), performance: available(), qualification: available(),
    "accounts.governance": available(), "employees.governance": available(), "ai.runs": available(), "ai.execute": available(),
  },
  hrvp: {
    talent: requestAccess(),
    operations: available(), projects: available(), knowledge: available(), "knowledge.governance": available(),
    recruitment: available(), compensation: available(), "compensation.job-grades": available(), performance: available(), qualification: available(),
    "accounts.governance": requestAccess(), "employees.governance": available(), "ai.runs": available(), "ai.execute": available(),
  },
  hr_specialist: {
    talent: requestAccess(),
    operations: available(), projects: available(), knowledge: available(), "knowledge.governance": available(),
    recruitment: available(), compensation: requestAccess(), "compensation.job-grades": requestAccess(), performance: requestAccess(), qualification: available(),
    "accounts.governance": requestAccess(), "employees.governance": available(), "ai.runs": available(), "ai.execute": available(),
  },
  recruitment_specialist: {
    talent: requestAccess(),
    operations: requestAccess(), projects: requestAccess(), knowledge: requestAccess(), "knowledge.governance": requestAccess(),
    recruitment: available(), compensation: requestAccess(), "compensation.job-grades": requestAccess(), performance: requestAccess(), qualification: requestAccess(),
    "accounts.governance": requestAccess(), "employees.governance": requestAccess(), "ai.runs": available(), "ai.execute": available(),
  },
  department_manager: {
    talent: available(),
    operations: available(), projects: available(), knowledge: available(), "knowledge.governance": requestAccess(),
    recruitment: readOnly(), compensation: requestAccess(), "compensation.job-grades": requestAccess(), performance: readOnly(), qualification: requestAccess(),
    "accounts.governance": requestAccess(), "employees.governance": readOnly(), "ai.runs": available(), "ai.execute": available(),
  },
  member: {
    talent: available(),
    operations: available(), projects: available(), knowledge: available(), "knowledge.governance": requestAccess(),
    recruitment: requestAccess(), compensation: requestAccess(), "compensation.job-grades": requestAccess(), performance: requestAccess(), qualification: readOnly(),
    "accounts.governance": requestAccess(), "employees.governance": requestAccess(), "ai.runs": available(), "ai.execute": available(),
  },
  visitor: {
    talent: requestAccess(),
    operations: readOnly(), projects: requestAccess(), knowledge: readOnly(), "knowledge.governance": requestAccess(),
    recruitment: requestAccess(), compensation: requestAccess(), "compensation.job-grades": requestAccess(), performance: requestAccess(), qualification: requestAccess(),
    "accounts.governance": requestAccess(), "employees.governance": requestAccess(), "ai.runs": requestAccess(), "ai.execute": requestAccess(),
  },
};

async function defaultQualificationScope(session: AuthenticatedUser): Promise<QualificationScope> {
  const { env } = await import("cloudflare:workers");
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return null;
  const { getQualificationScopeWithDb } = await import("../../db/qualificationScope");
  return getQualificationScopeWithDb(database, session);
}

export async function hasAssignedDirectoryInterviewWithDb(database: D1Database, session: AuthenticatedUser) {
  if (!session.accountGroup || session.accountGroup.actorUserId !== session.userId ||
    session.accountGroup.actorUsername.toLowerCase() !== session.username.toLowerCase()) return false;
  try {
    const scope = await revalidateTenantScope(database,session.accountGroup);
    if (scope.effectiveRole === 'visitor') return false;
    const {interviewerAliases} = await import('../../db/recruitment/interviewDirectory');
    const aliases = await interviewerAliases(database,scope.accountGroupId,scope.actorUserId);
    if (!aliases.length) return false;
    return Boolean(await database.prepare(`SELECT 1 FROM recruitment_interviews i
      JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
      JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      JOIN json_each(i.interviewer_usernames) n WHERE i.account_group_id=? AND i.status<>'cancelled'
      AND n.value IN (SELECT value FROM json_each(?)) LIMIT 1`).bind(scope.accountGroupId,JSON.stringify(aliases)).first());
  } catch { return false; }
}

const DEFAULT_DEPENDENCIES: AccessManifestDependencies = {
  hasPersonalMapActions: async session => {
    if (!session.accountGroup) return false;
    const { env } = await import("cloudflare:workers");
    return readPersonalMapActions(env.DB, session.accountGroup);
  },
  hasAssignedRecruitmentWork: async session => {
    if (!session.accountGroup || session.accountGroup.actorUserId !== session.userId ||
        session.accountGroup.actorUsername !== session.username) return false;
    const { env } = await import("cloudflare:workers");
    const { hasAssignedRecruitmentWorkWithDb } = await import("../../db/recruitment/policy");
    return hasAssignedRecruitmentWorkWithDb(env.DB, session.accountGroup);
  },
  getManagerPersonalAccess: async session => {
    const empty = { qualification: false, talentMap: false };
    if (!session.accountGroup || session.accountGroup.actorUserId !== session.userId ||
        session.accountGroup.actorUsername !== session.username || session.role !== 'department_manager') return empty;
    const { env } = await import("cloudflare:workers");
    const scope = await revalidateTenantScope(env.DB, session.accountGroup);
    if (scope.effectiveRole !== 'department_manager') return empty;
    const [review, talentMap] = await Promise.all([
      env.DB.prepare(`SELECT 1 FROM qualification_review_assignments a JOIN qualification_review_cases c
        ON c.account_group_id=a.account_group_id AND c.id=a.case_id WHERE a.account_group_id=?
        AND a.reviewer_user_id=? AND a.status<>'cancelled' AND c.status<>'cancelled'
        AND COALESCE(c.archived_at,'')='' LIMIT 1`).bind(scope.accountGroupId, scope.actorUserId).first().catch(() => null),
      readPersonalMapActions(env.DB, scope).catch(() => false),
    ]);
    return { qualification: Boolean(review), talentMap };
  },
  hasAssignedDirectoryInterview: async session => {
    const {env} = await import("cloudflare:workers");
    return hasAssignedDirectoryInterviewWithDb(env.DB,session);
  },
  getQualificationScope: defaultQualificationScope,
};

function cloneCapabilities(source: Record<CapabilityId, CapabilityAccess>) {
  return Object.fromEntries(
    CAPABILITY_IDS.map((capability) => [capability, { ...source[capability] }]),
  ) as Record<CapabilityId, CapabilityAccess>;
}

function applyTemporaryClosures(capabilities: Record<CapabilityId, CapabilityAccess>) {
  for (const capability of CAPABILITY_IDS) {
    if (
      MODULE_AVAILABILITY[capability] === "temporarily-closed" &&
      capabilities[capability].state !== "request-access"
    ) {
      capabilities[capability] = temporarilyClosed();
    }
  }
}

function freezeCapabilities(capabilities: Record<CapabilityId, CapabilityAccess>) {
  for (const capability of CAPABILITY_IDS) {
    Object.freeze(capabilities[capability]);
  }
  return Object.freeze(capabilities) as Record<CapabilityId, CapabilityAccess>;
}

export async function resolveAccessManifest(
  session: AuthenticatedUser,
  dependencies: AccessManifestDependencies = DEFAULT_DEPENDENCIES,
): Promise<AccessManifest> {
  const membershipRole = session.accountGroup?.effectiveRole ?? session.role;
  const displayRole = accountRoleForDisplay(membershipRole, session.displayRole ?? session.role);
  const role = canonicalUserRole(membershipRole);
  const canManageTalent = hasOwnerPermissions(role);
  const capabilities = cloneCapabilities({
    ...BASE_ACCESS[role],
    talentMap: canManageTalent ? available() : requestAccess(),
    probation: role === "visitor" || role === "recruitment_specialist" ? requestAccess() : {
      ...available(), canCreate: canManageTalent, canDelete: canManageTalent,
    },
  });
  const scopeSummary: string[] = [];
  capabilities.talent={...requestAccess(),reason:'人才盘点功能已永久移除。'};

  if (role !== 'visitor') {
    if (role === 'department_manager') {
      const hasDepartment = await dependencies.getQualificationScope(session).catch(() => null) === 'department_manager';
      const personal = hasDepartment ? undefined : await dependencies.getManagerPersonalAccess?.(session).catch(() => undefined);
      capabilities.recruitment = requestAccess();
      capabilities.qualification = requestAccess();
      capabilities.talentMap = requestAccess();
      if (hasDepartment) {
        capabilities.recruitment = readOnly();
        capabilities.qualification = readOnly();
        capabilities.talentMap = readOnly();
        scopeSummary.push('recruitment:managed-departments', 'qualification:managed-departments',
          'talent-map:managed-departments', 'probation:managed-departments');
      } else {
        capabilities['employees.governance'] = requestAccess();
        if (personal?.qualification) {
          capabilities.qualification = { ...readOnly(), reason: '可查看分配给本人的正式评审并提交意见。' };
          scopeSummary.push('qualification:assigned-reviews');
        }
        if (personal?.talentMap) {
          capabilities.talentMap = { ...readOnly(), reason: '可查看已发给本人的发展行动。' };
          scopeSummary.push('talent-map:personal-actions');
        }
        if (await dependencies.hasAssignedDirectoryInterview?.(session).catch(() => false)) {
          capabilities.recruitment = { ...readOnly(), reason: '可查看受邀面试并填写本人反馈。' };
          scopeSummary.push('recruitment:assigned-directory-interviews');
        }
      }
    } else if (canManageTalent) {
      capabilities.recruitment = available();
      scopeSummary.push('recruitment:all-members', 'qualification:all-members');
    } else if (role === 'recruitment_specialist') {
      capabilities.recruitment = available();
      scopeSummary.push('recruitment:all-members');
    } else {
      const [assignedWork, interview, personalActions] = await Promise.all([
        dependencies.hasAssignedRecruitmentWork?.(session).catch(() => false),
        dependencies.hasAssignedDirectoryInterview?.(session).catch(() => false),
        dependencies.hasPersonalMapActions?.(session).catch(() => false),
      ]);
      scopeSummary.push("qualification:self");
      if (personalActions) {
        capabilities.talentMap = readOnly();
        scopeSummary.push("talent-map:personal-actions");
      }
      if (assignedWork) {
        capabilities.recruitment = { ...available(), canCreate: false, canDelete: false, reason: '可办理明确分配给本人的招聘任务。' };
        scopeSummary.push('recruitment:assigned-work');
        if (interview) scopeSummary.push('recruitment:assigned-directory-interviews');
      } else if (interview) {
        capabilities.recruitment = { ...readOnly(), reason:'可查看受邀面试并填写本人反馈。' };
        scopeSummary.push('recruitment:assigned-directory-interviews');
      } else {
        capabilities.recruitment = requestAccess();
      }
    }
  }

  applyTemporaryClosures(capabilities);
  for (const capability of ['compensation', 'compensation.job-grades', 'performance'] as const) {
    capabilities[capability] = { ...requestAccess(), reason: '该模块已移除。' };
  }

  return {
    role: displayRole,
    scopeSummary: scopeSummary.join(", ") || "none",
    capabilities: freezeCapabilities(capabilities),
  };
}
