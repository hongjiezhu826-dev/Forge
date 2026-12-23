import { MODULE_AVAILABILITY } from "../../app/auth/moduleAvailability";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import { scoreQualificationReview } from "../../app/qualification/reviewScoring";
import type {
  QualificationWorkflowPersonOption,
  QualificationReviewAssignment,
  QualificationReviewItemInput,
  QualificationReviewCase,
  QualificationReviewCenter,
  QualificationReviewWorkflowData,
} from "../../app/qualification/reviewWorkflowTypes";
import type { QualificationStandard, QualificationEmployee } from "../../app/qualification/types";
import { evidenceReference, evidenceKey } from "../../lib/probation/evidenceReference";
import type { TenantScope } from "../accountGroupTypes";
import { getEmployeeHrbpResponsibilityScopes } from "../employeeGovernance";
import { acceptedProbationEvidence } from "../probation/evidenceReferences";
import { exactDepartmentScope, safeCsvCell } from "../qualificationReviewPolicy.mjs";

import { audit } from "./audit";
import { scopedDecisionAccess } from "./decisionAccess";
import { isQualificationReviewError, qualificationReviewError } from "./errors";
import { storedPreReviewSnapshot } from "./preReviewSnapshots";
import { listQualificationReviewers } from "./reviewers";
import {
  workflowContext,
  asSession,
  parseJson,
  registeredFormalReview,
  ready,
  clip,
  loadCase,
  assertCaseGovernance,
} from "./shared";
import type { AccountRow, AssignmentRow, CaseRow } from "./types";

export async function getQualificationWorkflowRole(session: AuthenticatedUser) {
  try {
    return (await workflowContext(session)).role;
  } catch (error) {
    if (isQualificationReviewError(error) && error.status === 403) return null;
    throw error;
  }
}

async function personOption(session: AuthenticatedUser, row: AccountRow): Promise<QualificationWorkflowPersonOption> {
  const scopes = row.role === "hr_specialist" ? [] : await getEmployeeHrbpResponsibilityScopes(session, asSession(row));
  return {
    userId: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role,
    scopes,
  };
}

export function assignmentFromRow(row: AssignmentRow): QualificationReviewAssignment {
  const reviewItems = parseJson<QualificationReviewItemInput[]>(row.review_payload, []);
  return {
    id: String(row.id),
    caseId: String(row.case_id),
    reviewerUserId: String(row.reviewer_user_id),
    reviewerUsername: String(row.reviewer_username),
    reviewerDisplayName: String(row.reviewer_display_name || row.reviewer_username),
    status: String(row.status) as QualificationReviewAssignment["status"],
    dueAt: String(row.due_at || ""),
    reviewItems,
    scoreSummary: scoreQualificationReview(reviewItems, []),
    recommendation: String(row.recommendation || "pending") as QualificationReviewAssignment["recommendation"],
    overallComment: String(row.overall_comment || ""),
    version: Number(row.version) || 1,
    submittedAt: String(row.submitted_at || ""),
    assignedBy: String(row.assigned_by || ""),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
  };
}

function scrubDraftAssignment(assignment: QualificationReviewAssignment) {
  if (assignment.status === "submitted") return assignment;
  return { ...assignment, reviewItems: [], recommendation: "pending" as const, overallComment: "" };
}

