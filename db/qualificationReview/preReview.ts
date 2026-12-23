import { requireTenantScope } from "../../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import type { QualificationPreReviewSnapshot } from "../../app/qualification/reviewWorkflowTypes";
import type { QualificationEmployee } from "../../app/qualification/types";
import { type AiRunActor, getUnifiedRun } from "../../features/ai/runRepository";
import { decodeAiRunKey, type AiRunView } from "../../features/ai/runTypes";
import { runTenantTransaction } from "../tenantTransactions";

import { qualificationReviewError } from "./errors";
import { validatedPreReviewSnapshot, qualificationReviewRunInput, validTimestamp } from "./preReviewSnapshots";
import { listQualificationReviewWorkflow } from "./queries";
import {
  workflowContext,
  ready,
  clip,
  loadCase,
  assertCaseGovernance,
  parseJson,
  assertExpectedCaseVersion,
  caseWriteCheck,
} from "./shared";
import type { CaseRow } from "./types";

function actorFrom(session: AuthenticatedUser): AiRunActor {
  return { accountGroup: session.accountGroup, role: session.role, userId: session.userId, username: session.username };
}

async function loadManageablePreReviewCase(
  session: AuthenticatedUser,
  input: Record<string, unknown>,
) {
  const { role } = await workflowContext(session);
  if (role !== "owner" && role !== "hrbp") {
    throw qualificationReviewError("只有 Owner 或对应部门 HRBP 可以处理 AI 预评。", 403);
  }
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  if (!caseId) throw qualificationReviewError("请选择要处理的评审案例。", 400);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  if (String(row.status) !== "awaiting_ai_pre_review") {
    throw qualificationReviewError("该案例已离开 AI 预评阶段，请刷新后重试。", 409);
  }
  const employee = parseJson<QualificationEmployee>(row.employee_snapshot, {} as QualificationEmployee);
  if (!Array.isArray(employee.materials) || !employee.materials.some((material) => Boolean(material.objectKey))) {
    throw qualificationReviewError("请先上传并锁定至少一份可下载的本次认证材料，再启动或跳过 AI 预评。", 409);
  }
  const expectedVersion = assertExpectedCaseVersion(row, input.expectedVersion);
  return { database, row, caseId, expectedVersion };
}

async function authorizedRunFromKey(
  database: D1Database,
  session: AuthenticatedUser,
  runKeyInput: unknown,
) {
  const runKey = clip(runKeyInput, 2_048);
  if (!runKey) throw qualificationReviewError("请选择本案例的 AI 运行记录。", 400);
  let ref;
  try {
    ref = decodeAiRunKey(runKey);
  } catch {
    throw qualificationReviewError("AI 运行引用无效。", 400);
  }
  const run = await getUnifiedRun(database, actorFrom(session), ref);
  if (!run || run.runKey !== runKey) {
    throw qualificationReviewError("AI 运行不存在或当前账号无权读取。", 400);
  }
  return run;
}

function assertRunOrigin(session: AuthenticatedUser, run: AiRunView, row: CaseRow) {
  const allowedUsernames = new Set([
    session.username,
    String(row.hrbp_username || ""),
    String(row.created_by || ""),
  ].map((value) => value.trim().toLowerCase()).filter(Boolean));
  if (!allowedUsernames.has(run.username.trim().toLowerCase())) {
    throw qualificationReviewError("AI 运行由无关账号创建，不能附着到当前评审案例。", 400);
  }
}

async function persistPreReviewTransition(
  database: D1Database,
  session: AuthenticatedUser,
  row: CaseRow,
  expectedVersion: number,
  snapshot: QualificationPreReviewSnapshot,
  action: "ai_pre_review_attached" | "ai_pre_review_overridden",
  detail: Record<string, unknown>,
) {
  const scope = requireTenantScope(session);
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases
      SET status='awaiting_distribution',ai_run_key=?,ai_pre_review_snapshot=?,ai_completed_at=?,ai_override_reason=?,
        version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='awaiting_ai_pre_review' AND version=?`)
      .bind(scope.accountGroupId, snapshot.runKey, JSON.stringify(snapshot), snapshot.completedAt, snapshot.overrideReason, now, String(row.id), expectedVersion),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, String(row.id), session.userId, session.username, action, JSON.stringify(detail), now),
  ], { requiredChanges: [0, 1], checks: [caseWriteCheck(database, scope, row)] });
  return listQualificationReviewWorkflow(session);
}

export async function attachQualificationPreReview(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { database, row, expectedVersion } = await loadManageablePreReviewCase(session, input);
  const run = await authorizedRunFromKey(database, session, input.runKey);
  assertRunOrigin(session, run, row);
  const snapshot = validatedPreReviewSnapshot(run, row);
  return persistPreReviewTransition(database, session, row, expectedVersion, snapshot, "ai_pre_review_attached", {
    runKey: run.runKey,
    mode: snapshot.mode,
    completedAt: snapshot.completedAt,
    reviewId: snapshot.reviewId,
  });
}

export async function overrideQualificationPreReview(session: AuthenticatedUser, input: Record<string, unknown>) {
  const reason = clip(input.reason, 2_000);
  if (!reason) throw qualificationReviewError("请填写跳过 AI 预评的业务原因。", 400);
  const { database, row, expectedVersion } = await loadManageablePreReviewCase(session, input);
  const requestedRunKey = clip(input.runKey, 2_048);
  const startupFailureCode = clip(input.startupFailureCode, 120);
  let run: AiRunView | null = null;
  if (requestedRunKey) {
    run = await authorizedRunFromKey(database, session, requestedRunKey);
    assertRunOrigin(session, run, row);
    qualificationReviewRunInput(run, row);
    if (run.status !== "failed" && run.status !== "canceled") {
      throw qualificationReviewError("只有失败或已取消的 AI 运行才能作为人工跳过依据。", 409);
    }
  } else if (!startupFailureCode) {
    throw qualificationReviewError("请关联失败的 AI 运行，或记录明确的启动失败代码。", 400);
  }
  const completedAt = run && validTimestamp(run.completedAt) ? run.completedAt : new Date().toISOString();
  const snapshot: QualificationPreReviewSnapshot = {
    mode: "audited-override",
    runKey: run?.runKey ?? "",
    reviewId: "",
    items: [],
    strengths: [],
    gaps: [],
    conclusion: "pending",
    calibrationNote: "AI 预评未完成，本次由人工审计跳过。",
    completedAt,
    overrideReason: reason,
    overriddenBy: session.username,
  };
  return persistPreReviewTransition(database, session, row, expectedVersion, snapshot, "ai_pre_review_overridden", {
    runKey: snapshot.runKey,
    runStatus: run?.status ?? "startup_failed",
    startupFailureCode,
    reason,
  });
}
