import { directoryGeneration, freshDirectoryGeneration } from '../core/feishuDirectorySql';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import { feishuDirectoryIdentity, feishuPersonIdPatterns, type FeishuConfig } from '../../lib/server/feishuClient';
import { tenantTransactionCheck } from '../tenantTransactions';

import type { RecommendationDepartment } from '../../lib/recruitment/recommendationTypes';

export type Recipient = {userId:string;username:string;displayName:string;bindingId:string;openId:string;unionId?:string;directoryId?:string;rosterAddress?:boolean};
type Person = {id:string; name:string; hr_app:string; web_app:string; hr_open_id:string; union_id:string; tenant_user_id:string; department_ids_json:string; witness:string};
export type DeliveryAddress = {account_group_id:string;id:string;app_id:string;tenant_key:string;directory_person_id:string;recipient_open_id:string;recipient_union_id:string;user_id:string;binding_id:string};

const fresh = `${freshDirectoryGeneration} AND s.staff_observed_at=s.observed_at`;
const directoryFrom = `FROM probation_org_people p JOIN probation_org_state s
 ON ${directoryGeneration}
 JOIN account_groups g ON g.id=p.account_group_id AND g.status='active'
 WHERE ${fresh} AND p.staff_status NOT IN ('blocked','review')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id)`;
// The roster sync verifies both applications' identities. Reuse only a current, unambiguous pair.
const rosterAddress = `(SELECT r.web_open_id FROM probation_roster_candidates r
 WHERE r.account_group_id=p.account_group_id AND r.web_app=p.web_app AND r.hr_app=p.hr_app AND r.tenant_key=p.tenant_key
 AND r.hr_open_id=p.hr_open_id AND p.union_id<>'' AND r.union_id=p.union_id AND r.web_open_id<>'' AND r.conflict=0
 AND r.observed_at BETWEEN (unixepoch()-36*3600)*1000 AND (unixepoch()+60)*1000
 AND NOT EXISTS(SELECT 1 FROM probation_roster_candidates other
  WHERE (other.account_group_id<>r.account_group_id OR other.source_id<>r.source_id) AND other.tenant_key=r.tenant_key
  AND ((other.web_app=r.web_app AND other.web_open_id=r.web_open_id)
   OR (other.hr_app=r.hr_app AND (other.hr_open_id=r.hr_open_id OR other.union_id=r.union_id)))))`;
const personBinding = `(b.app_id=p.hr_app AND b.open_id=p.hr_open_id
 OR b.app_id=p.web_app AND b.open_id=${rosterAddress}
 OR b.app_id IN(p.hr_app,p.web_app) AND b.verified_binding_id=b.id AND
 ((p.union_id<>'' AND b.verified_union_id=p.union_id) OR (p.tenant_user_id<>'' AND b.verified_user_id=p.tenant_user_id)))`;

const availableBinding = `b.enabled=1 AND EXISTS(SELECT 1 FROM forge_users u WHERE u.id=b.user_id AND u.status='active'
 AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=u.id
 AND m.account_group_id=b.account_group_id AND m.status='active' AND m.role<>'visitor'))
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`;

// A confirmed employee can receive a new recommendation after a former site account was removed.
// Capture that retirement in new deliveries so a later account removal still invalidates earlier grants.
const retiredSiteBinding = `p.staff_status='employed' AND b.account_group_id=p.account_group_id
 AND b.tenant_key=p.tenant_key AND b.enabled=1 AND b.verified_binding_id=b.id
 AND b.verified_union_id=p.union_id AND p.union_id<>''
 AND EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
 WHERE u.id=b.user_id AND u.status='deleted' AND m.account_group_id=p.account_group_id AND m.status='removed')`;
const retiredIds = `(SELECT group_concat(id,',') FROM
 (SELECT b.id FROM feishu_bindings b WHERE ${retiredSiteBinding} ORDER BY b.id))`;
const witness = `CASE WHEN ${retiredIds} IS NULL THEN json_array(p.hr_app,p.hr_open_id,p.union_id,p.tenant_user_id)
 ELSE json_array(p.hr_app,p.hr_open_id,p.union_id,p.tenant_user_id,${retiredIds}) END`;

