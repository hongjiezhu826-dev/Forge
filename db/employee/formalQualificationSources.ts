import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { tenantMutationGuard } from "../tenantScope";
import type { EmployeeRecord, FormalQualificationSource } from "./types";
import type { QualificationStandard } from "../../app/qualification/types";

const formalCaseJoin = `FROM employee_records e JOIN qualification_review_cases c
  ON c.account_group_id=e.account_group_id AND c.employee_record_id=e.id
    AND c.qualification_employee_id=e.qualification_employee_id AND e.qualification_employee_id<>''`;
const confirmedCase = `e.status='active'
  AND ((c.status='completed' AND c.final_decision='pass') OR (c.status='rejected' AND c.final_decision='not_pass'))
  AND c.decided_by<>'' AND julianday(c.decided_at) IS NOT NULL
  AND CASE WHEN json_valid(c.employee_snapshot) THEN json_extract(c.employee_snapshot,'$.id')=c.qualification_employee_id
    AND json_extract(c.employee_snapshot,'$.employeeRecordId')=e.id END
  AND CASE WHEN json_valid(c.standard_snapshot) THEN json_extract(c.standard_snapshot,'$.id')=c.standard_id
    AND json_extract(c.standard_snapshot,'$.version')=c.standard_version AND c.standard_version<>''
    AND json_extract(c.standard_snapshot,'$.status')='published'
    AND 1=(SELECT count(*) FROM json_each(c.standard_snapshot,'$.levels') l WHERE l.type='object' AND json_extract(l.value,'$.level')=c.target_level) END`;
const formalColumns = `c.id AS caseId,c.standard_id AS standardId,c.standard_version AS standardVersion,
  c.target_level AS targetLevel,c.final_decision AS decision,c.decided_at AS decidedAt`;

function caseAccess(scope: TenantScope) {
  if (!["owner", "hrbp", "department_manager"].includes(scope.effectiveRole)) return { sql: "0", bindings: [] };
  const guard = tenantMutationGuard(scope);
  const common = `c.account_group_id=? AND (${guard.sql}) AND c.status<>'cancelled'
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)
    AND NOT EXISTS(SELECT 1 FROM employee_audit_events reset WHERE reset.account_group_id=c.account_group_id
      AND reset.employee_id=c.employee_record_id AND reset.action='qualification_employee_reset'
      AND (julianday(reset.created_at) IS NULL
        OR julianday(CASE WHEN c.decided_at<>'' THEN c.decided_at ELSE c.created_at END) IS NULL
        OR julianday(reset.created_at)>=julianday(CASE WHEN c.decided_at<>'' THEN c.decided_at ELSE c.created_at END)))`;
  const bindings = [scope.accountGroupId, ...guard.bindings, scope.accountGroupId];
  if (scope.effectiveRole === "owner") return { sql: common, bindings };
  if (scope.effectiveRole === "hrbp") {
    return {
      sql: `${common} AND c.hrbp_user_id=? AND EXISTS(
        SELECT 1 FROM employee_hrbp_scopes hs JOIN forge_organization_options center
          ON center.account_group_id=hs.account_group_id AND center.id=hs.center_id AND center.kind='center' AND center.status='active'
        JOIN forge_organization_options dept ON dept.account_group_id=center.account_group_id AND dept.id=c.department_id
          AND dept.center_id=center.id AND dept.kind='department' AND dept.status='active'
        WHERE hs.account_group_id=c.account_group_id AND lower(hs.username)=lower(?) AND hs.status='active'
          AND hs.center_id=c.center_id AND (hs.department_id='' OR hs.department_id=c.department_id))`,
      bindings: [...bindings, scope.actorUserId, scope.actorUsername],
    };
  }
  return {
    sql: `${common} AND COALESCE(c.archived_at,'')='' AND (
      EXISTS(SELECT 1 FROM qualification_review_assignments qa WHERE qa.account_group_id=c.account_group_id AND qa.case_id=c.id
        AND qa.reviewer_user_id=? AND qa.status<>'cancelled') OR (c.status IN ('recommended','completed','rejected') AND EXISTS(
        SELECT 1 FROM employee_manager_scopes ms JOIN forge_organization_options center
          ON center.account_group_id=ms.account_group_id AND center.id=ms.center_id AND center.kind='center' AND center.status='active'
        JOIN forge_organization_options dept ON dept.account_group_id=center.account_group_id AND dept.id=ms.department_id
          AND dept.center_id=center.id AND dept.kind='department' AND dept.status='active'
        WHERE ms.account_group_id=c.account_group_id AND ms.user_id=? AND ms.status='active'
          AND ms.center_id=c.center_id AND ms.department_id=c.department_id)))`,
    bindings: [...bindings, scope.actorUserId, scope.actorUserId],
  };
}

/** 档案传入当前操作者已能查看的员工，再按评审权限判断能否打开来源。 */
export async function employeeFormalQualifications(db: D1Database, scope: TenantScope, employees: EmployeeRecord[]) {
  const ids = employees.filter(employee => employee.qualificationEmployeeId).map(employee => employee.id);
  if (!ids.length) return employees;
  await revalidateTenantScope(db, scope);
  const access = caseAccess(scope);
  const rows = await db.prepare(`SELECT e.id AS employeeId, ${formalColumns}, CASE WHEN ${access.sql} THEN 1 ELSE 0 END AS allowed
    ${formalCaseJoin} WHERE e.account_group_id=? AND e.id IN (SELECT value FROM json_each(?)) AND ${confirmedCase}
    ORDER BY c.decided_at DESC,c.id`).bind(...access.bindings,scope.accountGroupId,JSON.stringify(ids))
    .all<FormalQualificationSource & { employeeId:string; allowed:number }>();
  const sources = new Map<string, FormalQualificationSource[]>();
  for (const {employeeId, allowed, ...source} of rows.results) {
    const group = sources.get(employeeId) ?? [];
    group.push({...source,canOpenSource: Boolean(allowed)});
    sources.set(employeeId,group);
  }
  return employees.map(employee => sources.has(employee.id) ? {...employee,formalQualificationSources:sources.get(employee.id)} : employee);
}

export async function getFormalQualificationSource(db: D1Database, scope: TenantScope, employeeId: string, caseId: string) {
  await revalidateTenantScope(db, scope);
  const access = caseAccess(scope);
  const row = await db.prepare(`SELECT ${formalColumns}, c.employee_name AS employeeName,c.position,
      c.decided_by AS decidedBy,c.decision_note AS decisionNote,c.standard_snapshot AS lockedStandard
    ${formalCaseJoin} WHERE e.account_group_id=? AND e.id=? AND c.id=? AND ${confirmedCase} AND (${access.sql})`)
    .bind(scope.accountGroupId,employeeId,caseId,...access.bindings)
    .first<FormalQualificationSource & { employeeName:string;position:string; decidedBy:string; decisionNote:string; lockedStandard:string }>();
  if (!row) return null;
  const {lockedStandard,...record}=row;
  const standard=JSON.parse(lockedStandard) as QualificationStandard;
  const level=standard.levels.find(item => item.level===record.targetLevel)!;
  return {...record, standardTitle:standard.position || record.position, summary:level.summary || "",
    requirements:(level.requirements ?? []).map(item => item.description).filter(Boolean)};
}
