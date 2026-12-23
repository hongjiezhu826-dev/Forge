import { resolveFeishuOfferWidgetMap, type FeishuOfferWidgetMap } from '../core/integrationMappings';
import type { TenantScope } from '../accountGroupTypes';
import type { OfferSourceMatches } from '../../lib/recruitmentOffer/delivery';
import { offerDepartmentValue } from '../../lib/recruitmentOffer/preparation';
import { findApprovedOfferSourcesByName, mappedOfferControlValues, normalizeOfferPhone, readApprovedOfferApproval, type ApprovedOfferSource } from '../../lib/server/feishuOfferApprovals';
import { feishuConfig } from '../../lib/server/feishuClient';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import { validateOfferValues } from '../../lib/validation/runtimeSchemas';
import { hasRecruitmentWorkbenchAccessWithDb } from './policy';
import { assertTalentContactAllowed, talentContactAllowedCheck } from '../talentContactPolicies';
import { personalPhone } from './intakeIdentity';
import { canAccessApplication, canExecuteApplication, scopeFor } from './repository/core';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { standaloneOfferBinding } from './offerDeliveryStandaloneBinding';
import { refreshCandidateIdentityKeys } from './candidateIdentityKeys';

export type StandaloneOfferDependencies={source:(scope:TenantScope,code:string)=>Promise<ApprovedOfferSource>;search:(scope:TenantScope,query:string)=>Promise<OfferSourceMatches>};
const actor=(scope:TenantScope)=>({accountGroup:scope,username:scope.actorUsername,userId:scope.actorUserId,role:scope.effectiveRole});
const conflict=()=>expectedHttpError('state_conflict');
function configFor(){
 const config=feishuConfig(),approvalCode=getRuntimeEnv('FEISHU_OFFER_APPROVAL_CODE')?.trim();
 if(!config||!approvalCode)throw new DomainError({code:'OFFER_PREPARATION_NOT_CONFIGURED',status:503,publicMessage:'尚未配置飞书录用审批连接。',reasonCode:'offer_config_missing'});
 return {config,approvalCode};
}
function defaults(db:D1Database):StandaloneOfferDependencies{return {
 source:async(scope,code)=>{const {config,approvalCode}=configFor();return readApprovedOfferApproval({config,currentScope:scope,instanceReference:code,allowedApprovalCodes:[approvalCode]});},
 search:async(scope,query)=>{const {config,approvalCode}=configFor();return findApprovedOfferSourcesByName({config,currentScope:scope,approvalCode,query,widgets:await resolveFeishuOfferWidgetMap(db,scope.accountGroupId)});},
};}
async function permission(db:D1Database,scope:TenantScope){
 if(!await hasRecruitmentWorkbenchAccessWithDb(db,scope))throw expectedHttpError('access_denied');
}
/** 保留审批通过的部门所对应的唯一中心名称。 */
async function sourceUnit(db:D1Database,scope:TenantScope,department:string){
 const rows=await db.prepare(`SELECT DISTINCT c.label AS business_unit FROM forge_organization_options d
 JOIN forge_organization_options c ON c.account_group_id=d.account_group_id AND c.id=d.center_id AND c.kind='center' AND c.status='active'
 WHERE d.account_group_id=? AND d.kind='department' AND d.status='active' AND d.label=?`).bind(scope.accountGroupId,department).all<{business_unit:string}>();
 return rows.results.length===1?rows.results[0].business_unit:'';
}
function sourceItem(source:ApprovedOfferSource,widgets:FeishuOfferWidgetMap):OfferSourceMatches['items'][number]{
 const fields=new Map(source.fields.map(f=>[f.id,f.value])),values=mappedOfferControlValues(source.fields,widgets);
 for(const [key,id] of [['candidateName',widgets.candidateName],['positionTitle',widgets.positionTitle]] as const){const value=fields.get(id);if(typeof value!=='string')throw conflict();values[key]=value;}
 values.department=sourceDepartment(source,widgets);
 return {instanceCode:source.instanceCode,approvalCode:source.approvalCode,approvalName:source.approvalName,approvedAt:source.approvedAt,candidateName:values.candidateName??'',positionTitle:values.positionTitle??'',values:validateOfferValues(values)};
}
function sourceDepartment(source:ApprovedOfferSource,widgets:FeishuOfferWidgetMap):string{
 const department=offerDepartmentValue(source.fields.find(field=>field.id===widgets.department));
 if(department===null)throw new DomainError({code:'OFFER_DEPARTMENT_INVALID',status:400,publicMessage:'录用审批的入职部门须为一个有效部门，请检查审批内容。',reasonCode:'offer_department_invalid'});
 return department;
}
export async function searchStandaloneOfferSources(db:D1Database,scope:TenantScope,query:string,configured?:StandaloneOfferDependencies):Promise<OfferSourceMatches>{
 if(typeof query!=='string'||!query.trim()||query.length>100)throw expectedHttpError('invalid_request');
 const authorization=await recruitmentAuthorizationSnapshot(db,scope);await permission(db,scope);
 const result=await (configured??defaults(db)).search(scope,query.trim());
 await permission(db,scope);
 if(await recruitmentAuthorizationSnapshot(db,scope)!==authorization)throw conflict();
 return result;
}
export async function startStandaloneOffer(db:D1Database,scope:TenantScope,instanceCode:string,configured?:StandaloneOfferDependencies){
 if(typeof instanceCode!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(instanceCode)||/^\d+$/.test(instanceCode))throw expectedHttpError('invalid_request');
 const authorization=await recruitmentAuthorizationSnapshot(db,scope);await permission(db,scope);
 const source=await (configured??defaults(db)).source(scope,instanceCode);
 if(source.groupId!==scope.accountGroupId||source.status!=='APPROVED'||source.instanceCode!==instanceCode||!source.tenantKey||!source.appId||!source.approvalCode||!source.sourceHash)throw conflict();
 const widgets=await resolveFeishuOfferWidgetMap(db,scope.accountGroupId);
 const byId=new Map(source.fields.map(f=>[f.id,f.value])),name=byId.get(widgets.candidateName),phone=normalizeOfferPhone(byId.get(widgets.candidatePhone)),title=byId.get(widgets.positionTitle),department=sourceDepartment(source,widgets);
 if(typeof name!=='string'||!name.trim()||name.length>100||!phone||typeof title!=='string'||!title.trim()||title.length>240||typeof department!=='string'||department.length>240)throw conflict();
 const unit=await sourceUnit(db,scope,department);
 const binding=await standaloneOfferBinding(source),key=binding.key,applicationId=`ASO-${key}`,defaultCandidateId=`CSO-${key}`,requisitionId=`RSO-${key}`,legacy=`standalone-offer:${key}`;
 const offerSource=sourceItem(source,widgets);
 const result=(candidateId:string)=>({applicationId,candidateId,reusedCandidate:candidateId!==defaultCandidateId,source:offerSource});
 const profile=(candidateId:string)=>JSON.stringify({standaloneOffer:candidateId===defaultCandidateId?binding:{...binding,reusedCandidateId:candidateId}});
 const existing=await db.prepare(`SELECT a.deleted_at,a.source,a.candidate_id,a.requisition_id,r.job_profile_payload,r.deleted_at AS req_deleted,c.deleted_at AS candidate_deleted FROM recruitment_applications a
 JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id WHERE a.account_group_id=? AND a.id=?`).bind(scope.accountGroupId,applicationId).first<Record<string,string>>();
 if(existing){
  if(existing.deleted_at||existing.req_deleted||existing.candidate_deleted||existing.source!=='standalone_offer'||existing.requisition_id!==requisitionId||existing.job_profile_payload!==profile(existing.candidate_id))throw conflict();
  if(!await canExecuteApplication(db,actor(scope),applicationId))throw expectedHttpError('access_denied');
  await assertTalentContactAllowed(db,scope,{candidateId:existing.candidate_id,phone});
  if(await recruitmentAuthorizationSnapshot(db,scope)!==authorization)throw conflict();return result(existing.candidate_id);
 }
 const matching = `SELECT c.id,c.owner_username,c.version FROM recruitment_candidate_identity_keys k JOIN recruitment_candidates c ON c.account_group_id=k.account_group_id AND c.id=k.candidate_id WHERE k.account_group_id=? AND k.key_type='phone' AND k.key_value=? AND c.status='active' AND c.deleted_at='' ORDER BY c.id`;
 const phoneKey=personalPhone(phone);
 const {results:matches}=await db.prepare(matching).bind(scope.accountGroupId,phoneKey).all<{id:string;owner_username:string;version:number}>();
 const match=matches.length===1?matches[0]:null;
 let candidateId=defaultCandidateId;
 if(match){
  const access=await scopeFor(db,actor(scope));
  let visible=access.elevated||match.owner_username.toLowerCase()===scope.actorUsername.toLowerCase();
  if(!visible){
   const apps=await db.prepare("SELECT id FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND deleted_at=''").bind(scope.accountGroupId,match.id).all<{id:string}>();
   for(const app of apps.results)if(await canAccessApplication(db,actor(scope),app.id)){visible=true;break;}
  }
  if(visible)candidateId=match.id;
 }
 await assertTalentContactAllowed(db,scope,{candidateId:match?.id,phone});
 const reused=candidateId!==defaultCandidateId,payload=profile(candidateId);
 const time=new Date().toISOString();
 const candidateProfile=JSON.stringify({source:'飞书录用审批 · 独立 OFFER',standaloneOffer:binding});
 const statements=[
  db.prepare(`INSERT OR IGNORE INTO recruitment_requisitions(account_group_id,id,legacy_id,title,business_unit,department,status,headcount,reason,business_reason,job_profile_payload,created_by,created_at,updated_at)
   VALUES(?,?,?,?,?,?,'offer_standalone',0,'独立发起录用通知书','仅承接已通过的飞书录用审批；未创建岗位编制或招聘需求审批',?,?,?,?)`).bind(scope.accountGroupId,requisitionId,legacy,title,unit,department,payload,scope.actorUsername,time,time),
  ...(reused?[]:[db.prepare(`INSERT OR IGNORE INTO recruitment_candidates(account_group_id,id,legacy_id,owner_username,name,phone,current_title,profile_payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,candidateId,legacy,scope.actorUsername,name,phone,title,candidateProfile,time,time)]),
  db.prepare(`INSERT OR IGNORE INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,source,recruiter_username,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'new','standalone_offer',?,?,?,?)`).bind(scope.accountGroupId,applicationId,legacy,candidateId,requisitionId,scope.actorUsername,scope.actorUsername,time,time),
  tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id
   WHERE a.account_group_id=? AND a.id=? AND a.legacy_id=? AND (? OR c.legacy_id=a.legacy_id) AND r.legacy_id=a.legacy_id AND a.source='standalone_offer' AND a.candidate_id=? AND a.requisition_id=? AND a.deleted_at='' AND r.deleted_at='' AND c.deleted_at='' AND (? OR (c.name=? AND c.phone=?)) AND r.job_profile_payload=? AND r.status='offer_standalone' AND r.headcount=0 AND r.approved_at='' AND r.approved_by='' AND a.created_by=? AND a.recruiter_username=a.created_by AND (? OR c.owner_username=a.created_by) AND r.created_by=a.created_by)`,scope.accountGroupId,applicationId,legacy,Number(reused),candidateId,requisitionId,Number(reused),name,phone,payload,scope.actorUsername,Number(reused)),
  db.prepare(`INSERT OR IGNORE INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,'start_standalone_offer','application',?,'{}',?,?,?)`).bind(scope.accountGroupId,`RSO-AUDIT-${key}`,scope.actorUsername,applicationId,JSON.stringify({applicationId,candidateId,requisitionId,reusedCandidate:reused,stage:'new'}),JSON.stringify(binding),time),
  tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_audit_events WHERE account_group_id=? AND id=? AND action='start_standalone_offer' AND entity_id=? AND metadata=?)",scope.accountGroupId,`RSO-AUDIT-${key}`,applicationId,JSON.stringify(binding)),
  ...(reused?[]:await refreshCandidateIdentityKeys(db,scope.accountGroupId,{id:candidateId,name,phone,email:'',profile_payload:candidateProfile},time)),
 ];
 const checks=[recruitmentAuthorizationCheck(db,scope,authorization),
  talentContactAllowedCheck(db,scope,{candidateId:match?.id,phone}),
  tenantTransactionCheck(db,`(SELECT json_group_array(json_array(id,version)) FROM (${matching}) WHERE id<>?)=?`,scope.accountGroupId,phoneKey,defaultCandidateId,JSON.stringify(matches.filter(row=>row.id!==defaultCandidateId).map(row=>[row.id,row.version]))),
  // 并发写入可能抢先创建记录，忽略插入时须保留原有分配。
  tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND created_by<>?)',scope.accountGroupId,applicationId,scope.actorUsername),
 ];
 await runTenantTransaction(db,scope,statements,{checks});
 if(!await canExecuteApplication(db,actor(scope),applicationId))throw expectedHttpError('access_denied');
 return result(candidateId);
}