// Reuse the certified app-local open ID at dispatch. An HR app open ID cannot address a message from the web app.
export function directoryDeliveryGuard(alias:string) {
 // Keep the identity and binding expressions below workerd D1's expression-depth limit.
 return `EXISTS(WITH person AS MATERIALIZED (
 SELECT p.*, ${witness} AS identity_witness, ${rosterAddress} AS roster_open_id
 ${directoryFrom} AND p.account_group_id=${alias}.account_group_id AND p.id=${alias}.directory_person_id
 ), bindings AS MATERIALIZED (
 SELECT b.*, (${availableBinding}) AS available FROM feishu_bindings b
 WHERE b.tenant_key=${alias}.tenant_key
 ) SELECT 1 FROM person p WHERE p.account_group_id=${alias}.account_group_id
 AND p.id=${alias}.directory_person_id AND p.web_app=${alias}.app_id AND p.tenant_key=${alias}.tenant_key
 AND ${alias}.user_id='feishu:'||p.id AND ${alias}.binding_id=p.identity_witness AND (${alias}.recipient_open_id<>'' OR (p.union_id<>'' AND p.union_id=${alias}.recipient_union_id))
 AND NOT EXISTS(SELECT 1 FROM bindings b WHERE b.tenant_key=p.tenant_key
 AND (${personBinding.replace(rosterAddress, "p.roster_open_id")} OR (b.app_id=p.web_app AND b.open_id=${alias}.recipient_open_id))
 AND (b.account_group_id<>p.account_group_id OR (NOT b.available AND NOT (${retiredSiteBinding}))
 OR (b.app_id=p.web_app AND ${alias}.recipient_open_id<>'' AND b.open_id<>${alias}.recipient_open_id)
 OR (b.verified_binding_id=b.id AND ((p.union_id<>'' AND b.verified_union_id NOT IN ('',p.union_id))
 OR (p.tenant_user_id<>'' AND b.verified_user_id NOT IN ('',p.tenant_user_id)))))))`;
}

const directoryRows = `SELECT p.id,p.name,p.hr_app,p.web_app,p.hr_open_id,p.union_id,p.tenant_user_id,p.department_ids_json,${witness} AS witness
 ${directoryFrom} AND p.account_group_id=? AND p.web_app=? AND p.tenant_key=?
 AND NOT EXISTS(SELECT 1 FROM feishu_bindings b WHERE b.tenant_key=p.tenant_key AND ${personBinding}
 AND NOT (${retiredSiteBinding})
 AND (b.app_id=p.web_app OR b.account_group_id<>p.account_group_id OR NOT (${availableBinding})))`;

const directoryDepartmentsSql = `SELECT d.id,d.parent_id AS parentId,d.name,d.sort_order AS sortOrder
 FROM probation_org_departments d JOIN probation_org_state s
 ON s.account_group_id=d.account_group_id AND s.observed_at=d.observed_at
 JOIN account_groups g ON g.id=d.account_group_id AND g.status='active'
 WHERE s.account_group_id=? AND s.web_app=? AND s.tenant_key=? AND ${fresh}
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=d.account_group_id)
 ORDER BY d.sort_order,d.name,d.id`;

const boundDepartmentRows = `SELECT b.user_id AS userId,p.department_ids_json AS departmentIdsJson
 FROM feishu_bindings b
 JOIN probation_org_people p ON p.account_group_id=b.account_group_id AND p.web_app=b.app_id AND p.tenant_key=b.tenant_key
 JOIN probation_org_state s ON ${directoryGeneration}
 JOIN account_groups g ON g.id=b.account_group_id AND g.status='active'
 WHERE b.account_group_id=? AND b.enabled=1 AND b.app_id=? AND b.tenant_key=?
 AND ${fresh} AND p.staff_status NOT IN ('blocked','review')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)
 AND ${personBinding}`;

function parseDepartmentIds(raw:string|null|undefined):string[] {
 if(!raw) return [];
 try {
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed)) return [];
  return [...new Set(parsed.filter((item):item is string=>typeof item==='string'&&item.trim().length>0))];
 } catch {
  return [];
 }
}

export const directoryBlockForBound = `NOT EXISTS(SELECT 1 FROM probation_org_people p JOIN probation_org_state s
 ON ${directoryGeneration}
 WHERE p.account_group_id=b.account_group_id AND p.web_app=b.app_id AND p.tenant_key=b.tenant_key
 AND p.staff_status IN ('blocked','review') AND ${personBinding})`;

export async function boundRecipientDepartments(db:D1Database,config:FeishuConfig):Promise<Map<string,string[]>> {
 const rows=(await db.prepare(boundDepartmentRows).bind(config.groupId,config.appId,config.tenantKey).all<{userId:string;departmentIdsJson:string}>()).results;
 const result=new Map<string,string[]>();
 for(const row of rows) {
  const ids=parseDepartmentIds(row.departmentIdsJson);
  if(!ids.length) continue;
  const existing=result.get(row.userId);
  result.set(row.userId,existing ? [...new Set([...existing,...ids])] : ids);
 }
 return result;
}

