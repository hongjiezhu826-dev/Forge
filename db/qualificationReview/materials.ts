import { requireTenantScope } from "../../app/auth/accountGroupContext";
import { hasCapability } from "../../app/auth/capabilities";
import { MODULE_AVAILABILITY } from "../../app/auth/moduleAvailability";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import type { Material, QualificationEmployee, QualificationStandard } from "../../app/qualification/types";
import { getEmployeeGovernanceAccess } from "../employeeGovernance";
import { prepareProbationEvidence } from "../probation/evidenceReferences";
import { isQualificationObjectKeyInGroup, qualificationMaterialReferenceChecks } from "../qualificationFiles";
import { resolveWorkflowRole, exactDepartmentScope } from "../qualificationReviewPolicy.mjs";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";

import { scopedDecisionAccess } from "./decisionAccess";
import { qualificationReviewError } from "./errors";
import { listQualificationReviewWorkflow } from "./queries";
import {
  workflowContext,
  clip,
  ready,
  loadCase,
  assertCaseGovernance,
  record,
  parseJson,
  assertExpectedCaseVersion,
  caseWriteCheck,
  registeredFormalReview,
} from "./shared";
import type { CaseRow, WorkflowRole } from "./types";

async function manageableCaseForMaterial(session: AuthenticatedUser, caseIdInput: unknown) {
  const { role } = await workflowContext(session);
  if (role !== "owner" && role !== "hrbp") {
    throw qualificationReviewError("只有 Owner 或对应部门 HRBP 可以补充本次评审材料。", 403);
  }
  const caseId = clip(caseIdInput, 100);
  if (!caseId) throw qualificationReviewError("请选择要补充材料的评审案例。", 400);
  const { database, scope } = await ready(session);
  const row = await loadCase(database, scope, caseId);
  await assertCaseGovernance(session, row);
  if (String(row.status) !== "awaiting_ai_pre_review" || clip(row.ai_run_key, 2_048) || Number(row.pre_review_started)) {
    throw qualificationReviewError("AI 预评开始后不能再替换本次认证材料。", 409);
  }
  return { database, scope, row, caseId };
}

export async function assertQualificationReviewCaseMaterialAccess(
  session: AuthenticatedUser,
  caseIdInput: unknown,
) {
  await manageableCaseForMaterial(session, caseIdInput);
  return true;
}

export async function attachQualificationProbationEvidence(session:AuthenticatedUser,input:Record<string,unknown>) {
  if(MODULE_AVAILABILITY.qualification!=='available') throw qualificationReviewError('任职资格尚未开放成果引用。',403);
  const {database,scope,row,caseId}=await manageableCaseForMaterial(session,input.caseId);
  const employee=record(parseJson(row.employee_snapshot,{}));
  if(employee.id!==row.qualification_employee_id || employee.employeeRecordId!==row.employee_record_id) throw qualificationReviewError('评审快照与员工主档不一致，请重新核对。',409);
  const source=await prepareProbationEvidence(database,scope,String(row.employee_record_id),input.reference);
  const serialized=JSON.stringify(source.ref);
  if(row.probation_evidence===serialized) return listQualificationReviewWorkflow(session);
  const version=assertExpectedCaseVersion(row,input.expectedVersion);
  const time=new Date().toISOString();
  await runTenantTransaction(database,scope,[
    database.prepare(`UPDATE qualification_review_cases SET probation_evidence=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?
      AND status='awaiting_ai_pre_review' AND ai_run_key='' AND employee_record_id=?`).bind(serialized,time,scope.accountGroupId,caseId,version,row.employee_record_id),
    database.prepare(`INSERT INTO qualification_review_audit_events(account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      VALUES(?,?,?,?,?,'probation_evidence_referenced','{}',?)`).bind(scope.accountGroupId,crypto.randomUUID(),caseId,scope.actorUserId,scope.actorUsername,time)
  ],{requiredChanges:[0,1],checks:[caseWriteCheck(database,scope,row),source.check,
    tenantTransactionCheck(database,`EXISTS(SELECT 1 FROM qualification_review_cases c WHERE c.account_group_id=? AND c.id=? AND NOT ${registeredFormalReview})`,scope.accountGroupId,caseId)]});
  return listQualificationReviewWorkflow(session);
}

function normalizeCaseMaterial(session: AuthenticatedUser, value: unknown): Material {
  const input = record(value);
  const id = clip(input.id, 120);
  const name = clip(input.name, 500);
  const size = Number(input.size);
  const type = clip(input.type, 200);
  const objectKey = clip(input.objectKey, 1_000);
  const uploadedAt = clip(input.uploadedAt, 80);
  const excerpt = clip(input.excerpt, 80_000);
  const scope = requireTenantScope(session);
  const expectedPrefix = `account-groups/${scope.accountGroupId}/qualification/${scope.actorUserId}/`;
  const legacyPrefix = `qualification/${encodeURIComponent(session.username.trim().toLowerCase())}/`;
  if (!id.startsWith("QMAT-") || !name || !Number.isFinite(size) || size <= 0 || !type
    || !isQualificationObjectKeyInGroup(scope, objectKey)
    || (!objectKey.startsWith(expectedPrefix) && !objectKey.startsWith(legacyPrefix)) || !uploadedAt) {
    throw qualificationReviewError("本次认证材料记录无效，请重新上传。", 400);
  }
  return {
    id,
    name,
    size,
    type,
    status: input.status === "failed" ? "failed" : input.status === "ready" ? "ready" : "needs-review",
    excerpt,
    analysisStatus: input.analysisStatus === "ready" || (input.analysisStatus !== "unreadable" && Boolean(excerpt)) ? "ready" : "unreadable",
    extractedChars: Math.max(0, Math.min(80_000, Number(input.extractedChars) || excerpt.length)),
    objectKey,
    uploadedAt,
  };
}

