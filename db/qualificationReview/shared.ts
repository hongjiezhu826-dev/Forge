import { env } from "cloudflare:workers";

import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { hasCapability } from "../../app/auth/capabilities";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import type { TenantScope } from "../accountGroupTypes";
import { getEmployeeGovernanceAccess } from "../employeeGovernance";
import { resolveWorkflowRole, exactDepartmentScope } from "../qualificationReviewPolicy.mjs";
import { tenantTransactionCheck } from "../tenantTransactions";

import { qualificationReviewError } from "./errors";
import type { WorkflowRole, AccountRow, CaseRow } from "./types";

function getD1() {
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw qualificationReviewError("任职资格评审数据存储尚未配置。", 500);
  return database;
}

export async function ready(session: AuthenticatedUser) {
  const database = getD1();
  const scope = requireTenantScope(session);
  if (scope.actorUserId !== session.userId || scope.actorUsername !== session.username || scope.effectiveRole !== session.role) {
    throw qualificationReviewError("企业会话已变化，请重新登录。", 409);
  }
  await revalidateTenantScope(database, scope);
  return { database, scope };
}

export function clip(value: unknown, max = 4_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export async function workflowContext(session: AuthenticatedUser) {
  const access = await getEmployeeGovernanceAccess(session, "master");
  const role = resolveWorkflowRole(session.role, hasCapability(session.role, "qualification.workspace.adminWrite")) as WorkflowRole | null;
  if (!role) {
    throw qualificationReviewError("当前账号没有正式任职资格评审权限。", 403);
  }
  if (role === "hrbp" && !access.scopes.length) {
    throw qualificationReviewError("当前 HRBP 尚未配置有效的任职资格职责范围。", 403);
  }
  return { role, access };
}

export function asSession(row: AccountRow): AuthenticatedUser {
  return {
    userId: row.id,
    username: row.username,
    role: row.role as AuthenticatedUser["role"],
    displayName: row.display_name || row.username,
    avatarKey: "",
    tokenVersion: 0,
  };
}

export async function activeAccount(database: D1Database, scope: TenantScope, userId: string, role?: string) {
  const row = await database.prepare(`SELECT u.id,u.username,m.role,u.display_name,u.status FROM forge_users u
    JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active'
    WHERE u.id=? AND u.status='active'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
      ${role ? " AND m.role=?" : ""} LIMIT 1`)
    .bind(scope.accountGroupId, ...(role ? [userId, role] : [userId])).first<AccountRow>();
  return row ?? null;
}

// 附上预评结果时才写入案例的 ai_run_key，排队时 AI 运行已记录输入快照。
export const registeredFormalReview = `EXISTS(SELECT 1 FROM forge_ai_runs run WHERE run.account_group_id=c.account_group_id
  AND run.surface='qualification' AND run.source_path='/qualification' AND run.schema_version='qualification-v1' AND run.source_id='review:'||c.id
  AND json_valid(run.input_snapshot) AND json_extract(run.input_snapshot,'$.payload.action')='review'
  AND coalesce(json_extract(run.input_snapshot,'$.payload.input.caseId'),json_extract(run.input_snapshot,'$.payload.input.id'))=c.id
  AND json_extract(run.input_snapshot,'$.payload.input.employee.employeeRecordId')=c.employee_record_id
  AND json_extract(run.input_snapshot,'$.payload.input.standard.id')=c.standard_id
  AND json_extract(run.input_snapshot,'$.payload.input.standard.version')=c.standard_version
  AND json_extract(run.input_snapshot,'$.payload.input.targetLevel')=c.target_level)`;

export async function loadCase(database: D1Database, scope: TenantScope, caseId: string) {
  const row = await database.prepare(`SELECT c.*,u.display_name AS hrbp_display_name,CASE WHEN c.status='awaiting_ai_pre_review' AND c.ai_run_key='' THEN ${registeredFormalReview} ELSE 0 END AS pre_review_started
    FROM qualification_review_cases c
    LEFT JOIN account_group_memberships m ON m.account_group_id=c.account_group_id AND m.user_id=c.hrbp_user_id
    LEFT JOIN forge_users u ON u.id=m.user_id
    WHERE c.account_group_id=? AND c.id=? LIMIT 1`).bind(scope.accountGroupId, caseId).first<CaseRow>();
  if (!row) throw qualificationReviewError("评审任务不存在。", 404);
  return row;
}

export function caseWriteCheck(database: D1Database, scope: TenantScope, row: CaseRow) {
  return tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM qualification_review_cases c
    WHERE c.account_group_id=? AND c.id=? AND c.version=? AND ?=1)`,
  scope.accountGroupId, String(row.id), Number(row.version), Number(hasCapability(scope.effectiveRole, "qualification.workspace.adminWrite")));
}

export function activeMemberCheck(database: D1Database, scope: TenantScope, userId: string, role: string) {
  return tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM account_group_memberships m
    JOIN forge_users u ON u.id=m.user_id AND u.status='active'
    WHERE m.account_group_id=? AND m.user_id=? AND m.status='active' AND m.role=?
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`,
  scope.accountGroupId, userId, role);
}

export async function assertCaseGovernance(
  session: AuthenticatedUser,
  row: CaseRow,
  allowOwner = true,
) {
  const { role, access } = await workflowContext(session);
  if (allowOwner && role === "owner") return;
  if (role !== "hrbp" || String(row.hrbp_user_id) !== session.userId) {
    throw qualificationReviewError("只能处理分配给自己的部门评审任务。", 403);
  }
  if (!exactDepartmentScope(access.scopes, { centerId: String(row.center_id), departmentId: String(row.department_id) })) {
    throw qualificationReviewError("当前 HRBP 已不再负责该员工所在部门。", 403);
  }
}

export function assertExpectedCaseVersion(row: CaseRow, value: unknown) {
  const expectedVersion = Number(value);
  if (!Number.isInteger(expectedVersion) || expectedVersion <= 0) {
    throw qualificationReviewError("评审案例版本无效，请刷新后重试。", 400);
  }
  if (Number(row.version) !== expectedVersion) {
    throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  }
  return expectedVersion;
}
