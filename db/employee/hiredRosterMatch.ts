import { hasCapability } from "../../app/auth/capabilities";
import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";

export type RosterConfirmation = { confirmedRosterEmployeeNo?: string; distinctRosterPerson?: boolean };
type RosterMatch = {id:string;number:string;version:number};
export async function hiringRosterMatch(db:D1Database, scope:TenantScope, input: {
  name:string; hireDate:string; centerId:string; departmentId:string; interactive:boolean;
} & RosterConfirmation) {
  const select = `SELECT e.id,e.employee_no number,e.version FROM employee_records e JOIN probation_roster_links l
    ON l.account_group_id=e.account_group_id AND l.employee_id=e.id
    WHERE e.account_group_id=? AND e.center_id=? AND e.department_id=? AND e.name=? AND (e.hire_date=? OR e.hire_date='')
      AND e.employee_no<>'' AND e.status='active' AND e.employment_status='probation' AND e.source_candidate_id='' AND e.source_application_id=''`;
  const args = [scope.accountGroupId,input.centerId,input.departmentId,input.name,input.hireDate];
  const matches = (await db.prepare(select+" ORDER BY e.id").bind(...args).all<RosterMatch>()).results;
  if (!input.interactive && matches.length) return { deferred:true, master:null, checks:[] };
  const selected = input.confirmedRosterEmployeeNo?.trim();
  if (selected && input.distinctRosterPerson) throw expectedHttpError("invalid_request");
  if ((matches.length || selected || input.distinctRosterPerson) && !hasCapability(scope.effectiveRole, "employee.master.reconcileHire"))
    throw new DomainError({code:"HIRE_ROSTER_HR_REQUIRED",status:403,reasonCode:"hire_roster_hr_required",publicMessage:"请由有入职核对权限的人事核对花名册中的原档后办理入职。"});
  const master = selected ? matches.find(candidate => candidate.number === selected) : null;
  if (selected && !master || matches.length && !master && !input.distinctRosterPerson)
    throw new DomainError({code:"HIRE_ROSTER_IDENTITY_REVIEW",status:409,reasonCode:"hire_roster_identity_review",publicMessage:"花名册中已有本部门同名员工。请核对正式工号，或确认本次到岗的是另一人。"});
  const snapshot = JSON.stringify(matches.map(candidate => [candidate.id,candidate.version]));
  const checks = [tenantTransactionCheck(db,`(SELECT json_group_array(json_array(id,version)) FROM (${select} ORDER BY e.id))=?`,...args,snapshot)];
  return {deferred:false,master,checks};
}
