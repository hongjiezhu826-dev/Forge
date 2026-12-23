import { MODULE_AVAILABILITY } from "../../app/auth/moduleAvailability";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import { resolveBoundQualificationEmployee } from "../../app/qualification/employeeRecordPicker.mjs";
import type { QualificationEmployee } from "../../app/qualification/types";
import { evidenceReference } from "../../lib/probation/evidenceReference";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import type { TenantScope } from "../accountGroupTypes";
import { getEmployeeById, getEmployeeHrbpResponsibilityScopes } from "../employeeGovernance";
import { employeeDirectoryRows } from "../employee/archiveRoster";
import { acceptedProbationEvidence, prepareProbationEvidence } from "../probation/evidenceReferences";
import { getOwnerQualificationWorkspace } from "../qualification";
import { listQualificationEmployeeDirectory } from "../qualificationDirectory";
import { exactDepartmentScope } from "../qualificationReviewPolicy.mjs";
import { getScopedQualificationWorkspace } from "../qualificationScopedAccess";
import { tenantTransactionCheck, runTenantTransaction } from "../tenantTransactions";

import { qualificationReviewError } from "./errors";
import { listQualificationReviewWorkflow } from "./queries";
import { workflowContext, ready, clip, record, parseJson, activeAccount, asSession } from "./shared";
import type { AccountRow } from "./types";

async function launchCoordinator(session: AuthenticatedUser) {
  const {role,access}=await workflowContext(session);
  if (role!=="owner" && role!=="hrbp") throw qualificationReviewError("当前账号没有发起正式任职资格评审的权限。",403);
  return {role,access,...await ready(session)};
}

async function reviewLaunchTarget(session: AuthenticatedUser, input: Record<string, unknown>, coordinator: Awaited<ReturnType<typeof launchCoordinator>>) {
  const { role, access, database, scope } = coordinator;
  const qualificationEmployeeId = clip(input.qualificationEmployeeId, 120);
  const standardId = clip(input.standardId, 120);
  const workspace = role === "hrbp"
    ? (await getScopedQualificationWorkspace(session)).workspace
    : await getOwnerQualificationWorkspace(session);
  const directory = role === "owner" ? await listQualificationEmployeeDirectory(session) : [];
  const employee = role === "hrbp"
    ? workspace.employees.find((item) => item.id === qualificationEmployeeId && item.employeeRecordId)
    : resolveBoundQualificationEmployee(
        workspace.employees,
        directory,
        qualificationEmployeeId,
      ) as QualificationEmployee | undefined;
  if (!employee?.employeeRecordId) throw qualificationReviewError("正式评审必须选择已绑定员工主档的任职资格档案。", 400);
  const published = workspace.standards.filter(item => item.id === standardId && item.status === "published");
  const standard = published[0];
  if (!standard) throw qualificationReviewError("请选择已发布的任职资格标准。", 400);
  const canonicalEmployee = role === "owner" ? directory.find(record=>record.id===employee.employeeRecordId)
    : await getEmployeeById(session, employee.employeeRecordId);
  if (!canonicalEmployee || canonicalEmployee.status !== "active") throw qualificationReviewError("无权访问该员工主档，或员工主档已停用。", 403);

  if (role === "hrbp" && !exactDepartmentScope(access.scopes, canonicalEmployee)) {
    throw qualificationReviewError("当前 HRBP 不负责该员工所在部门。", 403);
  }
  if (input.employeeRecordId !== undefined) {
    const inconsistentLink = canonicalEmployee.qualificationEmployeeId && canonicalEmployee.qualificationEmployeeId !== employee.id;
    const conflictingProfile = workspace.employees.some(profile =>
      (profile.id === employee.id && profile.employeeRecordId && profile.employeeRecordId !== canonicalEmployee.id)
      || (profile.employeeRecordId === canonicalEmployee.id && profile.id !== employee.id));
    if (input.employeeRecordId !== canonicalEmployee.id || inconsistentLink || conflictingProfile) {
      throw qualificationReviewError("员工主档绑定已变化，请重新核对。", 409);
    }
  }
  if (input.standardVersion !== undefined && (input.standardVersion !== standard.version || published.length !== 1)) {
    throw qualificationReviewError("已发布标准的版本已变化，请重新核对。", 409);
  }
  return { database, scope, role, workspace, employee, canonicalEmployee, standard };
}

