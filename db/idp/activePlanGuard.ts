import type {TenantScope} from '../accountGroupTypes';
import {tenantTransactionCheck} from '../tenantTransactions';

/** No actor/workspace filter: duplicate protection is an employee invariant, not a read grant. */
export function activeEmployeeIdpPredicate(scope:TenantScope,employeeRecordId:string,exceptPlanId=''){
 const sql=`NOT EXISTS(WITH workspaces AS MATERIALIZED (
  SELECT payload FROM qualification_workspaces WHERE account_group_id=?
 ), plans AS MATERIALIZED (
  SELECT p.value AS plan,NULL AS projection_employee FROM workspaces w,json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.idps') p
  UNION ALL SELECT idp_plan_payload,id FROM employee_records WHERE account_group_id=? AND idp_plan_payload NOT IN ('','{}')
 ), resolved AS (
  SELECT plan,projection_employee,
   CASE WHEN json_extract(plan,'$.source.type')='talent_assessment' THEN json_extract(plan,'$.source.employeeRecordId')
    ELSE (SELECT CASE WHEN COUNT(DISTINCT json_extract(e.value,'$.employeeRecordId'))=1 THEN MIN(json_extract(e.value,'$.employeeRecordId')) ELSE NULL END
     FROM workspaces w,json_each(w.payload,'$.employees') e
     WHERE json_extract(e.value,'$.id')=json_extract(plan,'$.employeeId')
      AND EXISTS(SELECT 1 FROM workspaces rw,json_each(rw.payload,'$.reviews') r WHERE json_extract(r.value,'$.id')=json_extract(plan,'$.reviewId') AND json_extract(r.value,'$.employeeId')=json_extract(plan,'$.employeeId')))
   END AS employee
  FROM plans WHERE CASE WHEN json_valid(plan) THEN COALESCE(json_extract(plan,'$.status'),'')<>'completed' ELSE 1 END
 ) SELECT 1 FROM resolved WHERE employee IS NULL OR employee='' OR (projection_employee IS NOT NULL AND projection_employee<>employee)
   OR json_extract(plan,'$.source.type') IS NOT NULL AND json_extract(plan,'$.source.type') NOT IN ('talent_assessment','qualification_review')
   OR (employee=? AND (COALESCE(json_extract(plan,'$.id'),'')<>? OR ?=''))
 UNION ALL SELECT 1 FROM workspaces WHERE NOT json_valid(payload))`;
 return {sql,bindings:[scope.accountGroupId,scope.accountGroupId,employeeRecordId,exceptPlanId,exceptPlanId]};
}
/** Prepared transaction assertion, deliberately not a preflight boolean. */
export function assertNoActiveEmployeeIdp(db:D1Database,scope:TenantScope,employeeRecordId:string,exceptPlanId?:string){
 const predicate=activeEmployeeIdpPredicate(scope,employeeRecordId,exceptPlanId);
 return tenantTransactionCheck(db,predicate.sql,...predicate.bindings);
}
