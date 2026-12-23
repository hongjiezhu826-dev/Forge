import { directoryGeneration } from './core/feishuDirectorySql';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {DomainError} from '../lib/server/httpErrors';
import {supplyBotAppId, supplyBotPrincipalPrefix} from './administrationBotEmployees';

export type SupplyDirectoryPerson={id:string;name:string;hr_open_id:string;union_id:string;department_ids_json:string;observed_at:number;staff_status:string};
export type SupplyIdentityGuard={sql:string;bindings:(string|number)[]};
type DirectoryConfig=Pick<FeishuConfig,'appId'|'groupId'|'tenantKey'>;
export type SupplyDirectoryStamp={personId:string;unionId:string;departmentId:string;departmentName:string;departmentCandidates:string[];departmentAmbiguous:boolean};
export const directoryFresh=`s.hr_app=? AND s.web_app=? AND s.tenant_key=? AND s.staff_observed_at=s.observed_at AND s.observed_at BETWEEN unixepoch()-2*3600 AND unixepoch()+60`;
function failure(code:string,message:string,status:number):never{throw new DomainError({code,status,publicMessage:message,reasonCode:code.toLowerCase()});}

/** Repeated within the stock transaction and immediately before a result is delivered. */
export function supplyDirectoryGuard(config:DirectoryConfig,openId:string,unionId:string,personId=''):SupplyIdentityGuard{
 return {sql:`EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)
 AND EXISTS(SELECT 1 FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
  WHERE p.account_group_id=? AND ${directoryFresh} AND p.hr_open_id=? AND p.union_id=? AND p.union_id<>''
  AND (?='' OR p.id=?) AND p.staff_status NOT IN ('blocked','review')
  AND NOT EXISTS(SELECT 1 FROM administration_supply_identities a WHERE a.account_group_id=p.account_group_id
    AND (a.requester_id=? OR a.union_id=p.union_id OR a.person_id=p.id)
    AND (a.requester_id<>? OR a.person_id<>p.id OR a.union_id<>p.union_id OR a.hr_app<>p.hr_app OR a.tenant_key<>p.tenant_key)))`,
 bindings:[config.groupId,config.groupId,config.groupId,supplyBotAppId(),config.appId,config.tenantKey,openId,unionId,personId,personId,
  supplyBotPrincipalPrefix()+openId,supplyBotPrincipalPrefix()+openId]};
}

export async function requireSupplyDirectoryIdentity(db:D1Database,config:FeishuConfig,openId:string,unionId:string,personId=''){
 if(!/^ou_[A-Za-z0-9_-]{1,128}$/.test(openId)||!/^on_[A-Za-z0-9_-]{1,128}$/.test(unionId)||config.appId===supplyBotAppId())
  failure('HR_SUPPLIES_IDENTITY_CONFLICT','飞书身份不一致，请联系管理员核对。',409);
 const state=await db.prepare(`SELECT 1 FROM probation_org_state s WHERE s.account_group_id=? AND ${directoryFresh}`)
  .bind(config.groupId,supplyBotAppId(),config.appId,config.tenantKey).first();
 if(!state)failure('HR_SUPPLIES_DIRECTORY_STALE','企业通讯录同步暂未就绪，请稍后重试。',503);
 const person=await db.prepare(`SELECT p.id,p.name,p.hr_open_id,p.union_id,p.department_ids_json,p.observed_at,p.staff_status
  FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration} WHERE p.account_group_id=? AND p.hr_open_id=?`)
  .bind(config.groupId,openId).first<SupplyDirectoryPerson>();
 if(!person)failure('HR_SUPPLIES_MEMBER_UNAVAILABLE','尚未在当前企业通讯录中核验到本人，请联系管理员。',403);
 if(person.union_id!==unionId||personId&&person.id!==personId)failure('HR_SUPPLIES_IDENTITY_CONFLICT','飞书身份与现有记录不一致，请联系管理员核对。',409);
 if(person.staff_status==='blocked'||person.staff_status==='review')failure('HR_SUPPLIES_EMPLOYMENT_REVIEW','员工状态记录需要核对，请联系 HR。',403);
 const guard=supplyDirectoryGuard(config,openId,unionId,person.id);
 if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())failure('HR_SUPPLIES_IDENTITY_CONFLICT','领用身份记录发生变化，请联系管理员核对。',409);
 return {person,guard};
}

export function supplyIdentityEnrollment(db:D1Database,config:FeishuConfig,person:SupplyDirectoryPerson){
 return db.prepare(`INSERT INTO administration_supply_identities(account_group_id,requester_id,person_id,union_id,hr_app,tenant_key,created_at)
  VALUES(?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT DO NOTHING`).bind(config.groupId,supplyBotPrincipalPrefix()+person.hr_open_id,person.id,person.union_id,supplyBotAppId(),config.tenantKey);
}

