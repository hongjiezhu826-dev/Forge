import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import { scoreQualificationReview } from "../../app/qualification/reviewScoring";
import type { QualificationReviewItemInput } from "../../app/qualification/reviewWorkflowTypes";
import type { QualificationStandard } from "../../app/qualification/types";
import {
  normalizeReviewItems,
  reviewSubmissionComplete,
  QUALIFICATION_REVIEW_RECOMMENDATIONS,
} from "../qualificationReviewPolicy.mjs";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";

import { audit } from "./audit";
import { qualificationReviewError } from "./errors";
import { storedPreReviewSnapshot } from "./preReviewSnapshots";
import { listQualificationReviewWorkflow } from "./queries";
import { findQualificationReviewer, qualificationReviewerCheck } from "./reviewers";
import {
  clip,
  workflowContext,
  ready,
  activeAccount,
  activeMemberCheck,
  loadCase,
  assertCaseGovernance,
  assertExpectedCaseVersion,
  caseWriteCheck,
  parseJson,
} from "./shared";
import type { AccountRow, AssignmentRow } from "./types";

function parseStringArray(value: unknown) {
  return [...new Set((Array.isArray(value) ? value : []).map((item) => clip(item, 60)).filter(Boolean))].slice(0, 12);
}

export async function upsertQualificationReviewerPoolMember(
  session: AuthenticatedUser,
  input: Record<string, unknown>,
) {
  const { role } = await workflowContext(session);
  if (role !== "owner") throw qualificationReviewError("当前账号没有评委池维护权限。", 403);
  const { database, scope } = await ready(session);
  const reviewerUserId = clip(input.reviewerUserId, 100);
  const account = await activeAccount(database, scope, reviewerUserId, "department_manager");
  if (!account) throw qualificationReviewError("评委必须是已启用的部门经理账号。", 400);
  const expertiseTags = parseStringArray(input.expertiseTags);
  const capacity = Math.max(1, Math.min(20, Math.round(Number(input.capacity) || 3)));
  const notes = clip(input.notes, 1_000);
  const now = new Date().toISOString();
  await runTenantTransaction(database, scope, [database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_reviewer_pool
    (account_group_id,id,reviewer_user_id,reviewer_username,status,expertise_tags,capacity,notes,maintained_by,created_at,updated_at)
    VALUES((SELECT id FROM review_tenant),?,?,?,'active',?,?,?,?,?,?)
    ON CONFLICT(account_group_id,reviewer_user_id) DO UPDATE SET reviewer_username=excluded.reviewer_username,status='active',
      expertise_tags=excluded.expertise_tags,capacity=excluded.capacity,notes=excluded.notes,
      maintained_by=excluded.maintained_by,updated_at=excluded.updated_at
    WHERE qualification_reviewer_pool.account_group_id=excluded.account_group_id`)
      .bind(scope.accountGroupId, crypto.randomUUID(), account.id, account.username, JSON.stringify(expertiseTags), capacity, notes, session.username, now, now)], { requiredChanges: [0], checks: [activeMemberCheck(database, scope, account.id, 'department_manager')] });
  await audit(database, session, "", "reviewer_pool_upsert", { reviewerUserId: account.id, expertiseTags, capacity });
  return listQualificationReviewWorkflow(session);
}

function defaultDueDate() {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 5);
  return date.toISOString().slice(0, 10);
}

export async function dispatchQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const { role } = await workflowContext(session);
  if (role !== "owner" && role !== "hrbp") {
    throw qualificationReviewError("只有 Owner 或对应部门 HRBP 可以分发评审任务。", 403);
  }
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  if (String(row.status) !== "awaiting_distribution") throw qualificationReviewError("该评审已分发，不能重复分发。", 409);
  const expectedVersion = assertExpectedCaseVersion(row, input.expectedVersion);
  if (!storedPreReviewSnapshot(row)) {
    throw qualificationReviewError("必须先完成 AI 预评并锁定参考快照，才能分发评审任务。", 409);
  }
  const reviewerUserIds = [...new Set((Array.isArray(input.reviewerUserIds) ? input.reviewerUserIds : [])
    .map((item) => clip(item, 100)).filter(Boolean))];
  if (!reviewerUserIds.length || reviewerUserIds.length > 9) throw qualificationReviewError("请选择 1—9 位评委。", 400);
  const dueAtInput = clip(input.dueAt, 10);
  const parsedDueAt = dueAtInput ? Date.parse(`${dueAtInput}T00:00:00.000Z`) : Number.NaN;
  const validDueAt = !dueAtInput || (/^\d{4}-\d{2}-\d{2}$/.test(dueAtInput)
    && Number.isFinite(parsedDueAt)
    && new Date(parsedDueAt).toISOString().slice(0, 10) === dueAtInput
    && dueAtInput >= new Date().toISOString().slice(0, 10));
  if (!validDueAt) {
    throw qualificationReviewError("请填写有效且不早于今天的评审截止日。", 400);
  }
  const dueAt = dueAtInput || defaultDueDate();
  const reviewers: AccountRow[] = [];
  for (const reviewerUserId of reviewerUserIds) {
    const reviewer = await findQualificationReviewer(database, scope, reviewerUserId);
    if (!reviewer) throw qualificationReviewError("请选择当前具备评委资格的账号。", 400);
    const pool = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT capacity FROM qualification_reviewer_pool WHERE account_group_id=(SELECT id FROM review_tenant) AND reviewer_user_id=? LIMIT 1`)
      .bind(scope.accountGroupId, reviewerUserId).first<{ capacity: number }>();
    const load = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT COUNT(*) AS total FROM qualification_review_assignments a
      JOIN qualification_review_cases c ON c.account_group_id=a.account_group_id AND c.id=a.case_id
      WHERE a.account_group_id=(SELECT id FROM review_tenant) AND a.reviewer_user_id=? AND a.status<>'cancelled' AND c.status IN ('in_review','ready_for_synthesis')`)
      .bind(scope.accountGroupId, reviewerUserId).first<{ total: number }>();
    if (Number(load?.total || 0) >= Math.max(1, Number(pool?.capacity) || 3)) {
      throw qualificationReviewError(`${reviewer.display_name || reviewer.username} 已达到并行评审容量。`, 409);
    }
    reviewers.push(reviewer);
  }
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const assignments = reviewers.map((reviewer) => ({
    id: crypto.randomUUID(),
    reviewer,
    actionItemId: crypto.randomUUID(),
  }));
  const summaryInvalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: reviewers.map((reviewer) => reviewer.username),
  });
  const statements = [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases
      SET status='in_review',version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='awaiting_distribution' AND version=?
        AND ai_pre_review_snapshot<>'{}' AND ai_completed_at<>''
        AND ((ai_run_key<>'' AND ai_override_reason='') OR ai_override_reason<>'')`)
      .bind(scope.accountGroupId, now, caseId, expectedVersion),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, caseId, session.userId, session.username, "case_dispatched", JSON.stringify({ reviewerUserIds, dueAt }), now),
    ...assignments.map(({ id, reviewer }) => database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_assignments
      (account_group_id,id,case_id,reviewer_user_id,reviewer_username,status,due_at,review_payload,recommendation,overall_comment,version,submitted_at,assigned_by,created_at,updated_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,'assigned',?,'[]','pending','',1,'',?,?,?
      WHERE EXISTS(SELECT 1 FROM qualification_review_audit_events
        WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND action='case_dispatched')`)
      .bind(scope.accountGroupId, id, caseId, reviewer.id, reviewer.username, dueAt, session.username, now, now, auditId, caseId)),
    ...assignments.map(({ id, reviewer, actionItemId }) => database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO forge_action_items
      (account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,
       snoozed_until,deleted_at,metadata,created_at,updated_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,'qualification_review','','qualification_review_assignment',?,?,?,'high','pending',?,'','',?,?,?
      WHERE EXISTS(SELECT 1 FROM qualification_review_assignments WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND reviewer_user_id=?)`)
      .bind(scope.accountGroupId,
        actionItemId,
        session.username,
        reviewer.username,
        id,
        `任职资格评审：${String(row.employee_name)} · ${String(row.target_level)}`,
        `${String(row.center_name)} / ${String(row.department_name)} · ${String(row.position)}。请在截止日前完成独立评审。`,
        dueAt,
        JSON.stringify({
          caseId,
          assignmentId: id,
          employeeRecordId: String(row.employee_record_id),
          targetLevel: String(row.target_level),
          workflowStage: "review",
          originPath: "/qualification#formal-review",
        }),
        now,
        now,
        id,
        caseId,
        reviewer.id,
      )),
    summaryInvalidation,
  ];
  const results = await runTenantTransaction(database, scope, statements, { requiredChanges: [0, 1, ...assignments.map((_, index) => index + 2)],
    checks: [caseWriteCheck(database, scope, row), ...reviewers.map((reviewer) => qualificationReviewerCheck(database, scope, reviewer.id))] });
  if (!results[0].meta.changes) throw qualificationReviewError("评审任务已被其他人分发，请刷新后重试。", 409);
  return listQualificationReviewWorkflow(session);
}

