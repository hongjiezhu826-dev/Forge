import { isRemovedModuleAiSurface } from "../removedModuleSurfaces";
import { meetingActionRunGuard } from "../meetingActionRunAccess";
import { feishuAssistantRunGuard } from "../feishuAssistantRunAccess";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import { requireTenantScope, revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import type { TenantScope } from "../../../db/accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "../../../db/tenantTransactions";
import { decideCurrentOperationAccess } from "../../../db/operationAuthorization";
import { canAccessRecruitmentAiRun, recruitmentAiWriteGuard } from "../recruitmentRunAccess";
import { compensationAiWriteGuard, specialistCompensationAiGuard } from "../compensationRunAccess";
import { qualificationIdpWriteGuard } from "../qualificationIdpRunAccess";
import { canAccessPerformanceAiRun, performanceAiWriteGuard } from "../performanceRunAccess";
import { comparisonAiGuard } from "../../../db/projectComparisonAccess";
import { stakeholderStrategyAiGuard } from "../../../db/projectStakeholderStrategyAccess";
import type { RecruitmentActor } from "../../../db/recruitment/types";
import type { AiRunRow } from "../runAdapters";
import type { AiRunRef } from "../runTypes";
import type { AiRunActor } from "./types";
import { AiRunRepositoryError, rawRun } from "./shared";

export function recruitmentActor(actor: AiRunActor): RecruitmentActor {
  return { accountGroup: actor.accountGroup, userId: actor.userId, role: actor.role, username: actor.username };
}

export async function aiActorScope(database: D1Database, actor: AiRunActor): Promise<TenantScope> {
  const scope = requireTenantScope(actor);
  if (scope.actorUsername.toLowerCase() !== actor.username.toLowerCase()
    || (actor.userId && scope.actorUserId !== actor.userId) || scope.effectiveRole !== actor.role) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行权限上下文不匹配。");
  }
  const current = await revalidateTenantScope(database, scope);
  if (current.membershipVersion !== scope.membershipVersion || current.effectiveRole !== scope.effectiveRole
    || current.platformRole !== scope.platformRole) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 运行权限已变化，请刷新后重试。");
  }
  return current;
}

export function scopedRef(ref: AiRunRef, scope: TenantScope): AiRunRef {
  if (ref.accountGroupId && ref.accountGroupId !== scope.accountGroupId) {
    throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  }
  return { ...ref, accountGroupId: scope.accountGroupId };
}

export function parseExecutionScope(row: AiRunRow, username: string): TenantScope {
  let stored: unknown;
  try { stored = JSON.parse(String(row.execution_scope || "")); } catch { stored = null; }
  const scope = stored && typeof stored === "object" ? stored as TenantScope : null;
  if (!scope || scope.accountGroupId !== row.account_group_id || scope.actorUsername !== username
    || typeof scope.actorUserId !== "string" || !scope.actorUserId
    || !Number.isInteger(scope.actorTokenVersion)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 任务缺少有效的企业执行授权，请重新发起。");
  }
  return scope;
}