export async function listQualificationLaunchEvidence(session: AuthenticatedUser, input: Record<string, unknown>) {
  if (MODULE_AVAILABILITY.qualification !== "available") throw qualificationReviewError("任职资格尚未开放成果引用。", 403);
  if (!input.employeeRecordId || !input.standardVersion) throw qualificationReviewError("缺少员工主档或标准版本。", 400);
  const { database, scope, canonicalEmployee } = await reviewLaunchTarget(session, input, await launchCoordinator(session));
  const options = await acceptedProbationEvidence(database, scope, [canonicalEmployee.id]);
  return options.map(({ caseId, goalVersion, goalId, checkinId, title, acceptedAt }) =>
    ({ caseId, goalVersion, goalId, checkinId, title, acceptedAt }));
}

function assignedHrbpCheck(database: D1Database, scope: TenantScope, account: AccountRow, employee: { id: string; version: number; centerId: string; departmentId: string }) {
  return tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM ${employeeDirectoryRows("archive")} e
    JOIN forge_organization_options c ON c.account_group_id=e.account_group_id AND c.id=e.center_id AND c.kind='center' AND c.status='active'
    JOIN forge_organization_options d ON d.account_group_id=e.account_group_id AND d.id=e.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'
    JOIN forge_users u ON lower(u.username)=lower(?) AND u.id=? AND u.status='active'
    JOIN account_group_memberships m ON m.account_group_id=e.account_group_id AND m.user_id=u.id
      AND m.status='active' AND (m.role='hr_specialist' OR (m.role IN ('owner','hrbp') AND EXISTS(
        SELECT 1 FROM employee_hrbp_scopes s WHERE s.account_group_id=e.account_group_id AND s.center_id=e.center_id
          AND (s.department_id='' OR s.department_id=e.department_id) AND lower(s.username)=lower(u.username) AND s.status='active')))
    WHERE e.account_group_id=? AND e.id=? AND e.version=? AND e.status='active' AND e.center_id=? AND e.department_id=?
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`,
  account.username, account.id, scope.accountGroupId, employee.id, employee.version, employee.centerId, employee.departmentId);
}

export async function createQualificationReviewCase(session: AuthenticatedUser, input: Record<string, unknown>) {
  const coordinator=await launchCoordinator(session);
  const {database,scope,role}=coordinator;
  const requestId = clip(input.launchRequestId, 128);
  if (input.launchRequestId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw qualificationReviewError("发起请求编号无效。", 400);
  }
  const reference = input.probationEvidence == null ? null : evidenceReference(input.probationEvidence);
  if (input.probationEvidence != null && !reference) throw qualificationReviewError("试用成果引用格式无效。",400);
  if (requestId && (!clip(input.employeeRecordId, 120) || !clip(input.standardVersion, 120) || !clip(input.targetLevel, 40))) {
    throw qualificationReviewError("请核对员工主档、标准版本及申报等级。",400);
  }
  const draft = [clip(input.qualificationEmployeeId,120),clip(input.employeeRecordId,120),clip(input.standardId,120),
    clip(input.standardVersion,120),clip(input.targetLevel,40),role==="hrbp" ? session.userId : clip(input.hrbpUserId,100),reference];
  const digest = requestId ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(draft))) : null;
  const fingerprint = digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") : "";

  async function replay() {
    if (!requestId) return null;
    const saved = await database.prepare(`SELECT case_id caseId, detail FROM qualification_review_audit_events
      WHERE account_group_id=? AND id=? AND actor_user_id=? AND action='case_created'`)
      .bind(scope.accountGroupId, requestId, session.userId).first<{ caseId: string; detail: string }>();
    if (!saved) return null;
    if (record(parseJson(saved.detail, {})).launchFingerprint !== fingerprint) throw qualificationReviewError("该请求已用于另一组评审材料。", 409);
    const workflow = await listQualificationReviewWorkflow(session);
    if (!workflow.cases.some(item => item.id === saved.caseId)) throw qualificationReviewError("原评审已关闭或不在当前权限范围。", 409);
    return { ...workflow, createdCaseId: saved.caseId };
  }
  const saved = await replay();
  if (saved) return saved;

  const { workspace, employee, canonicalEmployee, standard } = await reviewLaunchTarget(session, input, coordinator);
  const targetLevel = clip(input.targetLevel, 40) || employee.targetLevel;
  if (!standard.levels.some(item => item.level === targetLevel)) throw qualificationReviewError("所选标准不包含该申报任职资格。", 400);
  if (input.probationEvidence != null && (MODULE_AVAILABILITY.qualification !== "available" || !input.employeeRecordId || !input.standardVersion)) {
    throw qualificationReviewError("请核对已开放的试用成果、员工主档和标准版本。", 409);
  }
  const source = input.probationEvidence == null ? null : await prepareProbationEvidence(database, scope, canonicalEmployee.id, input.probationEvidence);
  let hrbp: AccountRow | null;
  if (role === "hrbp") {
    hrbp = await activeAccount(database, scope, session.userId);
    if (!hrbp) throw qualificationReviewError("当前 HRBP 账号状态已变化，请重新登录。", 403);
  } else {
    hrbp = await activeAccount(database, scope, clip(input.hrbpUserId, 100));
    if (!hrbp) throw qualificationReviewError("请选择该部门已启用的 HRBP。", 400);
  }
  if (hrbp.role !== "hr_specialist" && !exactDepartmentScope(await getEmployeeHrbpResponsibilityScopes(session, asSession(hrbp)), canonicalEmployee)) {
    throw qualificationReviewError("所选 HRBP 未被授权负责该员工所在部门。", 403);
  }

  const duplicate = await database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    SELECT id FROM qualification_review_cases
    WHERE account_group_id=(SELECT id FROM review_tenant) AND employee_record_id=? AND standard_id=? AND target_level=?
      AND status IN ('awaiting_ai_pre_review','awaiting_distribution','in_review','ready_for_synthesis','recommended')
      AND COALESCE(archived_at,'')='' LIMIT 1`)
      .bind(scope.accountGroupId, canonicalEmployee.id, standard.id, targetLevel).first<{ id: string }>();
  if (duplicate) {
    const committed = await replay();
    if (committed) return committed;
    throw qualificationReviewError("该员工在此标准与申报任职资格下已有进行中的正式评审。",409);
  }

  const now = new Date().toISOString();
  const caseId = crypto.randomUUID();
  try {
    await runTenantTransaction(database, scope, [
      database.prepare(`WITH review_tenant AS (SELECT ? AS id)
      INSERT INTO qualification_review_cases
        (account_group_id,id,qualification_employee_id,employee_record_id,employee_name,center_id,center_name,department_id,department_name,
         position,standard_id,standard_version,target_level,employee_snapshot,standard_snapshot,status,hrbp_user_id,hrbp_username,
         recommendation,synthesis_note,feedback_note,recommended_at,version,created_by,created_at,updated_at)
         VALUES((SELECT id FROM review_tenant),?,?,?,?,?,?,?,?,?,?,?,?,?,?,'awaiting_ai_pre_review',?,?,'pending','','','',1,?,?,?)`)
        .bind(scope.accountGroupId, caseId, employee.id, canonicalEmployee.id, canonicalEmployee.name, canonicalEmployee.centerId, canonicalEmployee.centerName,
          canonicalEmployee.departmentId, canonicalEmployee.departmentName, canonicalEmployee.position, standard.id, standard.version,
          targetLevel, JSON.stringify(employee), JSON.stringify(standard), hrbp.id, hrbp.username, session.username, now, now),
      ...(source ? [database.prepare("UPDATE qualification_review_cases SET probation_evidence=? WHERE account_group_id=? AND id=?")
        .bind(JSON.stringify(source.ref),scope.accountGroupId,caseId)] : []),
      database.prepare(`WITH review_tenant AS (SELECT ? AS id)
      INSERT INTO qualification_review_audit_events
        (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES((SELECT id FROM review_tenant),?,?,?,?,?,?,?)`)
        .bind(scope.accountGroupId, requestId || crypto.randomUUID(), caseId, session.userId, session.username, "case_created", JSON.stringify({ hrbpUserId: hrbp.id, targetLevel, ...(fingerprint && {launchFingerprint:fingerprint}), ...(source && {usedProbationEvidence:true}) }), now),
    ], { requiredChanges: source ? [0,1,2] : [0,1], checks: [
      ...(source ? [source.check] : []),
      ...(input.standardVersion !== undefined ? [tenantTransactionCheck(database,
        "EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=?)",
        scope.accountGroupId,QUALIFICATION_SHARED_WORKSPACE_KEY,workspace.version)] : []),
      assignedHrbpCheck(database, scope, hrbp, canonicalEmployee),
      tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM qualification_review_cases
        WHERE account_group_id=? AND employee_record_id=? AND standard_id=? AND target_level=?
          AND status IN ('awaiting_ai_pre_review','awaiting_distribution','in_review','ready_for_synthesis','recommended')
          AND COALESCE(archived_at,'')='')`, scope.accountGroupId, canonicalEmployee.id, standard.id, targetLevel),
    ] });
  } catch (error) {
    const committed = await replay();
    if (committed) return committed;
    throw error;
  }
  const workflow = await listQualificationReviewWorkflow(session);
  if (!workflow.cases.some(item=>item.id===caseId)) throw qualificationReviewError("原评审已关闭或不在当前权限范围。",409);
  return { ...workflow, createdCaseId: caseId };
}
