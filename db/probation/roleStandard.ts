import type {TenantScope} from '../accountGroupTypes';
import {tenantTransactionCheck} from '../tenantTransactions';
import {expectedHttpError} from '../../lib/server/httpErrors';
import {readRoleStandard} from '../../lib/qualificationRoleStandard';
import type {ProbationCase,GoalItem,CaseView} from '../../lib/probation/types';

// A hiring source pins the recruitment/organization link. Older records must resolve to exactly one
// active directory position in their own department before the manager may choose a requirement.
const employeeStandardSql=`SELECT s.snapshot FROM employee_records e
  JOIN forge_organization_options p ON p.account_group_id=e.account_group_id AND p.center_id=e.center_id AND p.department_id=e.department_id
    AND p.kind='position' AND p.status='active' AND (p.id=e.org_position_id OR (e.org_position_id='' AND p.label=e.position))
  JOIN org_role_qualification_standards s ON s.account_group_id=p.account_group_id AND s.org_position_id=p.id
  WHERE e.account_group_id=? AND e.id=? AND e.status='active' AND e.deleted_at='' AND (
    e.org_position_id=p.id OR (e.source_application_id='' AND 1=(SELECT count(*) FROM forge_organization_options x WHERE x.account_group_id=p.account_group_id AND x.kind='position'
      AND x.status='active' AND x.center_id=p.center_id AND x.department_id=p.department_id AND x.label=p.label))
    OR EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
      JOIN recruitment_positions rp ON rp.account_group_id=l.account_group_id AND rp.id=l.position_id
      LEFT JOIN tm_role_positions link ON link.account_group_id=l.account_group_id AND link.position_id=l.position_id
      WHERE a.account_group_id=e.account_group_id AND a.id=e.source_application_id AND a.candidate_id=e.source_candidate_id AND a.deleted_at=''
        AND (rp.org_position_id=p.id OR (rp.org_position_id='' AND rp.org_standard_unbound=0 AND link.role_id=s.role_id AND NOT EXISTS(
          SELECT 1 FROM tm_role_positions other WHERE other.account_group_id=link.account_group_id
          AND other.position_id=link.position_id AND other.role_id<>link.role_id)))))`;
export async function currentEmployeeStandard(db:D1Database,scope:TenantScope,employeeId:string) {
  return readRoleStandard(await db.prepare(employeeStandardSql).bind(scope.accountGroupId,employeeId).first('snapshot'));
}
export async function withApplicableStandard(db:D1Database,scope:TenantScope,view:CaseView) {
  if((view.rights.manager || view.rights.hr) && ['goals','tracking'].includes(view.record.stage)){
    const standard=await currentEmployeeStandard(db,scope,view.record.employeeId);
    if(standard) return {...view,applicableStandard:standard};
  }
  return view;
}
export async function goalStandardChecks(db:D1Database,scope:TenantScope,previous:Pick<ProbationCase,'employeeId'|'versions'>,items:GoalItem[]) {
  const changed=items.filter(item=>item.roleStandard && !previous.versions.some(version=>version.items.some(old=>
    old.id===item.id && old.roleStandard && old.roleStandard.id===item.roleStandard!.id && old.roleStandard.version===item.roleStandard!.version
    && old.roleStandard.orgPositionId===item.roleStandard!.orgPositionId && old.roleStandard.requirement===item.roleStandard!.requirement)));
  if(!changed.length) return [];
  const bindings=[scope.accountGroupId,previous.employeeId];
  const raw=await db.prepare(employeeStandardSql).bind(...bindings).first<string>('snapshot');
  const standard=readRoleStandard(raw);
  if(!standard || changed.some(goal=>{
    const ref=goal.roleStandard!;
    return ref.id!==standard.id || ref.version!==standard.version || ref.orgPositionId!==standard.orgPositionId || !standard.requirements.includes(ref.requirement);
  })) throw expectedHttpError('state_conflict');
  return [tenantTransactionCheck(db,'('+employeeStandardSql+')=?',...bindings,raw)];
}
