import { directoryGeneration } from './core/feishuDirectorySql';
import {env} from 'cloudflare:workers';
import {monthWindow,parseSetMonthlyLimit,type MonthlyLimitRow,type MonthlyLimitsView} from '../features/administration/limitContracts';
import {supplyAccess,managementPredicate,supplyError,type AdministrationActor} from './administration';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import {warehouseSql,scopeWarehouse} from './administrationWarehouses';
import {effectiveQuantitySql} from './administrationQuantities';
import {supplyBotAppId,supplyBotEmployeeEligibility,supplyBotPrincipalPrefix,uniqueSupplyBotEmployeeName} from './administrationBotEmployees';
import type {SupplyWarehouseId} from './administrationPreferences';
import type {DomainError} from '../lib/server/httpErrors';
import {supplyDirectoryGuard,supplyDirectoryDepartment,readSupplyDepartmentContext,supplyIdentityEnrollment,type SupplyIdentityGuard,type SupplyDirectoryStamp,type SupplyDirectoryPerson} from './administrationSupplyIdentity';
import {feishuConfig} from '../lib/server/feishuClient';

/** The principal identity used by both the web claim and the batch claim paths. */
export type MonthlyLimitPrincipal={group:string;id:string;name:string;employeeId?:string;warehouseId?:SupplyWarehouseId;directory?:SupplyDirectoryStamp};
type LimitRow={scope:'person'|'department';subjectId:string;subjectName:string;monthlyLimit:number;version:number};
const rejectedLine=`NOT EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id)`;
const departmentEmployee=(principalSql:'?'|'r.requester_id')=>`e.status='active' AND e.deleted_at='' AND
 (e.employment_status='active' OR (e.employment_status='probation' AND ${principalSql} GLOB '${supplyBotPrincipalPrefix()}ou_*' AND ${uniqueSupplyBotEmployeeName}))`;
const employeeScope=()=>`e.account_group_id=r.account_group_id AND
 ((r.requester_id GLOB '${supplyBotPrincipalPrefix()}ou_*' AND ${supplyBotEmployeeEligibility}
   AND (((e.id=r.requester_username OR (e.employee_no<>'' AND e.employee_no=r.requester_username))
     AND NOT EXISTS(SELECT 1 FROM employee_records other WHERE other.account_group_id=r.account_group_id AND other.id<>e.id
       AND (other.id=r.requester_username OR (other.employee_no<>'' AND other.employee_no=r.requester_username))))
    OR (e.name=r.requester_name AND ${uniqueSupplyBotEmployeeName}
     AND NOT EXISTS(SELECT 1 FROM employee_records original WHERE original.account_group_id=r.account_group_id
       AND (original.id=r.requester_username OR (original.employee_no<>'' AND original.employee_no=r.requester_username))))))
  OR (r.requester_id NOT GLOB '${supplyBotPrincipalPrefix()}ou_*' AND e.name=r.requester_name AND ${departmentEmployee('r.requester_id')}))`;
