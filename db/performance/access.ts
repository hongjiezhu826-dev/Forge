import { hasOwnerPermissions } from "../../app/auth/roles";
import {revalidateTenantScope} from '../../app/auth/accountGroupContext';
import {expectedHttpError} from '../../lib/server/httpErrors';
import type {PerformanceAction,Subject} from '../../lib/performance/types';
import type {TenantScope} from '../accountGroupTypes';
import {tenantMutationGuard} from '../tenantScope';
import {runTenantTransaction,tenantTransactionCheck} from '../tenantTransactions';
export type Predicate={sql:string;bindings:unknown[]};
export function livePerformanceGuard(scope:TenantScope):Predicate{
 const g=tenantMutationGuard(scope);return {sql:`(${g.sql}) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)`,bindings:[...g.bindings,scope.accountGroupId]};
}
const employeeActive=`e.status='active' AND e.employment_status IN ('active','probation') AND EXISTS(SELECT 1 FROM forge_organization_options c JOIN forge_organization_options d ON d.account_group_id=c.account_group_id AND d.center_id=c.id AND d.kind='department' AND d.status='active' WHERE c.account_group_id=e.account_group_id AND c.id=e.center_id AND c.kind='center' AND c.status='active' AND d.id=e.department_id)`;
export function employeeSelfBinding(scope:TenantScope,employeeId:string):Predicate{
 return {sql:'EXISTS(SELECT 1 FROM employee_account_bindings eb WHERE eb.account_group_id=? AND eb.employee_id=? AND eb.user_id=?)',bindings:[scope.accountGroupId,employeeId,scope.actorUserId]};
}
export function performanceAccessPredicate(scope:TenantScope,action:PerformanceAction,subject:Subject,recordId?:string,allowEmployeeSelf=true):Predicate{
 const live=livePerformanceGuard(scope),bindings=[...live.bindings];
 let validity='1=1',center='NULL',department='NULL';
 if(subject.type==='employee'){
  validity=`EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=? AND e.id=? AND ${employeeActive})`;bindings.push(scope.accountGroupId,subject.employeeId);
  // Coordinates come from the current authoritative employee row, not a display name or client field.
  center=`(SELECT center_id FROM employee_records WHERE account_group_id=? AND id=?)`;
  department=`(SELECT department_id FROM employee_records WHERE account_group_id=? AND id=?)`;
 }else if(subject.type==='org'){
  validity=`EXISTS(SELECT 1 FROM forge_organization_options c WHERE c.account_group_id=? AND c.id=? AND c.kind='center' AND c.status='active')`;bindings.push(scope.accountGroupId,subject.centerId);
  if(subject.departmentId){validity+=` AND EXISTS(SELECT 1 FROM forge_organization_options d WHERE d.account_group_id=? AND d.id=? AND d.center_id=? AND d.kind='department' AND d.status='active')`;bindings.push(scope.accountGroupId,subject.departmentId,subject.centerId);}
  center='?';department='?';
 }
 const coord=()=>subject.type==='employee'?[scope.accountGroupId,subject.employeeId,scope.accountGroupId,subject.employeeId]:subject.type==='org'?[subject.centerId,subject.departmentId]:[];
 let permission='0=1';
 if(scope.platformRole==='platform_owner'||hasOwnerPermissions(scope.effectiveRole))permission='1=1';
 else if(scope.effectiveRole==='compensation_performance'){
  permission=`EXISTS(SELECT 1 FROM performance_grants pg WHERE pg.account_group_id=? AND pg.user_id=? AND pg.action=? AND pg.active=1 AND (pg.scope_type='company' OR (pg.center_id=${center} AND (pg.scope_type='center' OR pg.department_id=${department}))))`;
  bindings.push(scope.accountGroupId,scope.actorUserId,action,...coord());
 }else if(scope.effectiveRole==='hrbp'&&subject.type!=='company'&&['read','goal.write','goal.publish','process.write','cycle.manage','result.apply','feedback.submit'].includes(action)){
  permission=`EXISTS(SELECT 1 FROM employee_hrbp_scopes hs WHERE hs.account_group_id=? AND lower(hs.username)=lower(?) AND hs.status='active' AND hs.center_id=${center} AND (hs.department_id='' OR hs.department_id=${department}))`;
  bindings.push(scope.accountGroupId,scope.actorUsername,...coord());
 }else if(scope.effectiveRole==='department_manager'&&subject.type!=='company'&&['read','goal.write','goal.publish','process.write','manager.submit','feedback.submit'].includes(action)){
  permission=`EXISTS(SELECT 1 FROM employee_manager_scopes ms WHERE ms.account_group_id=? AND ms.user_id=? AND ms.status='active' AND ms.center_id=${center} AND ms.department_id=${department})`;
  bindings.push(scope.accountGroupId,scope.actorUserId,...coord());
  if(recordId){permission+=` AND EXISTS(SELECT 1 FROM performance_goals assignment WHERE assignment.account_group_id=? AND assignment.id=? AND assignment.manager_user_id=?)`;bindings.push(scope.accountGroupId,recordId,scope.actorUserId);}
 }
 // Being a manager/coordinator does not remove the separate, non-privileged employee identity.
 // Final approval and reviewer assignment have additional checks in the command service.
 if(allowEmployeeSelf&&scope.effectiveRole!=='visitor'&&subject.type==='employee'&&['read','goal.write','goal.publish','process.write','self.submit','feedback.submit'].includes(action)){
  const self=employeeSelfBinding(scope,subject.employeeId);permission=`(${permission}) OR (${self.sql})`;bindings.push(...self.bindings);
 }
 return {sql:`(${live.sql}) AND (${validity}) AND (${permission})`,bindings};
}
export async function requirePerformanceAction(db:D1Database,scope:TenantScope,action:PerformanceAction,subject:Subject,recordId?:string):Promise<void>{
 await revalidateTenantScope(db,scope);const p=performanceAccessPredicate(scope,action,subject,recordId);
 if(!await db.prepare(`SELECT 1 WHERE ${p.sql}`).bind(...p.bindings).first())throw expectedHttpError('access_denied');
 if(scope.platformRole==='platform_owner'&&action==='read')await runTenantTransaction(db,scope,[performanceAudit(db,scope,'performance.read',recordId??subject.type,null,{subject})],{requiredChanges:[0],checks:[tenantTransactionCheck(db,p.sql,...p.bindings)]});
}
export function performanceAudit(db:D1Database,scope:TenantScope,action:string,id:string,before:unknown,after:unknown){
 return db.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,actor_platform_role,action,entity_type,entity_id,before_snapshot,after_snapshot,created_at) VALUES (?,?,?,?,?,?,'performance',?,?,?,?)`).bind(crypto.randomUUID(),scope.accountGroupId,scope.actorUserId,scope.actorUsername,scope.platformRole,action,id,JSON.stringify(before),JSON.stringify(after),new Date().toISOString());
}
export function performanceCheck(db:D1Database,p:Predicate){return tenantTransactionCheck(db,p.sql,...p.bindings);}

/** Minimal published alignment context only; never a grant to read the full parent record. */
export function parentChoicePredicate(scope:TenantScope,parentId:string):Predicate{
 const live=livePerformanceGuard(scope);
 const role=scope.effectiveRole;
 const bindings=[...live.bindings,scope.accountGroupId,parentId];
 const self=role!=='visitor'?`EXISTS(SELECT 1 FROM employee_account_bindings eb JOIN employee_records e ON e.account_group_id=eb.account_group_id AND e.id=eb.employee_id WHERE eb.account_group_id=p.account_group_id AND eb.user_id=? AND ${employeeActive} AND (p.level='company' OR (p.center_id=e.center_id AND (p.department_id IS NULL OR p.department_id=e.department_id))))`:'0=1';
 if(role!=='visitor')bindings.push(scope.actorUserId);
 const team=role==='department_manager'?`EXISTS(SELECT 1 FROM employee_manager_scopes ms JOIN forge_organization_options c ON c.account_group_id=ms.account_group_id AND c.id=ms.center_id AND c.kind='center' AND c.status='active' JOIN forge_organization_options d ON d.account_group_id=ms.account_group_id AND d.id=ms.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active' WHERE ms.account_group_id=p.account_group_id AND ms.user_id=? AND ms.status='active' AND (p.level='company' OR (p.center_id=ms.center_id AND (p.department_id IS NULL OR p.department_id=ms.department_id))))`:'0=1';
 if(role==='department_manager')bindings.push(scope.actorUserId);
 return {sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_goals p WHERE p.account_group_id=? AND p.id=? AND p.lifecycle='published' AND p.level IN ('company','org') AND ((${self}) OR (${team})))`,bindings};
}