/** 读取服务端创建运行时保存的授权上下文，沿用当时的企业。 */
export async function getAiRunExecutionScope(database: D1Database, ref: AiRunRef, storedRow?: AiRunRow) {
  const row = storedRow ?? await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  const scope = parseExecutionScope(row, String(ref.store === "generic" ? row.username : row.created_by));
  const actor = { accountGroup: scope, userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole };
  await aiActorScope(database, actor);
  if (!await canWrite(database, actor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 任务的数据访问权限已撤销。");
  }
  if(row.surface==='project-stakeholder-strategy'){const guard=await stakeholderStrategyAiGuard(database,scope,row,true,true);if(!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','策略输入或访问权限已变化。');}
  if(row.surface==='project-deliverable-lens'){const guard=await comparisonAiGuard(database,scope,row,true,true);if(!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','核对输入版本或访问权限已变化。');}
  return scope;
}

function meetingRunIdentity(row: AiRunRow) {
  return { id: String(row.id), source_id: String(row.source_id), username: String(row.username ?? ''), project_id: String(row.project_id ?? '') };
}

export async function canRead(database: D1Database, actor: AiRunActor, ref: AiRunRef, row: AiRunRow) {
  if (isRemovedModuleAiSurface(row.surface)) return false;
  if (row.account_group_id !== requireTenantScope(actor).accountGroupId) return false;
  if (row.surface === 'compensation' || row.surface === 'specialist-compensation') {
    if (row.project_id && !await projectRunAccess(database, actor, row, 'read')) return false;
    const guard = row.surface === 'compensation' ? compensationAiWriteGuard(requireTenantScope(actor), row)
      : specialistCompensationAiGuard(requireTenantScope(actor), row);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  if (row.surface === 'feishu-meeting-actions') {
    const guard = await meetingActionRunGuard(database, requireTenantScope(actor), meetingRunIdentity(row), false, false);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  if (row.surface === 'feishu-assistant') {
    const guard = await feishuAssistantRunGuard(database, requireTenantScope(actor), row, true, false, false);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  if(row.surface==='project-deliverable-lens'){const guard=await comparisonAiGuard(database,requireTenantScope(actor),row);return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());}
  if(row.surface==='project-stakeholder-strategy'){const guard=await stakeholderStrategyAiGuard(database,requireTenantScope(actor),row);return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());}
  if (ref.store === "recruitment") return canAccessRecruitmentAiRun(database, recruitmentActor(actor), row);
  if(row.surface==='performance')return canAccessPerformanceAiRun(database,requireTenantScope(actor),row);
  const projectId = String(row.project_id || "");
  if (!projectId) {
    return hasOwnerPermissions(actor.role)
      || String(row.username || "").toLowerCase() === actor.username.toLowerCase();
  }
  return projectRunAccess(database, actor, row, "read");
}

export async function canWrite(database: D1Database, actor: AiRunActor, ref: AiRunRef, row: AiRunRow, appliedReceiptId?: string) {
  if (isRemovedModuleAiSurface(row.surface)) return false;
  if (row.account_group_id !== requireTenantScope(actor).accountGroupId) return false;
  if (row.surface === 'feishu-meeting-actions') {
    const guard = await meetingActionRunGuard(database, requireTenantScope(actor), meetingRunIdentity(row));
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  if (row.surface === 'feishu-assistant') {
    const guard = await feishuAssistantRunGuard(database, requireTenantScope(actor), row);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  if(row.surface==='project-deliverable-lens'){const guard=await comparisonAiGuard(database,requireTenantScope(actor),row,true);return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());}
  if(row.surface==='project-stakeholder-strategy'){const guard=await stakeholderStrategyAiGuard(database,requireTenantScope(actor),row,true);return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());}
  if (ref.store === "recruitment") return canAccessRecruitmentAiRun(database, recruitmentActor(actor), row, true);
  if(row.surface==='performance'){
    const guard=performanceAiWriteGuard(requireTenantScope(actor),row,appliedReceiptId);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  const idpGuard = qualificationIdpWriteGuard(requireTenantScope(actor), row, appliedReceiptId);
  if (idpGuard && !await database.prepare(`SELECT 1 WHERE ${idpGuard.sql}`).bind(...idpGuard.bindings).first()) return false;
  if (row.surface === "compensation" || row.surface === 'specialist-compensation') {
    const guard = row.surface === 'compensation' ? compensationAiWriteGuard(requireTenantScope(actor), row)
      : specialistCompensationAiGuard(requireTenantScope(actor), row, true);
    return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  }
  const projectId = String(row.project_id || "");
  if (!projectId) {
    return hasOwnerPermissions(actor.role)
      || String(row.username || "").toLowerCase() === actor.username.toLowerCase();
  }
  const createdByActor = String(row.username || "").toLowerCase() === actor.username.toLowerCase();
  return projectRunAccess(database, actor, row, createdByActor ? "read" : "update");
}

export async function projectRunAccess(database: D1Database, actor: AiRunActor, row: AiRunRow, action: "read" | "update") {
  const scope = requireTenantScope(actor);
  const projectId = String(row.project_id || "");
  const project = await database.prepare(`SELECT p.deleted_at,m.project_role FROM project_hubs p
    LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.id=?`)
    .bind(scope.actorUsername, scope.accountGroupId, projectId).first<{ deleted_at: string; project_role: string | null }>();
  if (!project) return false;
  return decideCurrentOperationAccess({
    actorId: scope.actorUserId, actorName: scope.actorUsername, actorRole: scope.effectiveRole,
    resourceId: projectId, resourceKind: "project", action,
  }, {
    projectId, projectRole: project.project_role, relatedActorNames: [],
    sharedRead: true, projectLifecycle: project.deleted_at ? "deleted" : "active",
  }).allowed;
}

export async function sourceWriteGuard(database:D1Database,scope: TenantScope, ref: AiRunRef, row: AiRunRow, appliedReceiptId?: string, fresh=true) {
  if (isRemovedModuleAiSurface(row.surface)) return { sql: "0=1", bindings: [] };
  if (row.surface === 'feishu-meeting-actions') return meetingActionRunGuard(database, scope, meetingRunIdentity(row));
  if (row.surface === 'feishu-assistant') return feishuAssistantRunGuard(database, scope, row);
  if(row.surface==='project-stakeholder-strategy')return stakeholderStrategyAiGuard(database,scope,row,true,fresh);
  if(row.surface==='project-deliverable-lens')return comparisonAiGuard(database,scope,row,true,true);
  if (ref.store === "recruitment") return recruitmentAiWriteGuard(scope, row);
  if(row.surface==='performance')return performanceAiWriteGuard(scope,row,appliedReceiptId);
  if (row.surface === "compensation") return compensationAiWriteGuard(scope, row);
  if (row.surface === 'specialist-compensation') return specialistCompensationAiGuard(scope, row, true);
  const idpGuard = qualificationIdpWriteGuard(scope, row, appliedReceiptId);
  if (idpGuard) return idpGuard;
  if (!row.project_id) {
    return { sql: "(?=1 OR lower(?)=lower(?))", bindings: [hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, row.username, scope.actorUsername] };
  }
  const creator = String(row.username).toLowerCase() === scope.actorUsername.toLowerCase();
  return { sql: `EXISTS(
    SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    AND (?=1 OR EXISTS(SELECT 1 FROM project_members m
      WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
      AND (?=1 OR (?='admin' AND m.project_role='pm') OR (?<>'admin' AND m.project_role IN ('sponsor','pm','pmo')))))
  )`, bindings: [scope.accountGroupId, String(row.project_id), hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    scope.actorUsername, creator ? 1 : 0, scope.effectiveRole, scope.effectiveRole] };
}

/** 在写入任务状态和审计记录的同一事务中重新校验来源权限。 */
export async function runAiTransaction(
  database: D1Database, scope: TenantScope, ref: AiRunRef, statements: D1PreparedStatement[],
  options: NonNullable<Parameters<typeof runTenantTransaction>[3]> & {preserveStaleInput?:boolean;relaxedSurfaceGuard?:boolean} = {},
  appliedReceiptId?: string,
) {
  const checks = [...(options.checks ?? [])];
  const row = await rawRun(database, ref);
  if (row) {
    if (options.relaxedSurfaceGuard) {
      // 调用方已授权清理终态记录。关联策略或干系人可能已删除，此处只复核租户范围。
      const table = ref.store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
      checks.push(tenantTransactionCheck(database,
        `EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND id=?)`, scope.accountGroupId, ref.id));
    } else {
      const guard = await sourceWriteGuard(database,scope, ref, row, appliedReceiptId,!options.preserveStaleInput);
      checks.push(tenantTransactionCheck(database, guard.sql, ...guard.bindings));
    }
  }
  if (ref.store === "recruitment" && row) {
    checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs
      WHERE account_group_id=? AND id=? AND subject_type=? AND subject_id=? AND requisition_id=? AND application_id=?)`,
    scope.accountGroupId, ref.id, row.subject_type, row.subject_id, row.requisition_id, row.application_id));
  }
  if (ref.store === "generic" && row?.project_id) {
    checks.push(tenantTransactionCheck(database,
      "EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=? AND project_id=?)", scope.accountGroupId, ref.id, row.project_id));
  }
  if (ref.store === "generic" && row?.surface === "compensation") checks.push(tenantTransactionCheck(database,
    "EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=? AND surface='compensation' AND source_id=?)",
    scope.accountGroupId, ref.id, row.source_id));
  return runTenantTransaction(database, scope, statements, { ...options, checks });
}