function caseFromRow(
  row: CaseRow,
  assignments: QualificationReviewAssignment[],
  viewerMode: QualificationReviewCase["viewerMode"],
  reviewerUserId?: string,
): QualificationReviewCase & { decisionAuthority: string; decisionFallbackReason: string } {
  const standardSnapshot = parseJson<QualificationStandard>(row.standard_snapshot, {} as QualificationStandard);
  const targetLevel = String(row.target_level);
  const editableAssignment = row.status === "in_review"
    ? assignments.find((assignment) => assignment.reviewerUserId === reviewerUserId
        && (assignment.status === "assigned" || assignment.status === "draft"))
    : undefined;
  const requirements = standardSnapshot.levels?.find((level) => level.level === targetLevel)?.requirements ?? [];
  const scoredAssignments = assignments.map((assignment) => ({
    ...assignment,
    scoreSummary: scoreQualificationReview(assignment.reviewItems, requirements),
  }));
  return {
    id: String(row.id),
    qualificationEmployeeId: String(row.qualification_employee_id),
    employeeRecordId: String(row.employee_record_id),
    employeeName: String(row.employee_name),
    centerId: String(row.center_id),
    centerName: String(row.center_name),
    departmentId: String(row.department_id),
    departmentName: String(row.department_name),
    position: String(row.position || ""),
    standardId: String(row.standard_id),
    standardVersion: String(row.standard_version),
    targetLevel,
    employeeSnapshot: parseJson<QualificationEmployee>(row.employee_snapshot, {} as QualificationEmployee),
    standardSnapshot,
    status: String(row.status) as QualificationReviewCase["status"],
    aiRunKey: String(row.ai_run_key || ""),
    ...(Number(row.pre_review_started) ? {aiPreReviewStarted:true} : {}),
    aiPreReviewSnapshot: storedPreReviewSnapshot(row),
    aiCompletedAt: String(row.ai_completed_at || ""),
    aiOverrideReason: String(row.ai_override_reason || ""),
    hrbpUserId: String(row.hrbp_user_id),
    hrbpUsername: String(row.hrbp_username),
    hrbpDisplayName: String(row.hrbp_display_name || row.hrbp_username),
    recommendation: String(row.recommendation || "pending") as QualificationReviewCase["recommendation"],
    synthesisNote: String(row.synthesis_note || ""),
    feedbackNote: String(row.feedback_note || ""),
    recommendedAt: String(row.recommended_at || ""),
    finalDecision: String(row.final_decision || "pending") as QualificationReviewCase["finalDecision"],
    decisionNote: String(row.decision_note || ""),
    decisionAuthority: String(row.decision_authority),
    decisionFallbackReason: String(row.decision_fallback_reason),
    decidedBy: String(row.decided_by || ""),
    decidedAt: String(row.decided_at || ""),
    archivedAt: String(row.archived_at || ""),
    archivedBy: String(row.archived_by || ""),
    version: Number(row.version) || 1,
    createdBy: String(row.created_by || ""),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
    viewerMode,
    ...(editableAssignment && { editableAssignmentId: editableAssignment.id }),
    assignments: scoredAssignments,
  };
}

async function allCaseRows(database: D1Database, scope: TenantScope) {
  const [cases, assignments] = await Promise.all([
    database.prepare(`SELECT c.*,u.display_name AS hrbp_display_name,CASE WHEN ? IN ('department_manager','owner') AND ${scopedDecisionAccess} THEN 1 ELSE 0 END AS scoped_decision_access,
      CASE WHEN c.status='awaiting_ai_pre_review' AND c.ai_run_key='' THEN ${registeredFormalReview} ELSE 0 END AS pre_review_started FROM qualification_review_cases c
      LEFT JOIN account_group_memberships m ON m.account_group_id=c.account_group_id AND m.user_id=c.hrbp_user_id
      LEFT JOIN forge_users u ON u.id=m.user_id
      WHERE c.account_group_id=? AND c.status<>'cancelled' AND COALESCE(c.archived_at,'')='' ORDER BY c.updated_at DESC`)
      .bind(scope.effectiveRole, scope.actorUserId, scope.accountGroupId).all<CaseRow>(),
    database.prepare(`SELECT a.*,u.display_name AS reviewer_display_name FROM qualification_review_assignments a
      JOIN qualification_review_cases c ON c.account_group_id=a.account_group_id AND c.id=a.case_id AND c.status<>'cancelled' AND COALESCE(c.archived_at,'')=''
      LEFT JOIN account_group_memberships m ON m.account_group_id=a.account_group_id AND m.user_id=a.reviewer_user_id
      LEFT JOIN forge_users u ON u.id=a.reviewer_user_id AND (m.user_id IS NOT NULL OR u.platform_role='platform_owner')
      WHERE a.account_group_id=? ORDER BY a.created_at,a.reviewer_username`)
      .bind(scope.accountGroupId).all<AssignmentRow>(),
  ]);
  const byCase = new Map<string, QualificationReviewAssignment[]>();
  for (const row of assignments.results ?? []) {
    const assignment = assignmentFromRow(row);
    byCase.set(assignment.caseId, [...(byCase.get(assignment.caseId) ?? []), assignment]);
  }
  return { cases: cases.results ?? [], byCase };
}