export async function directoryChoices(db:D1Database,config:FeishuConfig) {
 const keys=[config.groupId,config.appId,config.tenantKey];
 const [state,rows,departments]=await Promise.all([
  db.prepare(`SELECT 1 FROM probation_org_state s WHERE s.account_group_id=? AND s.web_app=? AND s.tenant_key=? AND ${fresh}`).bind(...keys).first(),
  db.prepare(directoryRows).bind(...keys).all<Person>(),
  db.prepare(directoryDepartmentsSql).bind(...keys).all<RecommendationDepartment>(),
 ]);
 return {
  directoryReady:!!state,
  departments:departments.results,
  recipients:rows.results.map(p=>{
   const departmentIds=parseDepartmentIds(p.department_ids_json);
   return {userId:'feishu:'+p.id,username:p.tenant_user_id,displayName:p.name,...(departmentIds.length?{departmentIds}:{})};
  }),
 };
}

export async function resolveDirectoryRecipient(db:D1Database,config:FeishuConfig,ref:string,lookup:typeof feishuDirectoryIdentity):Promise<Recipient> {
 const p=await db.prepare(directoryRows+' AND p.id=?').bind(config.groupId,config.appId,config.tenantKey,ref.slice(7)).first<Person>();
 if(!p) throw expectedHttpError('state_conflict');
 const cached=p.hr_app===config.appId?null:await db.prepare(`SELECT ${rosterAddress} AS address
  FROM probation_org_people p WHERE p.account_group_id=? AND p.id=?`).bind(config.groupId,p.id).first<string>('address');
 let openId=p.hr_app===config.appId?p.hr_open_id:cached??'';
 const unionId=!openId && feishuPersonIdPatterns.union_id.test(p.union_id) ? p.union_id : '';
 if(!openId && !unionId){
  const key=p.union_id?{type:'union_id' as const,id:p.union_id}:{type:'user_id' as const,id:p.tenant_user_id};
  const profile=await lookup(config,key);
  if (!profile || (p.union_id && profile.unionId && profile.unionId!==p.union_id)
    || (p.tenant_user_id && profile.userId && profile.userId!==p.tenant_user_id)) {
   throw new DomainError({code:'RECOMMENDATION_CONTACT_UNAVAILABLE',status:409,publicMessage:'飞书未能确认这位同事的收件账号，请核对通讯录同步和应用可见范围。',reasonCode:'recommendation_contact_unavailable'});
  }
  openId=profile.openId;
 }
 if(!unionId&&!feishuPersonIdPatterns.open_id.test(openId))throw expectedHttpError('state_conflict');
 return {userId:ref,username:p.tenant_user_id,displayName:p.name,bindingId:p.witness,openId,unionId,directoryId:p.id,rosterAddress:!!cached};
}

export function directoryTargetCheck(db:D1Database,config:FeishuConfig,target:Recipient){
 const addressCheck=target.rosterAddress?` AND EXISTS(SELECT 1 FROM probation_org_people p WHERE p.account_group_id=d.account_group_id
  AND p.id=d.directory_person_id AND ${rosterAddress}=d.recipient_open_id)`:'';
 return tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (SELECT ? AS account_group_id,? AS app_id,? AS tenant_key,
 ? AS directory_person_id,? AS user_id,? AS binding_id,? AS recipient_open_id,? AS recipient_union_id) d WHERE ${directoryDeliveryGuard('d')}${addressCheck})`,
 config.groupId,config.appId,config.tenantKey,target.directoryId,target.userId,target.bindingId,target.openId,target.unionId??'');
}

export const directoryAccountBinding = `b.account_group_id=d.account_group_id AND b.app_id=d.app_id AND b.tenant_key=d.tenant_key AND b.enabled=1
 AND ((d.recipient_open_id<>'' AND b.open_id=d.recipient_open_id) OR (d.recipient_open_id='' AND d.recipient_union_id<>''
 AND b.verified_binding_id=b.id AND b.verified_union_id=d.recipient_union_id))`;

export function messageAddress(target:{openId:string;unionId?:string}):{openId:string;recipient?:never}|{recipient:{type:'union_id';id:string};openId?:never} {
 return target.unionId ? {recipient:{type:'union_id',id:target.unionId}} : {openId:target.openId};
}

export async function directoryGrant(db:D1Database,group:string,actorId:string,recommendationId:string){
 return db.prepare(`SELECT d.user_id FROM recruitment_recommendation_deliveries d JOIN feishu_bindings b
 ON ${directoryAccountBinding}
 WHERE d.account_group_id=? AND b.user_id=? AND b.enabled=1 AND d.recommendation_id=? AND d.directory_person_id<>'' AND ${directoryDeliveryGuard('d')}`)
 .bind(group,actorId,recommendationId).first<string>('user_id');
}

