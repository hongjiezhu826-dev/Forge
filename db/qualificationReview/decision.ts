import { hasCapability } from "../../app/auth/capabilities";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import {
  qualificationCriterionKind,
  qualificationRatingFromScore,
  scoreQualificationReview,
} from "../../app/qualification/reviewScoring";
import type {
  QualificationReviewDecision,
  QualificationReviewAssignment,
} from "../../app/qualification/reviewWorkflowTypes";
import type {
  QualificationWorkspaceData,
  QualificationEmployee,
  QualificationStandard,
  QualificationReview,
} from "../../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import { runTenantTransaction } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";

import { decisionRecipients } from "./decisionAccess";
import { qualificationReviewError } from "./errors";
import { assignmentFromRow, listQualificationReviewWorkflow } from "./queries";
import { parseJson, ready, clip, loadCase } from "./shared";
import type { CaseRow, AssignmentRow } from "./types";

type QualificationWorkspaceRow = {
  username: string;
  payload: string;
  version: number;
};

function qualificationConclusion(decision: QualificationReviewDecision) {
  return decision === "pass" ? "pass" as const : "not-pass" as const;
}

function completedWorkspace(
  workspaceRow: QualificationWorkspaceRow,
  caseRow: CaseRow,
  assignments: QualificationReviewAssignment[],
  decision: QualificationReviewDecision,
  decisionNote: string,
  session: AuthenticatedUser,
  decidedAt: string,
) {
  const workspace = parseJson<QualificationWorkspaceData | null>(workspaceRow.payload, null);
  if (!workspace || !Array.isArray(workspace.employees) || !Array.isArray(workspace.reviews)) return null;
  const identities = workspace.employees.filter(employee =>
    employee.id === caseRow.qualification_employee_id || employee.employeeRecordId === caseRow.employee_record_id);
  if (!identities.length && workspaceRow.username !== QUALIFICATION_SHARED_WORKSPACE_KEY) return null;
  // 已绑定员工主档的员工可在共享档案保存前发起评审。
  const sourceEmployee = identities[0] ?? parseJson<QualificationEmployee | null>(caseRow.employee_snapshot,null);
  if (!sourceEmployee || identities.length > 1 || sourceEmployee.id !== caseRow.qualification_employee_id || sourceEmployee.employeeRecordId !== caseRow.employee_record_id) {
    if (workspaceRow.username !== QUALIFICATION_SHARED_WORKSPACE_KEY) return null;
    throw qualificationReviewError("资格员工与员工主档的绑定已变化，请核对后再确认。", 409);
  }

  const conclusion = qualificationConclusion(decision);
  const record = {
    id: `QREC-${String(caseRow.id)}`,
    reviewId: String(caseRow.id),
    standardId: String(caseRow.standard_id),
    standardVersion: String(caseRow.standard_version),
    position: String(caseRow.position),
    level: String(caseRow.target_level),
    conclusion,
    reviewer: session.displayName || session.username,
    note: decisionNote,
    decidedAt,
  };
  const qualificationHistory = [
    record,
    ...(sourceEmployee.qualificationHistory ?? []).filter((item) => item.reviewId !== String(caseRow.id)),
  ];
  const employee: QualificationEmployee = {
    ...sourceEmployee,
    currentLevel: decision === "pass" ? String(caseRow.target_level) : sourceEmployee.currentLevel,
    targetLevel: "",
    qualificationProfileStatus: decision === "pass" || Boolean(sourceEmployee.currentLevel) ? "verified" : "pending",
    qualificationHistory,
    updatedAt: decidedAt,
  };
  const standardSnapshot = parseJson<QualificationStandard>(caseRow.standard_snapshot, {} as QualificationStandard);
  const lockedRequirements = standardSnapshot.levels?.find((level) => level.level === String(caseRow.target_level))?.requirements ?? [];
  const requirementById = new Map(lockedRequirements.map((item) => [item.id, item]));
  const reviewItems = assignments.flatMap((assignment) => assignment.reviewItems.map((item) => {
    const locked = requirementById.get(item.requirementId) ?? {
      id: item.requirementId,
      category: item.category,
      groupCode: item.groupCode,
      dimension: item.dimension,
      description: item.requirement,
    };
    const category = qualificationCriterionKind(locked);
    const rating = item.rating === "unrated"
      ? qualificationRatingFromScore(category, item.score)
      : item.rating;
    const maxScore = category === "key-capability" ? 3 : category === "case-contribution" ? 2 : category === "organization-feedback" ? 0.5 : 0;
    return {
      id: `${assignment.id}:${item.requirementId}`,
      requirementId: item.requirementId,
      category,
      dimension: item.dimension,
      requirement: item.requirement,
      systemStatus: rating,
      finalStatus: rating,
      score: item.score,
      maxScore,
      evidence: "",
      note: `${assignment.reviewerDisplayName}：${item.comment}`,
    };
  }));
  const strengths = [...new Set(reviewItems.filter((item) => item.finalStatus === "met").map((item) => item.dimension))];
  const gaps = [...new Set(reviewItems.filter((item) => item.finalStatus !== "met").map((item) => item.dimension))];
  const scoreSummary = scoreQualificationReview(reviewItems.map((item) => ({
    requirementId: item.requirementId ?? item.id,
    score: item.score,
    rating: item.finalStatus,
  })), lockedRequirements);
  const review: QualificationReview = {
    id: String(caseRow.id),
    employeeId: employee.id,
    standardId: String(caseRow.standard_id),
    targetLevel: String(caseRow.target_level),
    status: "completed",
    items: reviewItems,
    strengths,
    gaps,
    conclusion,
    reviewer: session.displayName || session.username,
    calibrationNote: `${String(caseRow.synthesis_note || "")}\n用人部门决定：${decisionNote}`.trim(),
    standardSnapshot,
    employeeSnapshot: employee,
    scoreSummary,
    capturedAt: String(caseRow.created_at || ""),
    updatedAt: decidedAt,
  };
  const auditEntry = {
    id: `AUD-${crypto.randomUUID()}`,
    actor: session.username,
    action: "qualification_review_department_decision",
    entityType: "review" as const,
    entityId: review.id,
    detail: `用人部门${decision === "pass" ? "确认通过" : "确认不通过"}：${employee.name} ${String(caseRow.target_level)}`,
    createdAt: decidedAt,
  };
  const next: QualificationWorkspaceData = {
    ...workspace,
    version: Number(workspaceRow.version) + 1,
    employees: identities.length ? workspace.employees.map(item => item === sourceEmployee ? employee : item) : [employee,...workspace.employees],
    reviews: [review, ...workspace.reviews.filter((item) => item.id !== review.id)],
    audit: [auditEntry, ...(workspace.audit ?? []).filter((item) => item.id !== auditEntry.id)].slice(0, 1_200),
  };
  return { row: workspaceRow, next, record };
}