type Department={id:string;parent_id:string;name:string;observed_at:number};
type Organization={id:string;kind:string;label:string;center_id:string};
const orgSnapshot=`SELECT COALESCE(json_group_array(json_array(id,kind,label,center_id)),'[]') AS snapshot FROM
 (SELECT id,kind,label,center_id FROM forge_organization_options WHERE account_group_id=? AND status='active' AND kind IN ('center','department') ORDER BY id)`;

export async function readSupplyDepartmentContext(db:D1Database,group:string,observedAt:number){
 const rows=(await db.prepare('SELECT id,parent_id,name,observed_at FROM probation_org_departments WHERE account_group_id=? AND observed_at=? ORDER BY id')
  .bind(group,observedAt).all<Department>()).results;
 const raw=await db.prepare(orgSnapshot).bind(group).first<string>('snapshot')??'[]';
 return {group,observedAt,rows,raw};
}
/** Map the complete ancestry, never the first ID in an unordered membership list. */
export async function supplyDirectoryDepartment(db:D1Database,group:string,person:SupplyDirectoryPerson,context?:Awaited<ReturnType<typeof readSupplyDepartmentContext>>){
 const {rows,raw}=context?.group===group&&context.observedAt===person.observed_at?context:await readSupplyDepartmentContext(db,group,person.observed_at);
 const byId=new Map(rows.map(r=>[r.id,r])),members=JSON.parse(person.department_ids_json) as string[];
 const ancestors=(id:string)=>{const found:Department[]=[];const visited=new Set<string>();let row=byId.get(id);
  while(row&&!visited.has(row.id)){found.push(row);visited.add(row.id);row=byId.get(row.parent_id);}return found;};
 const leaves=members.filter(id=>byId.has(id)&&!members.some(other=>other!==id&&ancestors(other).some(r=>r.id===id)));
 const organizations=(JSON.parse(raw??'[]') as [string,string,string,string][]).map(([id,kind,label,center_id])=>({id,kind,label,center_id} as Organization));
 const candidates=new Map<string,string>(),unresolved:string[]=[];
 for(const id of leaves){
  const chain=ancestors(id),possible=new Map<string,string>();let matched=false;
  for(let index=0;index<chain.length;index++){
   const node=chain[index],labels=new Set(chain.slice(index+1).map(d=>d.name));
   const departments=organizations.filter(d=>d.kind==='department'&&d.label===node.name);
   for(const d of departments)possible.set(d.id,d.label);
   const matches=departments.filter(d=>organizations.some(c=>c.kind==='center'&&c.id===d.center_id&&labels.has(c.label)));
   if(matches.length===1){candidates.set(matches[0].id,matches[0].label);matched=true;break;}
   if(matches.length>1){for(const d of matches)candidates.set(d.id,d.label);unresolved.push(id);matched=true;break;}
  }
  if(!matched&&possible.size){for(const [key,name] of possible)candidates.set(key,name);unresolved.push(id);}
  else if(!matched)candidates.set('feishu-dept:'+id,chain[0].name);
 }
 const incomplete=leaves.length===0||members.some(id=>!byId.has(id));
 const ambiguous=incomplete||unresolved.length>0||candidates.size!==1;
 const chosen=!ambiguous?[...candidates.entries()][0]:undefined;
 // Reject a snapshot/organization change rather than charging the wrong department.
 const guard:SupplyIdentityGuard={sql:`EXISTS(SELECT 1 FROM probation_org_people WHERE account_group_id=? AND id=? AND observed_at=? AND department_ids_json=?)
  AND (${orgSnapshot})=? AND (SELECT COALESCE(json_group_array(json_array(id,parent_id,name,observed_at)),'[]') FROM
   (SELECT id,parent_id,name,observed_at FROM probation_org_departments WHERE account_group_id=? AND observed_at=? ORDER BY id))=?`,
  bindings:[group,person.id,person.observed_at,person.department_ids_json,group,raw??'[]',group,person.observed_at,JSON.stringify(rows.map(r=>[r.id,r.parent_id,r.name,r.observed_at]))]};
 return {stamp:{personId:person.id,unionId:person.union_id,departmentId:chosen?.[0]??'',departmentName:chosen?.[1]??'',departmentCandidates:incomplete?[]:[...candidates.keys()],departmentAmbiguous:ambiguous} as SupplyDirectoryStamp,guard};
}