export async function listQualificationReviewWorkflow(session: AuthenticatedUser): Promise<QualificationReviewWorkflowData> {
  const { role, access } = await workflowContext(session);
  const { database, scope } = await ready(session);
  const [pool, caseRows, reviewCenters] = await Promise.all([
    role === "department_manager" ? [] : listQualificationReviewers(database, scope),
    allCaseRows(database, scope),
    role === "department_manager" ? [] : database.prepare(`SELECT id AS centerId,label AS centerName FROM forge_organization_options
      WHERE account_group_id=? AND kind='center' AND status='active'`)
      .bind(scope.accountGroupId).all<QualificationReviewCenter>().then(result => result.results),
  ]);
  const hrbpRows = role === "owner"
    ? await database.prepare(`SELECT u.id,u.username,m.role,u.display_name,u.status FROM forge_users u
        JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active'
        WHERE u.status='active' AND m.role IN ('owner','hrbp','hr_specialist')
          AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
        ORDER BY lower(u.display_name),lower(u.username)`).bind(scope.accountGroupId).all<AccountRow>()
    : { results: [] as AccountRow[] };
  const cases: QualificationReviewCase[] = [];
  const ownerReviewerId = role === "owner" && pool.some((reviewer) => reviewer.reviewerUserId === session.userId)
    ? session.userId
    : undefined;

  for (const row of caseRows.cases) {
    const allAssignments = caseRows.byCase.get(String(row.id)) ?? [];
    if (role === "owner") {
      const assignments = allAssignments.map((assignment) => assignment.reviewerUserId === ownerReviewerId
        ? assignment
        : scrubDraftAssignment(assignment));
      cases.push(caseFromRow(row, assignments, row.scoped_decision_access === 1 ? "department_feedback" : "governance", ownerReviewerId));
      continue;
    }
    if (role === "hrbp") {
      const authorized = String(row.hrbp_user_id) === session.userId
        && exactDepartmentScope(access?.scopes ?? [], { centerId: String(row.center_id), departmentId: String(row.department_id) });
      if (authorized) cases.push(caseFromRow(row, allAssignments.map(scrubDraftAssignment), "hrbp"));
      continue;
    }
    const ownAssignments = allAssignments.filter((assignment) => assignment.reviewerUserId === session.userId);
    const ownDepartmentFeedback = ["recommended", "completed", "rejected"].includes(String(row.status))
      && exactDepartmentScope(access?.scopes ?? [], { centerId: String(row.center_id), departmentId: String(row.department_id) });
    if (ownDepartmentFeedback || row.scoped_decision_access === 1) {
      cases.push(caseFromRow(row, ownAssignments, "department_feedback"));
      continue;
    }
    if (ownAssignments.length) cases.push(caseFromRow(row, ownAssignments, "assignment", session.userId));
    else if (exactDepartmentScope(access.scopes,{centerId:String(row.center_id),departmentId:String(row.department_id)}))
      cases.push(caseFromRow(row, [], "department_observer"));
  }

  const managerOptions = role === "owner"
    ? pool.map((item) => ({
      userId: item.reviewerUserId,
      username: item.reviewerUsername,
      displayName: item.displayName,
      role: item.accountRole,
      scopes: item.scopes,
    }))
    : [];

  const hrbpOptions = role === "owner"
    ? (await Promise.all((hrbpRows.results ?? []).map((row) => personOption(session, row)))).filter((item) => item.role === "hr_specialist" || item.scopes.length > 0)
    : [];
  if(MODULE_AVAILABILITY.qualification==='available' && cases.length){
    const bound=cases.filter(item=>item.employeeSnapshot.id===item.qualificationEmployeeId && item.employeeSnapshot.employeeRecordId===item.employeeRecordId);
    const evidence=await acceptedProbationEvidence(database,scope,[...new Set(bound.map(item=>item.employeeRecordId))]);
    const rows=new Map(caseRows.cases.map(row=>[String(row.id),row]));
    for(const item of bound){
      const options=evidence.filter(source=>source.employeeId===item.employeeRecordId);
      if(!options.length) continue;
      if((item.viewerMode==='governance' || item.viewerMode==='hrbp') && item.status==='awaiting_ai_pre_review' && !item.aiRunKey && !item.aiPreReviewStarted) item.availableProbationEvidence=options;
      const ref=evidenceReference(parseJson(rows.get(item.id)?.probation_evidence,null));
      if(ref) item.probationEvidence=options.find(source=>evidenceKey(source)===evidenceKey(ref));
    }
  }
  return {
    role,
    reviewCenters,
    pool,
    managerOptions,
    hrbpOptions,
    cases,
  };
}