export async function decideQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  if (session.role !== "department_manager" && !hasCapability(session.role, "qualification.review.fallbackDecide")) {
    throw qualificationReviewError("当前账号没有任职资格终审权限。", 403);
  }
  const { database, scope } = await ready(session);
  const caseId = clip(input.caseId, 100);
  const row = await loadCase(database, scope, caseId);
  if (String(row.status) !== "recommended" || row.archived_at) {
    throw qualificationReviewError("该评审不在待确认阶段。", 409);
  }
  const { recipients, authority, check } = await decisionRecipients(database, scope, row);
  if (!recipients.some(person => person.id === scope.actorUserId)) {
    throw qualificationReviewError("当前账号不在本次评审的终审范围内。", 403);
  }
  const fallbackReason = authority === "department_manager" ? "" : clip(input.fallbackReason);
  if (authority !== "department_manager" && !fallbackReason) throw qualificationReviewError("请填写代理终审原因。", 400);
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion !== Number(row.version)) {
    throw qualificationReviewError("评审案例已被更新，请刷新后重试。", 409);
  }
  const decision = clip(input.decision, 20) as QualificationReviewDecision;
  if (decision !== "pass" && decision !== "not_pass") {
    throw qualificationReviewError("请选择通过或不通过。", 400);
  }
  const decisionNote = clip(input.decisionNote, 4_000);
  if (!decisionNote) throw qualificationReviewError("请填写用人部门决定说明。", 400);

  const [employeeRecord, assignmentRows, workspaceRows, priorTasks] = await Promise.all([
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT id,center_id,department_id,qualification_employee_id,qualification_level,qualification_history_payload,
        qualification_result,version,status
      FROM employee_records WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? LIMIT 1`)
      .bind(scope.accountGroupId, String(row.employee_record_id)).first<Record<string, unknown>>(),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT a.*,u.display_name AS reviewer_display_name
      FROM qualification_review_assignments a LEFT JOIN account_group_memberships m ON m.account_group_id=a.account_group_id AND m.user_id=a.reviewer_user_id
      LEFT JOIN forge_users u ON u.id=a.reviewer_user_id AND (m.user_id IS NOT NULL OR u.platform_role='platform_owner')
      WHERE a.account_group_id=(SELECT id FROM review_tenant) AND a.case_id=? AND a.status='submitted' ORDER BY a.submitted_at,a.created_at`)
      .bind(scope.accountGroupId, caseId).all<AssignmentRow>(),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT username,payload,version FROM qualification_workspaces WHERE account_group_id=(SELECT id FROM review_tenant) ORDER BY updated_at DESC`).bind(scope.accountGroupId)
      .all<QualificationWorkspaceRow>(),
    database.prepare(`SELECT DISTINCT assigned_to FROM forge_action_items WHERE account_group_id=? AND source_type='qualification_review_decision'
      AND source_id=? AND deleted_at='' AND status IN ('pending','snoozed')`).bind(scope.accountGroupId, caseId).all<{ assigned_to: string }>(),
  ]);
  const identity = parseJson<Partial<QualificationEmployee> | null>(row.employee_snapshot, null);
  const standard = parseJson<Partial<QualificationStandard> | null>(row.standard_snapshot, null);
  if (!identity || identity.id !== row.qualification_employee_id || identity.employeeRecordId !== row.employee_record_id ||
    !standard || standard.status !== "published" || standard.id !== row.standard_id || !standard.version || standard.version !== row.standard_version ||
    !Array.isArray(standard.levels) || standard.levels.filter(level => level?.level === row.target_level).length !== 1) {
    throw qualificationReviewError("评审锁定的员工或已发布标准版本不一致，无法确认。", 409);
  }
  if (!employeeRecord || String(employeeRecord.status) !== "active"
    || (employeeRecord.qualification_employee_id && employeeRecord.qualification_employee_id !== row.qualification_employee_id)
    || String(employeeRecord.center_id) !== String(row.center_id)
    || String(employeeRecord.department_id) !== String(row.department_id)) {
    throw qualificationReviewError("员工主档已变化，无法完成资格回填。", 409);
  }
  const decidedAt = new Date().toISOString();
  const assignments = (assignmentRows.results ?? []).map(assignmentFromRow);
  const workspaceUpdates = (workspaceRows.results ?? []).flatMap((workspaceRow) => {
    const update = completedWorkspace(workspaceRow, row, assignments, decision, decisionNote, session, decidedAt);
    return update ? [update] : [];
  });
  if (!workspaceUpdates.length) {
    throw qualificationReviewError("没有找到与员工主档绑定的任职资格档案，无法完成回填。", 409);
  }
  const oldHistory = parseJson<unknown>(employeeRecord.qualification_history_payload, null);
  if (!Array.isArray(oldHistory)) throw qualificationReviewError("员工档案的资格历史格式异常，请核对后再确认。", 409);
  const masterHistory = [workspaceUpdates[0].record, ...oldHistory.filter(entry => entry?.reviewId !== caseId)];

  const finalStatus = decision === "pass" ? "completed" : "rejected";
  const conclusion = qualificationConclusion(decision);
  const nextQualificationLevel = decision === "pass"
    ? String(row.target_level)
    : String(employeeRecord.qualification_level || "");
  const auditId = crypto.randomUUID();
  const masterVersion = Number(employeeRecord.version) || 1;
  const summaryInvalidation = await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [...recipients.map(person => person.username), ...priorTasks.results.map(task => task.assigned_to)],
  });
  await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases SET status=?,final_decision=?,decision_note=?,decision_authority=?,decision_fallback_reason=?,decided_by=?,decided_at=?,
      version=version+1,updated_at=? WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='recommended' AND version=?`)
      .bind(scope.accountGroupId, finalStatus, decision, decisionNote, authority, fallbackReason, session.username, decidedAt, decidedAt, caseId, expectedVersion),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, caseId, session.userId, session.username, "department_decided", JSON.stringify({ decision, decisionNote, decisionAuthority: authority, fallbackReason }), decidedAt),
    ...workspaceUpdates.map(({ row: workspaceRow, next }) => database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_workspaces
      SET payload=?,version=?,updated_at=? WHERE account_group_id=(SELECT id FROM review_tenant) AND username=? AND version=?
        AND EXISTS(SELECT 1 FROM qualification_review_audit_events WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND action='department_decided')`)
      .bind(scope.accountGroupId, JSON.stringify(next), next.version, decidedAt, workspaceRow.username, workspaceRow.version, auditId, caseId)),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE employee_records SET qualification_employee_id=?,qualification_level=?,qualification_result=?,qualification_history_payload=?,
      version=version+1,updated_by=?,updated_at=? WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND version=? AND status='active'
        AND EXISTS(SELECT 1 FROM qualification_review_audit_events WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND case_id=? AND action='department_decided')`)
      .bind(scope.accountGroupId, String(row.qualification_employee_id), nextQualificationLevel, conclusion, JSON.stringify(masterHistory), `qualification-review:${session.username}`,
        decidedAt, String(row.employee_record_id), masterVersion, auditId, caseId),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO employee_audit_events
      (account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,?,? WHERE EXISTS(
        SELECT 1 FROM employee_records WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND version=? AND updated_at=?
      )`)
      .bind(scope.accountGroupId,
      crypto.randomUUID(),
      String(row.employee_record_id),
      session.username,
      "qualification_review_decided",
      `用人部门确认任职资格${decision === "pass" ? "通过" : "不通过"}。`,
      JSON.stringify({
        qualificationEmployeeId: String(employeeRecord.qualification_employee_id || ""),
        qualificationLevel: String(employeeRecord.qualification_level || ""),
        qualificationResult: String(employeeRecord.qualification_result || ""),
      }),
      JSON.stringify({
        qualificationEmployeeId: String(row.qualification_employee_id),
        qualificationLevel: nextQualificationLevel,
        qualificationResult: conclusion,
      }),
      decidedAt,
      String(row.employee_record_id),
      masterVersion + 1,
      decidedAt,
    ),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE forge_action_items SET status=CASE WHEN assigned_to IN (SELECT value FROM json_each(?)) THEN 'completed' ELSE 'rejected' END,
      updated_at=?,version=version+1 WHERE account_group_id=(SELECT id FROM review_tenant) AND source_type='qualification_review_decision' AND source_id=? AND deleted_at='' AND status IN ('pending','snoozed')`)
      .bind(scope.accountGroupId, JSON.stringify(recipients.map(person => person.username)), decidedAt, caseId),
    summaryInvalidation,
  ], { requiredChanges: Array.from({ length: 4 + workspaceUpdates.length }, (_, index) => index), checks: [check] });
  return listQualificationReviewWorkflow(session);
}