async function saveAssignment(session: AuthenticatedUser, input: Record<string, unknown>, submit: boolean) {
  const { database, scope } = await ready(session);
  if (!await findQualificationReviewer(database, scope, session.userId)) {
    throw qualificationReviewError("当前账号没有有效的评委资格。", 403);
  }
  const assignmentId = clip(input.assignmentId, 100);
  const row = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT a.*,c.standard_snapshot,c.target_level,c.status AS case_status,
      c.employee_name,c.position,c.hrbp_username,c.version AS case_version
    FROM qualification_review_assignments a JOIN qualification_review_cases c ON c.account_group_id=a.account_group_id AND c.id=a.case_id
    WHERE a.account_group_id=(SELECT id FROM review_tenant) AND a.id=? LIMIT 1`)
      .bind(scope.accountGroupId, assignmentId).first<AssignmentRow>();
  if (!row) throw qualificationReviewError("评审任务不存在。", 404);
  if (String(row.reviewer_user_id) !== session.userId) throw qualificationReviewError("只能填写分配给自己的评审任务。", 403);
  if (String(row.status) === "submitted") throw qualificationReviewError("评审意见已提交，不能再次修改。", 409);
  if (String(row.case_status) !== "in_review" || String(row.status) === "cancelled") {
    throw qualificationReviewError("当前案例不接受评委提交。", 409);
  }
  const expectedVersion = Number(input.expectedVersion);
  if (Number.isFinite(expectedVersion) && expectedVersion > 0 && Number(row.version) !== expectedVersion) {
    throw qualificationReviewError("评审意见已在其他页面更新，请刷新后重试。", 409);
  }
  const standard = parseJson<QualificationStandard>(row.standard_snapshot, {} as QualificationStandard);
  const requirements = standard.levels?.find((level) => level.level === String(row.target_level))?.requirements ?? [];
  if (!requirements.length) throw qualificationReviewError("评审标准快照缺少申报任职资格要求。", 409);
  const reviewItems = normalizeReviewItems(input.reviewItems, requirements) as QualificationReviewItemInput[];
  const scoreSummary = scoreQualificationReview(reviewItems, requirements);
  const recommendation = scoreSummary.recommendation;
  const overallComment = clip(input.overallComment, 4_000);
  if (submit && (!scoreSummary.complete || !reviewSubmissionComplete(reviewItems, recommendation))) {
    throw qualificationReviewError("提交前请完成全部计分项。", 400);
  }
  const now = new Date().toISOString();
  const nextStatus = submit ? "submitted" : "draft";
  const statements = [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_assignments SET status=?,review_payload=?,recommendation=?,overall_comment=?,
      version=version+1,submitted_at=?,updated_at=? WHERE account_group_id=(SELECT id FROM review_tenant)
        AND id=? AND reviewer_user_id=? AND version=? AND status IN ('assigned','draft')`)
      .bind(scope.accountGroupId, nextStatus, JSON.stringify(reviewItems), QUALIFICATION_REVIEW_RECOMMENDATIONS.has(recommendation) ? recommendation : "pending",
        overallComment, submit ? now : "", now, assignmentId, session.userId, Number(row.version)),
  ];
  if (submit) {
    statements.push(database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases SET status='ready_for_synthesis',version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='in_review' AND NOT EXISTS(
        SELECT 1 FROM qualification_review_assignments WHERE account_group_id=(SELECT id FROM review_tenant) AND case_id=? AND status NOT IN ('submitted','cancelled')
      )`)
      .bind(scope.accountGroupId, now, String(row.case_id), String(row.case_id)));
    statements.push(database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE forge_action_items SET status='completed',snoozed_until='',updated_at=?,version=version+1
      WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type='qualification_review_assignment' AND source_id=? AND deleted_at=''`)
      .bind(scope.accountGroupId, now, assignmentId));
    statements.push(database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO forge_action_items
      (account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,
       snoozed_until,deleted_at,metadata,created_at,updated_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,'qualification_review','','qualification_review_synthesis',?,?,?,'high','pending','','','',?,?,?
      WHERE EXISTS(SELECT 1 FROM qualification_review_cases WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='ready_for_synthesis' AND updated_at=?)
        AND NOT EXISTS(SELECT 1 FROM forge_action_items WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type='qualification_review_synthesis' AND source_id=? AND deleted_at='')`)
      .bind(scope.accountGroupId,
        crypto.randomUUID(),
        session.username,
        String(row.hrbp_username),
        String(row.case_id),
        `汇总任职资格评审：${String(row.employee_name)} · ${String(row.target_level)}`,
        `${String(row.position)}的全部评委意见已经提交，请形成 HRBP 综合建议。`,
        JSON.stringify({
          caseId: String(row.case_id),
          employeeName: String(row.employee_name),
          targetLevel: String(row.target_level),
          workflowStage: "synthesis",
          originPath: "/qualification#formal-review",
        }),
        now,
        now,
        String(row.case_id),
        now,
        String(row.case_id),
      ));
    statements.push(await prepareTenantUserSummaryInvalidation(database, scope, {
      directUsernames: [session.username, String(row.hrbp_username)],
    }));
  }
  statements.push(database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
    (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES((SELECT id FROM review_tenant),?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), String(row.case_id), session.userId, session.username, submit ? "assignment_submitted" : "assignment_saved",
      JSON.stringify({ assignmentId, recommendation: submit ? recommendation : "pending", scoreSummary }), now));
  const results = await runTenantTransaction(database, scope, statements, {
    requiredChanges: [0, statements.length - 1],
    checks: [
      qualificationReviewerCheck(database, scope, session.userId),
      tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM qualification_review_cases
        WHERE account_group_id=? AND id=? AND version=? AND status='in_review')`,
      scope.accountGroupId, String(row.case_id), Number(row.case_version)),
    ],
  });
  if (!results[0]?.meta.changes) throw qualificationReviewError("评审意见保存冲突，请刷新后重试。", 409);
  return listQualificationReviewWorkflow(session);
}

export function saveQualificationReviewAssignment(session: AuthenticatedUser, input: Record<string, unknown>) {
  return saveAssignment(session, input, false);
}

export function submitQualificationReviewAssignment(session: AuthenticatedUser, input: Record<string, unknown>) {
  return saveAssignment(session, input, true);
}