export async function exportQualificationReviewCsv(session: AuthenticatedUser, caseIdInput: unknown) {
  const { role } = await workflowContext(session);
  if (role !== "owner" && role !== "hrbp") throw qualificationReviewError("当前账号无权导出具体评审结果。", 403);
  const { database, scope } = await ready(session);
  const caseId = clip(caseIdInput, 100);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  const assignmentRows = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT a.*,u.display_name AS reviewer_display_name
    FROM qualification_review_assignments a LEFT JOIN account_group_memberships m ON m.account_group_id=a.account_group_id AND m.user_id=a.reviewer_user_id
      LEFT JOIN forge_users u ON u.id=a.reviewer_user_id AND (m.user_id IS NOT NULL OR u.platform_role='platform_owner')
    WHERE a.account_group_id=(SELECT id FROM review_tenant) AND a.case_id=? ORDER BY a.submitted_at,a.created_at`)
      .bind(scope.accountGroupId, caseId).all<AssignmentRow>();
  const standard = parseJson<QualificationStandard>(row.standard_snapshot, {} as QualificationStandard);
  const lockedRequirements = standard.levels?.find((level) => level.level === String(row.target_level))?.requirements ?? [];
  const standardLabel = [standard.jobFamily, standard.position].filter(Boolean).join(" / ") || String(row.standard_id);
  const caseStatusLabels: Record<string, string> = {
    awaiting_ai_pre_review: "待 AI 预评", awaiting_distribution: "待分发", in_review: "评审中", ready_for_synthesis: "待综合", recommended: "待用人部门确认",
    completed: "已确认通过", rejected: "已确认不通过", cancelled: "已取消",
  };
  const assignmentStatusLabels: Record<string, string> = {
    assigned: "待评审", draft: "草稿", submitted: "已提交", cancelled: "已取消",
  };
  const ratingLabels: Record<string, string> = {
    met: "满足", partial: "部分满足", gap: "未满足", insufficient: "材料不足",
  };
  const recommendationLabels: Record<string, string> = {
    pending: "待形成建议", pass: "建议通过", conditional: "建议有条件通过", not_pass: "建议暂不通过",
  };
  const headers = ["案例ID", "员工", "中心", "部门", "岗位", "标准", "标准版本", "申报任职资格", "案例状态", "评委", "评委账号", "任务状态", "截止日", "提交时间", "维度", "二级能力名称", "标准要求", "逐项判断", "逐项分数", "逐项备注", "评委总分", "评委建议", "评委总体意见", "HRBP建议", "HRBP综合意见", "用人部门反馈", "建议时间", "用人部门决定", "决定说明", "决定人", "决定时间"];
  const lines = [headers.map(safeCsvCell).join(",")];
  for (const assignmentRow of assignmentRows.results ?? []) {
    const rawAssignment = assignmentFromRow(assignmentRow);
    const assignment = scrubDraftAssignment({
      ...rawAssignment,
      scoreSummary: scoreQualificationReview(rawAssignment.reviewItems, lockedRequirements),
    });
    const emptyItem: QualificationReviewItemInput = { requirementId: "", dimension: "", requirement: "", score: null, rating: "unrated", comment: "" };
    const items = assignment.reviewItems.length ? assignment.reviewItems : [emptyItem];
    for (const item of items) {
      lines.push([
        row.id, row.employee_name, row.center_name, row.department_name, row.position, standardLabel, row.standard_version,
        row.target_level, caseStatusLabels[String(row.status)] || row.status, assignment.reviewerDisplayName, assignment.reviewerUsername,
        assignmentStatusLabels[assignment.status] || assignment.status, assignment.dueAt, assignment.submittedAt, item.dimension,
        item.name || "", item.requirement, ratingLabels[item.rating] || item.rating,
        item.category === "key-difference" || item.groupCode === "KD" ? "不计分" : item.score ?? "",
        item.comment, assignment.scoreSummary.totalScore ?? "",
        recommendationLabels[assignment.recommendation] || assignment.recommendation, assignment.overallComment,
        recommendationLabels[String(row.recommendation)] || row.recommendation, row.synthesis_note, row.feedback_note, row.recommended_at,
        String(row.final_decision) === "pass" ? "通过" : String(row.final_decision) === "not_pass" ? "不通过" : "待确认",
        row.decision_note, row.decided_by, row.decided_at,
      ].map(safeCsvCell).join(","));
    }
  }
  await audit(database, session, caseId, "case_exported", { format: "csv", rows: lines.length - 1 });
  const safeName = String(row.employee_name).replace(/[\\/:*?"<>|]/g, "_").slice(0, 40) || "qualification-review";
  return { csv: `\uFEFF${lines.join("\r\n")}`, filename: `${safeName}-任职资格评审明细.csv` };
}
