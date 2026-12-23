import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import type { QualificationReviewRecommendation } from "../../app/qualification/reviewWorkflowTypes";
import { QUALIFICATION_REVIEW_RECOMMENDATIONS } from "../qualificationReviewPolicy.mjs";
import { hasCapability } from "../../app/auth/capabilities";
import { runTenantTransaction } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";

import { decisionRecipients } from "./decisionAccess";
import { qualificationReviewError } from "./errors";
import { listQualificationReviewWorkflow } from "./queries";
import {
  workflowContext,
  ready,
  clip,
  loadCase,
  assertCaseGovernance,
  caseWriteCheck,
  assertExpectedCaseVersion,
} from "./shared";

export async function recommendQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { role } = await workflowContext(session);
  if (role !== "owner" && role !== "hrbp") {
    throw qualificationReviewError("只有 Owner 或对应部门 HRBP 可以形成综合建议。", 403);
  }
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  if (String(row.status) !== "ready_for_synthesis") throw qualificationReviewError("全部评委提交后才能形成 HRBP 综合建议。", 409);
  const pending = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT COUNT(*) AS total FROM qualification_review_assignments
    WHERE account_group_id=(SELECT id FROM review_tenant) AND case_id=? AND status NOT IN ('submitted','cancelled')`)
      .bind(scope.accountGroupId, caseId).first<{ total: number }>();
  if (Number(pending?.total || 0) > 0) throw qualificationReviewError("仍有评委尚未提交意见。", 409);
  const recommendation = clip(input.recommendation, 40) as QualificationReviewRecommendation;
  if (!QUALIFICATION_REVIEW_RECOMMENDATIONS.has(recommendation)) throw qualificationReviewError("请选择有效的建议评审结果。", 400);
  const synthesisNote = clip(input.synthesisNote, 8_000);
  const feedbackNote = clip(input.feedbackNote, 4_000);
  if (!synthesisNote || !feedbackNote) throw qualificationReviewError("请填写综合意见以及给用人部门的反馈。", 400);
  const expectedVersion = Number(input.expectedVersion);
  if (Number.isFinite(expectedVersion) && expectedVersion > 0 && Number(row.version) !== expectedVersion) {
    throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  }
  const { recipients, authority, check } = await decisionRecipients(database, scope, row);
  const now = new Date().toISOString();
  const summaryInvalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [session.username, ...recipients.map((manager) => manager.username)],
  });
  const results = await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases SET status='recommended',recommendation=?,synthesis_note=?,feedback_note=?,
      recommended_at=?,decision_authority=?,decision_fallback_reason='',version=version+1,updated_at=? WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='ready_for_synthesis' AND version=?`)
      .bind(scope.accountGroupId, recommendation, synthesisNote, feedbackNote, now, authority, now, caseId, Number(row.version)),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES((SELECT id FROM review_tenant),?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), caseId, session.userId, session.username, "hrbp_recommended", JSON.stringify({ recommendation, decisionAuthority: authority }), now),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1
      WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type='qualification_review_synthesis' AND source_id=? AND deleted_at='' AND status IN ('pending','snoozed')`)
      .bind(scope.accountGroupId, now, caseId),
    ...recipients.map((manager) => database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO forge_action_items
      (account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,
       snoozed_until,deleted_at,metadata,created_at,updated_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,'qualification_review','','qualification_review_decision',?,?,?,'high','pending','','','',?,?,?
      WHERE EXISTS(SELECT 1 FROM qualification_review_cases WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='recommended' AND updated_at=?)`)
      .bind(scope.accountGroupId,
        crypto.randomUUID(),
        session.username,
        manager.username,
        caseId,
        `确认任职资格结果：${String(row.employee_name)} · ${String(row.target_level)}`,
        `${String(row.center_name)} / ${String(row.department_name)} · ${String(row.position)}。请代表用人部门确认最终结果。`,
        JSON.stringify({
          caseId,
          employeeRecordId: String(row.employee_record_id),
          targetLevel: String(row.target_level),
          workflowStage: "department_decision",
          decisionAuthority: authority,
          originPath: "/qualification#formal-review",
        }),
        now,
        now,
        caseId,
        now,
      )),
    summaryInvalidation,
  ], { requiredChanges: [0, 1], checks: [caseWriteCheck(database, scope, row), check] });
  if (!results[0]?.meta.changes) throw qualificationReviewError("综合建议提交冲突，请刷新后重试。", 409);
  // 用人部门终审后才回填员工的任职资格。
  return listQualificationReviewWorkflow(session);
}

export async function returnRecommendedQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { database, scope } = await ready(session);
  if (!hasCapability(scope.effectiveRole, "qualification.workspace.adminWrite")) {
    throw qualificationReviewError("当前账号无权退回综合建议。", 403);
  }
  const row = await loadCase(database, scope, clip(input.caseId, 100));
  const version = assertExpectedCaseVersion(row, input.expectedVersion);
  if (row.status !== "recommended" || row.archived_at) throw qualificationReviewError("只能退回待终审的案例。", 409);
  const caseId = String(row.id);
  const now = new Date().toISOString();
  const { results: tasks } = await database.prepare(`SELECT DISTINCT assigned_to FROM forge_action_items
    WHERE account_group_id=? AND source_id=? AND source_type IN ('qualification_review_decision','qualification_review_synthesis')
      AND deleted_at=''`).bind(scope.accountGroupId, caseId).all<{ assigned_to: string }>();
  const invalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [scope.actorUsername, ...tasks.map(task => task.assigned_to)],
  });
  await runTenantTransaction(database, scope, [
    database.prepare(`UPDATE qualification_review_cases SET status='ready_for_synthesis',recommendation='pending',
      synthesis_note='',feedback_note='',recommended_at='',version=version+1,updated_at=?
      WHERE account_group_id=? AND id=? AND status='recommended' AND version=?`).bind(now, scope.accountGroupId, caseId, version),
    database.prepare(`UPDATE forge_action_items SET status='rejected',updated_at=?,version=version+1
      WHERE account_group_id=? AND source_id=? AND source_type='qualification_review_decision' AND deleted_at='' AND status IN ('pending','snoozed')`)
      .bind(now, scope.accountGroupId, caseId),
    database.prepare(`UPDATE forge_action_items SET status='pending',updated_at=?,version=version+1
      WHERE account_group_id=? AND source_id=? AND source_type='qualification_review_synthesis' AND deleted_at='' AND status='completed'`)
      .bind(now, scope.accountGroupId, caseId),
    database.prepare(`INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES(?,?,?,?,?,'return_from_recommended',?,?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), caseId, scope.actorUserId, scope.actorUsername,
        JSON.stringify({ decisionAuthority: row.decision_authority, recommendation: row.recommendation,
          synthesisNote: row.synthesis_note, feedbackNote: row.feedback_note }), now),
    invalidation,
  ], { requiredChanges: [0, 3], checks: [caseWriteCheck(database, scope, row)] });
  return listQualificationReviewWorkflow(session);
}
