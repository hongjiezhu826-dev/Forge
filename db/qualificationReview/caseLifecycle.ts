import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import {
  canCancelQualificationReviewCase,
  canArchiveQualificationReviewCase,
} from "../qualificationReviewPolicy.mjs";
import { runTenantTransaction } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";

import { qualificationReviewError } from "./errors";
import { listQualificationReviewWorkflow } from "./queries";
import { workflowContext, ready, clip, loadCase, assertCaseGovernance, caseWriteCheck } from "./shared";

export async function cancelQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { role } = await workflowContext(session);
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  if (!caseId) throw qualificationReviewError("请选择要删除的评审案例。", 400);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  const previousStatus = String(row.status);
  if (!canCancelQualificationReviewCase(role, previousStatus)) {
    throw qualificationReviewError("该案例不能按进行中任务取消；终态案例请使用归档。", 409);
  }
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion <= 0) {
    throw qualificationReviewError("评审案例版本无效，请刷新后重试。", 400);
  }
  if (Number(row.version) !== expectedVersion) {
    throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  }

  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const assignmentCount = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT COUNT(*) AS total
    FROM qualification_review_assignments WHERE account_group_id=(SELECT id FROM review_tenant) AND case_id=? AND status IN ('assigned','draft')`)
      .bind(scope.accountGroupId, caseId).first<{ total: number }>();
  const actionAssignees = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT DISTINCT assigned_to FROM forge_action_items
    WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
      AND deleted_at='' AND (source_id=? OR json_extract(metadata,'$.caseId')=?)`)
      .bind(scope.accountGroupId, caseId, caseId).all<{ assigned_to: string }>();
  const summaryInvalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [session.username, ...(actionAssignees.results ?? []).map((item) => item.assigned_to)],
  });
  const results = await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases
      SET status='cancelled',version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status=? AND version=?`)
      .bind(scope.accountGroupId, now, caseId, previousStatus, expectedVersion),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, caseId, session.userId, session.username, "case_cancelled", JSON.stringify({
        previousStatus,
        cancelledAssignments: Number(assignmentCount?.total || 0),
      }), now),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_assignments
      SET status='cancelled',version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND case_id=? AND status IN ('assigned','draft')
        AND EXISTS(SELECT 1 FROM qualification_review_audit_events
          WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND action='case_cancelled')`)
      .bind(scope.accountGroupId, now, caseId, auditId, caseId),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE forge_action_items SET status='rejected',updated_at=?,version=version+1
      WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
        AND deleted_at='' AND (source_id=? OR json_extract(metadata,'$.caseId')=?) AND status IN ('pending','snoozed')`)
      .bind(scope.accountGroupId, now, caseId, caseId),
    summaryInvalidation,
  ], { requiredChanges: [0, 1], checks: [caseWriteCheck(database, scope, row)] });
  if (!results[0].meta.changes) throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  return listQualificationReviewWorkflow(session);
}

export async function archiveQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { role } = await workflowContext(session);
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  if (!caseId) throw qualificationReviewError("请选择要归档的评审案例。", 400);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  const previousStatus = String(row.status);
  if (!canArchiveQualificationReviewCase(role, previousStatus)) {
    throw qualificationReviewError("只有已推荐、已完成或已拒绝的案例可以归档。", 409);
  }
  if (String(row.archived_at || "")) {
    throw qualificationReviewError("评审案例已经归档。", 409);
  }
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion <= 0) {
    throw qualificationReviewError("评审案例版本无效，请刷新后重试。", 400);
  }
  if (Number(row.version) !== expectedVersion) {
    throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  }

  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const actionAssignees = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT DISTINCT assigned_to FROM forge_action_items
    WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
      AND deleted_at='' AND (source_id=? OR json_extract(metadata,'$.caseId')=?)`)
      .bind(scope.accountGroupId, caseId, caseId).all<{ assigned_to: string }>();
  const summaryInvalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [session.username, ...(actionAssignees.results ?? []).map((item) => item.assigned_to)],
  });
  const results = await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases
      SET archived_at=?,archived_by=?,version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status=? AND archived_at='' AND version=?`)
      .bind(scope.accountGroupId, now, session.username, now, caseId, previousStatus, expectedVersion),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, caseId, session.userId, session.username, "case_archived", JSON.stringify({
        previousStatus,
        finalDecision: String(row.final_decision || "pending"),
      }), now),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE forge_action_items SET status='rejected',updated_at=?,version=version+1
      WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
        AND deleted_at='' AND (source_id=? OR json_extract(metadata,'$.caseId')=?) AND status IN ('pending','snoozed')
        AND EXISTS(SELECT 1 FROM qualification_review_audit_events
          WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND action='case_archived')`)
      .bind(scope.accountGroupId, now, caseId, caseId, auditId, caseId),
    summaryInvalidation,
  ], { requiredChanges: [0, 1], checks: [caseWriteCheck(database, scope, row)] });
  if (!results[0].meta.changes) throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  return listQualificationReviewWorkflow(session);
}