export async function attachQualificationReviewCaseMaterial(
  session: AuthenticatedUser,
  input: Record<string, unknown>,
) {
  const { database, scope, row, caseId } = await manageableCaseForMaterial(session, input.caseId);
  const material = normalizeCaseMaterial(session, input.material);
  const employee = parseJson<QualificationEmployee>(row.employee_snapshot, {} as QualificationEmployee);
  const existingMaterials = Array.isArray(employee.materials) ? employee.materials : [];
  if (existingMaterials.some((item) => item.id === material.id || item.objectKey === material.objectKey)) {
    return listQualificationReviewWorkflow(session);
  }
  const now = new Date().toISOString();
  const nextEmployee: QualificationEmployee = {
    ...employee,
    materials: [...existingMaterials, material],
    updatedAt: now,
  };
  const auditId = crypto.randomUUID();
  await runTenantTransaction(database, scope, [
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    UPDATE qualification_review_cases
      SET employee_snapshot=?,version=version+1,updated_at=?
      WHERE account_group_id=(SELECT id FROM review_tenant) AND id=? AND status='awaiting_ai_pre_review' AND COALESCE(ai_run_key,'')='' AND version=?`)
      .bind(scope.accountGroupId, JSON.stringify(nextEmployee), now, caseId, Number(row.version)),
    database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at)
      SELECT (SELECT id FROM review_tenant),?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(scope.accountGroupId, auditId, caseId, session.userId, session.username, "case_material_attached", JSON.stringify({
        materialId: material.id,
        name: material.name,
        size: material.size,
        objectKey: material.objectKey,
      }), now),
  ], { requiredChanges: [0, 1], checks: [caseWriteCheck(database, scope, row), ...qualificationMaterialReferenceChecks(database, scope, [material.objectKey!])] });
  // requiredChanges 在同一事务中检查两条主语句的变更行数，触发器写入单独计数。
  return listQualificationReviewWorkflow(session);
}

function snapshotContainsObjectKey(row: CaseRow, objectKey: string) {
  const employee = parseJson<QualificationEmployee>(row.employee_snapshot, {} as QualificationEmployee);
  const standard = parseJson<QualificationStandard>(row.standard_snapshot, {} as QualificationStandard);
  return [...(employee.materials ?? []), ...(standard.attachments ?? [])].some((material) => material.objectKey === objectKey);
}

export async function canAccessQualificationReviewMaterial(session: AuthenticatedUser, objectKey: string) {
  const { database, scope } = await ready(session);
  if (!isQualificationObjectKeyInGroup(scope, objectKey)) return false;
  const access = await getEmployeeGovernanceAccess(session, "master");
  const role = resolveWorkflowRole(session.role, hasCapability(session.role, "qualification.workspace.adminWrite")) as WorkflowRole | null;
  if (role !== "owner" && role !== "hrbp" && role !== "department_manager") return false;
  if (role === "owner") {
    const rows = await database.prepare(`SELECT employee_snapshot,standard_snapshot FROM qualification_review_cases
      WHERE account_group_id=?`).bind(scope.accountGroupId).all<CaseRow>();
    return (rows.results ?? []).some((row) => snapshotContainsObjectKey(row, objectKey));
  }
  if (role === "department_manager") {
    const rows = await database.prepare(`SELECT DISTINCT c.employee_snapshot,c.standard_snapshot FROM qualification_review_cases c
      LEFT JOIN qualification_review_assignments a ON a.account_group_id=c.account_group_id AND a.case_id=c.id AND a.reviewer_user_id=? AND a.status<>'cancelled'
      LEFT JOIN employee_manager_scopes s ON s.account_group_id=c.account_group_id AND s.user_id=? AND s.status='active'
        AND s.center_id=c.center_id AND s.department_id=c.department_id
      LEFT JOIN forge_organization_options center ON center.account_group_id=s.account_group_id AND center.id=s.center_id AND center.status='active' AND center.kind='center'
      LEFT JOIN forge_organization_options department ON department.account_group_id=s.account_group_id AND department.id=s.department_id
        AND department.center_id=center.id AND department.status='active' AND department.kind='department'
      WHERE c.account_group_id=? AND c.status<>'cancelled' AND COALESCE(c.archived_at,'')=''
        AND (a.id IS NOT NULL OR department.id IS NOT NULL OR (${scopedDecisionAccess}))`)
      .bind(session.userId, session.userId, scope.accountGroupId, session.userId).all<CaseRow>();
    return (rows.results ?? []).some((row) => snapshotContainsObjectKey(row, objectKey));
  }
  const rows = await database.prepare(`SELECT employee_snapshot,standard_snapshot,center_id,department_id FROM qualification_review_cases
    WHERE account_group_id=? AND hrbp_user_id=? AND status<>'cancelled'`).bind(scope.accountGroupId, session.userId).all<CaseRow>();
  return (rows.results ?? []).some((row) => exactDepartmentScope(access.scopes, {
    centerId: String(row.center_id), departmentId: String(row.department_id),
  }) && snapshotContainsObjectKey(row, objectKey));
}