async function actorName(db:D1Database,userId:string){
 const row=await db.prepare("SELECT COALESCE(NULLIF(display_name,''),username) name FROM forge_users WHERE id=?").bind(userId).first<{name:string}>();
 return row?.name??'';
}
/** Latest revision per subject; an absent row means unlimited. */
export async function readMonthlyLimits(db:D1Database,group:string,warehouseId:SupplyWarehouseId='cn'):Promise<LimitRow[]>{
 const rows=await db.prepare(`SELECT l.scope,l.subject_id subjectId,l.subject_name subjectName,l.monthly_limit monthlyLimit,l.version FROM administration_monthly_limits l
  WHERE ${warehouseSql({warehouseId},'l')} AND l.account_group_id=? AND l.version=(SELECT max(x.version) FROM administration_monthly_limits x WHERE x.account_group_id=l.account_group_id AND x.warehouse_id=l.warehouse_id AND x.scope=l.scope AND x.subject_id=l.subject_id)
  ORDER BY l.scope,l.subject_name,l.subject_id`).bind(group).all<LimitRow>();
 return rows.results;
}
/** Bot callers pass the employee already resolved and protected by their identity transaction guard. */
export async function resolveDepartment(db:D1Database,group:string,name:string,principalId='',employeeId?:string){
 if(employeeId&&principalId.startsWith(supplyBotPrincipalPrefix())){
  return db.prepare(`SELECT department_id departmentId,department_name name FROM employee_records e
   WHERE e.account_group_id=? AND e.id=? AND e.name=? AND e.department_id<>'' AND ${supplyBotEmployeeEligibility}`)
   .bind(group,employeeId,name).first<{departmentId:string;name:string}>();
 }
 const rows=(await db.prepare(`SELECT department_id departmentId,department_name name FROM employee_records e
  WHERE e.account_group_id=? AND e.name=? AND e.department_id<>'' AND ${departmentEmployee('?')} ORDER BY e.id LIMIT 2`).bind(group,name,principalId).all<{departmentId:string;name:string}>()).results;
 return rows.length===1?rows[0]:null;
}
async function personUsage(db:D1Database,group:string,userId:string,start:string,end:string,warehouseId:SupplyWarehouseId='cn'){
 return (await db.prepare(`SELECT COALESCE(sum(${effectiveQuantitySql}),0) used FROM administration_requests r WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.requester_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}`)
  .bind(group,userId,start,end).first<{used:number}>())?.used??0;
}
async function departmentUsage(db:D1Database,group:string,departmentId:string,start:string,end:string,warehouseId:SupplyWarehouseId='cn'){
 return (await db.prepare(`SELECT COALESCE(sum(${effectiveQuantitySql}),0) used FROM administration_requests r WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}
  AND (r.requester_department_id=? OR (r.requester_directory_id='' AND EXISTS(SELECT 1 FROM employee_records e WHERE ${employeeScope()} AND e.department_id=?)))`).bind(group,start,end,departmentId,departmentId).first<{used:number}>())?.used??0;
}
async function principalDepartment(db:D1Database,p:MonthlyLimitPrincipal){
 if(p.directory)return p.directory.departmentId?{departmentId:p.directory.departmentId,name:p.directory.departmentName}:null;
 return resolveDepartment(db,p.group,p.name,p.id,p.employeeId);
}
function departmentAmbiguityCheck(db:D1Database,p:MonthlyLimitPrincipal){
 if(!p.directory?.departmentAmbiguous)return null;
 const candidates=p.directory.departmentCandidates;
 const sql=`NOT EXISTS(SELECT 1 FROM administration_monthly_limits l WHERE l.account_group_id=? AND ${warehouseSql({warehouseId:scopeWarehouse(p)},'l')}
  AND l.scope='department' AND l.monthly_limit>0 AND l.version=(SELECT max(v.version) FROM administration_monthly_limits v
   WHERE v.account_group_id=l.account_group_id AND v.warehouse_id=l.warehouse_id AND v.scope=l.scope AND v.subject_id=l.subject_id)
  ${candidates.length?'AND l.subject_id IN (SELECT value FROM json_each(?))':''})`;
 const bindings=candidates.length?[p.group,JSON.stringify(candidates)]:[p.group];
 return {sql,bindings,statement:tenantTransactionCheck(db,sql,...bindings)};
}
/** Self-contained predicates: the latest cap and current usage are read inside the transaction. */
export async function monthlyLimitChecks(db:D1Database,principal:MonthlyLimitPrincipal,quantity:number){
 const {start,end}=monthWindow(),group=principal.group,warehouseId=scopeWarehouse(principal);
 const personLimit=`COALESCE((SELECT l.monthly_limit FROM administration_monthly_limits l WHERE ${warehouseSql({warehouseId},'l')} AND l.account_group_id=? AND l.scope='person' AND l.subject_id=? ORDER BY l.version DESC LIMIT 1),0)`;
 const checks=[tenantTransactionCheck(db,`${personLimit}=0
  OR COALESCE((SELECT sum(${effectiveQuantitySql}) FROM administration_requests r WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.requester_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}),0)+?<=${personLimit}`,
  group,principal.id,group,principal.id,start,end,quantity,group,principal.id)];
 const ambiguous=departmentAmbiguityCheck(db,principal);if(ambiguous)checks.push(ambiguous.statement);
 const department=await principalDepartment(db,principal);
 if(department){
  const departmentLimit=`COALESCE((SELECT l.monthly_limit FROM administration_monthly_limits l WHERE ${warehouseSql({warehouseId},'l')} AND l.account_group_id=? AND l.scope='department' AND l.subject_id=? ORDER BY l.version DESC LIMIT 1),0)`;
  checks.push(tenantTransactionCheck(db,`${departmentLimit}=0
  OR COALESCE((SELECT sum(${effectiveQuantitySql}) FROM administration_requests r WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}
  AND (r.requester_department_id=? OR (r.requester_directory_id='' AND EXISTS(SELECT 1 FROM employee_records e WHERE ${employeeScope()} AND e.department_id=?)))),0)+?<=${departmentLimit}`,
  group,department.departmentId,group,start,end,department.departmentId,department.departmentId,quantity,group,department.departmentId));
 }
 return checks;
}
/** Returns the exact Chinese 400 once the current month would exceed a cap, otherwise null. */
export async function monthlyLimitError(db:D1Database,principal:MonthlyLimitPrincipal,quantity:number):Promise<DomainError|null>{
 const {start,end}=monthWindow(),group=principal.group,warehouseId=scopeWarehouse(principal),limits=await readMonthlyLimits(db,group,warehouseId);
 const person=limits.find(limit=>limit.scope==='person'&&limit.subjectId===principal.id);
 if(person&&person.monthlyLimit>0){
  const used=await personUsage(db,group,principal.id,start,end,warehouseId);
  if(used+quantity>person.monthlyLimit)return supplyError('SUPPLY_MONTHLY_LIMIT',`本月个人领用已达限额（上限 ${person.monthlyLimit}，已领 ${used}，本次 ${quantity}），请联系行政调整限额。`,400);
 }
 const ambiguity=departmentAmbiguityCheck(db,principal);
 if(ambiguity&&!await db.prepare(`SELECT 1 WHERE ${ambiguity.sql}`).bind(...ambiguity.bindings).first())return supplyError('HR_SUPPLIES_DEPARTMENT_REVIEW','部门归属存在多条记录，暂无法核对领用限额，请联系管理员。',409);
 const department=await principalDepartment(db,principal),departmentLimit=department?limits.find(limit=>limit.scope==='department'&&limit.subjectId===department.departmentId):undefined;
 if(department&&departmentLimit&&departmentLimit.monthlyLimit>0){
  const used=await departmentUsage(db,group,department.departmentId,start,end,warehouseId);
  if(used+quantity>departmentLimit.monthlyLimit)return supplyError('SUPPLY_MONTHLY_LIMIT',`本月部门「${department.name}」领用已达限额（上限 ${departmentLimit.monthlyLimit}，已领 ${used}，本次 ${quantity}），请联系行政调整限额。`,400);
 }
 return null;
}
export async function assertMonthlyLimit(db:D1Database,principal:MonthlyLimitPrincipal,quantity:number){
 const error=await monthlyLimitError(db,principal,quantity);if(error)throw error;
}
async function personUsageMap(db:D1Database,group:string,start:string,end:string,warehouseId:SupplyWarehouseId='cn'){
 return new Map((await db.prepare(`SELECT r.requester_id subjectId,sum(${effectiveQuantitySql}) used FROM administration_requests r WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine} GROUP BY r.requester_id`)
  .bind(group,start,end).all<{subjectId:string;used:number}>()).results.map(row=>[row.subjectId,row.used]));
}
async function departmentUsageMap(db:D1Database,group:string,start:string,end:string,warehouseId:SupplyWarehouseId='cn'){
 return new Map((await db.prepare(`SELECT subjectId,sum(quantity) used FROM (
  SELECT min(e.department_id) subjectId,${effectiveQuantitySql} quantity FROM administration_requests r
  JOIN employee_records e ON ${employeeScope()} AND e.department_id<>''
  WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine} AND r.requester_directory_id=''
  GROUP BY r.account_group_id,r.id HAVING count(*)=1
  UNION ALL SELECT r.requester_department_id subjectId,${effectiveQuantitySql} quantity FROM administration_requests r
  WHERE ${warehouseSql({warehouseId},'r')} AND r.account_group_id=? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine} AND r.requester_directory_id<>'' AND r.requester_department_id<>'') GROUP BY subjectId`)
  .bind(group,start,end,group,start,end).all<{subjectId:string;used:number}>()).results.map(row=>[row.subjectId,row.used]));
}
async function directoryLimitSubjects(db:D1Database,group:string){
 const config=feishuConfig();
 if(!config||config.groupId!==group)return {people:[] as {userId:string;name:string;departmentName:string;guard:SupplyIdentityGuard;enrollment:D1PreparedStatement}[],departments:[] as {departmentId:string;name:string;people:number;guard:SupplyIdentityGuard}[]};
 const appId=supplyBotAppId(),prefix=supplyBotPrincipalPrefix(appId);
 const rows=(await db.prepare(`SELECT p.*,s.web_app,s.tenant_key FROM probation_org_people p JOIN probation_org_state s
  ON ${directoryGeneration}
  WHERE p.account_group_id=? AND p.hr_app=? AND p.web_app=? AND p.tenant_key=? AND p.union_id<>'' AND p.staff_status NOT IN ('blocked','review')
  AND s.staff_observed_at=s.observed_at AND s.observed_at BETWEEN unixepoch()-2*3600 AND unixepoch()+60
  AND NOT EXISTS(SELECT 1 FROM administration_supply_identities a WHERE a.account_group_id=p.account_group_id
   AND (a.requester_id=?||p.hr_open_id OR a.person_id=p.id OR a.union_id=p.union_id)
   AND (a.requester_id<>?||p.hr_open_id OR a.person_id<>p.id OR a.union_id<>p.union_id OR a.hr_app<>p.hr_app OR a.tenant_key<>p.tenant_key)) ORDER BY p.name,p.id`)
  .bind(group,appId,config.appId,config.tenantKey,prefix,prefix).all<SupplyDirectoryPerson&{web_app:string;tenant_key:string}>()).results;
 const people:{userId:string;name:string;departmentName:string;guard:SupplyIdentityGuard;enrollment:D1PreparedStatement}[]=[],departments=new Map<string,{departmentId:string;name:string;people:number;guard:SupplyIdentityGuard}>();
 if(!rows.length)return {people,departments:[...departments.values()]};
 const context=await readSupplyDepartmentContext(db,group,rows[0].observed_at);
 for(const p of rows){
  const guard=supplyDirectoryGuard(config,p.hr_open_id,p.union_id,p.id);
  const {stamp,guard:departmentGuard}=await supplyDirectoryDepartment(db,group,p,context);
  people.push({userId:prefix+p.hr_open_id,name:p.name,departmentName:stamp.departmentName,guard,enrollment:supplyIdentityEnrollment(db,config,p)});
  if(!stamp.departmentId)continue;
  const existing=departments.get(stamp.departmentId);
  if(existing)existing.people++;
  else departments.set(stamp.departmentId,{departmentId:stamp.departmentId,name:stamp.departmentName,people:1,
   guard:{sql:`(${guard.sql}) AND (${departmentGuard.sql})`,bindings:[...guard.bindings,...departmentGuard.bindings]}});
 }
 return {people,departments:[...departments.values()]};
}
export async function monthlyLimitsView(actor:AdministrationActor,db=env.DB):Promise<MonthlyLimitsView>{
 const {scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,warehouseId=scopeWarehouse(scope),window=monthWindow();
 const [limits,people,departments,personUsed,departmentUsed,directory]=await Promise.all([
  readMonthlyLimits(db,group,warehouseId),
  db.prepare(`SELECT u.id userId,COALESCE(NULLIF(u.display_name,''),u.username) name FROM forge_users u
   JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
   WHERE u.status='active' ORDER BY name,u.id LIMIT 500`).bind(group).all<{userId:string;name:string}>(),
  db.prepare(`SELECT e.department_id departmentId,min(e.department_name) name,count(*) people FROM employee_records e
   WHERE e.account_group_id=? AND e.status='active' AND e.employment_status='active' AND e.deleted_at='' AND e.department_id<>''
   GROUP BY e.department_id ORDER BY name LIMIT 200`).bind(group).all<{departmentId:string;name:string;people:number}>(),
  personUsageMap(db,group,window.start,window.end,warehouseId),
  departmentUsageMap(db,group,window.start,window.end,warehouseId),
  directoryLimitSubjects(db,group),
 ]);
 await supplyAccess(actor,db,true);
 return {month:window.month,monthStart:window.start,monthEnd:window.end,
  limits:limits.map(limit=>({...limit,used:limit.scope==='person'?(personUsed.get(limit.subjectId)??0):(departmentUsed.get(limit.subjectId)??0)})),
  people:[...people.results,...directory.people.map(({userId,name,departmentName})=>({userId,name,departmentName,source:'feishu' as const}))].sort((a,b)=>a.name.localeCompare(b.name)),
  departments:[...departments.results,...directory.departments.filter(d=>!departments.results.some(old=>old.departmentId===d.departmentId)).map(({departmentId,name,people})=>({departmentId,name,people}))]};
}
async function limitRow(db:D1Database,group:string,id:string,warehouseId:SupplyWarehouseId){
 return db.prepare(`SELECT id,scope,subject_id subjectId,subject_name subjectName,monthly_limit monthlyLimit,version FROM administration_monthly_limits WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND id=?`).bind(group,id).first<LimitRow&{id:string}>();
}
/**
 * Appends one revision. The previous version is required, so two managers cannot silently
 * overwrite each other, and no row is ever updated in place.
 */
export async function setMonthlyLimit(actor:AdministrationActor,input:unknown,db=env.DB){
 const value=parseSetMonthlyLimit(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,warehouseId=scopeWarehouse(scope),guard=managementPredicate(scope);
 const request=JSON.stringify({action:'set_monthly_limit',...value});
 const view=async():Promise<MonthlyLimitRow&{id:string}>=>{
  const row=await limitRow(db,group,value.id,warehouseId);if(!row)throw expectedHttpError('state_conflict');
  const window=monthWindow(),used=value.scope==='person'?await personUsage(db,group,value.subjectId,window.start,window.end,warehouseId):await departmentUsage(db,group,value.subjectId,window.start,window.end,warehouseId);
  return {...row,used};
 };
 const replay=async()=>{
  const saved=await db.prepare('SELECT request_json,warehouse_id FROM administration_monthly_limits WHERE account_group_id=? AND id=?').bind(group,value.id).first<{request_json:string;warehouse_id:string}>();
  if(!saved)return null;if(saved.warehouse_id!==warehouseId||saved.request_json!==request)throw expectedHttpError('state_conflict');
  await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});
  return {limit:await view(),replayed:true};
 };
 const prior=await replay();if(prior)return prior;
 let subjectName:string,subjectGuard:SupplyIdentityGuard,subjectEnrollment:D1PreparedStatement|undefined;
 if(value.scope==='person'){
  const person=await db.prepare(`SELECT COALESCE(NULLIF(u.display_name,''),u.username) name FROM forge_users u
   JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor'
   WHERE u.id=? AND u.status='active'`).bind(group,value.subjectId).first<{name:string}>();
  const directory=!person?(await directoryLimitSubjects(db,group)).people.find(p=>p.userId===value.subjectId):undefined;
  if(!person&&!directory)throw new TypeError('该成员不在本企业可用成员中，请刷新后重试。');
  subjectName=person?.name??directory!.name;
  subjectEnrollment=directory?.enrollment;
  subjectGuard=directory?.guard??{sql:`EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.role<>'visitor' WHERE u.id=? AND u.status='active')`,bindings:[group,value.subjectId]};
 }else{
  const department=await db.prepare(`SELECT min(department_name) name FROM employee_records e WHERE e.account_group_id=? AND e.department_id=? AND e.status='active' AND e.employment_status='active' AND e.deleted_at='' GROUP BY e.department_id`)
   .bind(group,value.subjectId).first<{name:string}>();
  const directory=!department?(await directoryLimitSubjects(db,group)).departments.find(d=>d.departmentId===value.subjectId):undefined;
  if(!department&&!directory)throw new TypeError('未找到该部门，请刷新后重新选择。');
  subjectName=department?.name??directory!.name;
  subjectGuard=directory?.guard??{sql:`EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=? AND e.department_id=? AND e.status='active' AND e.employment_status='active' AND e.deleted_at='')`,bindings:[group,value.subjectId]};
 }
 const current=await db.prepare(`SELECT COALESCE(max(version),0) version FROM administration_monthly_limits WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND scope=? AND subject_id=?`).bind(group,value.scope,value.subjectId).first<{version:number}>();
 if((current?.version??0)!==value.version)throw expectedHttpError('state_conflict');
 const now=new Date().toISOString(),actorDisplay=await actorName(db,scope.actorUserId)||scope.actorUsername;
 const insert=db.prepare(`INSERT INTO administration_monthly_limits(account_group_id,id,warehouse_id,scope,subject_id,subject_name,monthly_limit,version,actor_id,actor_name,request_json,created_at) VALUES(?,?,'${warehouseId}',?,?,?,?,?,?,?,?,?)`)
  .bind(group,value.id,value.scope,value.subjectId,subjectName,value.monthlyLimit,value.version+1,scope.actorUserId,actorDisplay,request,now);
 const checks=[
  tenantTransactionCheck(db,guard.sql,...guard.bindings),
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_monthly_limits WHERE account_group_id=? AND id=?)',group,value.id),
  tenantTransactionCheck(db,`COALESCE((SELECT max(version) FROM administration_monthly_limits WHERE account_group_id=? AND ${warehouseSql({warehouseId})} AND scope=? AND subject_id=?),0)=?`,group,value.scope,value.subjectId,value.version),
  tenantTransactionCheck(db,subjectGuard.sql,...subjectGuard.bindings),
 ];
 try{await runTenantTransaction(db,scope,[insert,...(subjectEnrollment?[subjectEnrollment]:[])],{requiredChanges:[0],checks});}catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return {limit:await view(),replayed:false};
}
