import {expectedHttpError} from '../lib/server/httpErrors';
import {decodeStakeholderCursor,encodeStakeholderCursor,parseCreateStakeholderContactInput,parseStakeholderPageInput} from '../lib/projects/stakeholders/contracts';
import type {StakeholderContact,StakeholderContactsResponse} from '../lib/projects/stakeholders/types';
import {runTenantTransaction} from './tenantTransactions';
import {
  canReadStakeholderPrivateDetails,requireStakeholderManagement,requireStakeholderProject,
  resolveStakeholderManagementScope,stakeholderLinkedAccountPredicate,stakeholderPredicateCheck,
  stakeholderProjectPredicate,stakeholderRowPredicate,stakeholderScope,type StakeholderActor,
} from './projectStakeholderAccess';

type StakeholderRow={id:string;member_user_id:string;power:number;support:number;positioned:number;revision:number};
type ContactRow={id:string;stakeholder_id:string;contact_date:string;method:string;summary:string;reaction:string;post_power:number|null;post_support:number|null;details_visibility:'managers'|'project';actor_username:string;created_at:string};
type RequestRow={input_digest:string;result_json:string};
async function digest(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(item=>item.toString(16).padStart(2,'0')).join('');}
function dto(row:ContactRow):StakeholderContact{return {id:row.id,stakeholderId:row.stakeholder_id,contactDate:row.contact_date,method:row.method,summary:row.summary,reaction:row.reaction,power:row.post_power,support:row.post_support,detailsVisibility:row.details_visibility,actor:row.actor_username,createdAt:row.created_at};}
async function requestFor(db:D1Database,group:string,actor:string,key:string){return db.prepare("SELECT input_digest,result_json FROM project_stakeholder_requests WHERE account_group_id=? AND actor_id=? AND action='contact' AND request_key=?").bind(group,actor,key).first<RequestRow>();}
async function replay(db:D1Database,group:string,actor:string,key:string,inputDigest:string){const request=await requestFor(db,group,actor,key);if(!request)return null;if(request.input_digest!==inputDigest)throw expectedHttpError('state_conflict');const result=JSON.parse(request.result_json) as {id?:unknown};if(typeof result.id!=='string')throw expectedHttpError('state_conflict');return result.id;}
async function contactFor(db:D1Database,group:string,projectId:string,stakeholderId:string,id:string){const row=await db.prepare(`SELECT id,stakeholder_id,contact_date,method,summary,reaction,post_power,post_support,details_visibility,actor_username,created_at FROM project_stakeholder_contacts WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND id=?`).bind(group,projectId,stakeholderId,id).first<ContactRow>();if(!row)throw expectedHttpError('resource_not_found');return row;}

export async function listStakeholderContacts(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderContactsResponse>{
  const input=parseStakeholderPageInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderProject(db,scope,input.projectId);
  if(!await db.prepare('SELECT 1 FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=?').bind(scope.accountGroupId,input.projectId,input.stakeholderId).first())throw expectedHttpError('resource_not_found');
  const canReadPrivateDetails=await canReadStakeholderPrivateDetails(db,scope,input.projectId),cursor=input.cursor?decodeStakeholderCursor(input.cursor):null;
  const result=await db.prepare(`SELECT id,stakeholder_id,contact_date,method,summary,reaction,post_power,post_support,details_visibility,actor_username,created_at
    FROM project_stakeholder_contacts WHERE account_group_id=? AND project_id=? AND stakeholder_id=? ${canReadPrivateDetails?'':"AND details_visibility='project'"}
    ${cursor?'AND (created_at<? OR (created_at=? AND id<?))':''} ORDER BY created_at DESC,id DESC LIMIT 51`)
    .bind(scope.accountGroupId,input.projectId,input.stakeholderId,...(cursor?[cursor.createdAt,cursor.createdAt,cursor.id]:[])).all<ContactRow>();
  const rows=result.results.slice(0,50),last=rows.at(-1);return {items:rows.map(dto),nextCursor:result.results.length>50&&last?encodeStakeholderCursor({createdAt:last.created_at,id:last.id}):null};
}

export async function createStakeholderContact(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderContact>{
  const input=parseCreateStakeholderContactInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),replayed=await replay(db,scope.accountGroupId,scope.actorUserId,input.requestKey,inputDigest);
  if(replayed){
    if(!await db.prepare("SELECT 1 FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''").bind(scope.accountGroupId,input.projectId,input.stakeholderId).first())throw expectedHttpError('resource_not_found');
    return dto(await contactFor(db,scope.accountGroupId,input.projectId,input.stakeholderId,replayed));
  }
  const stakeholder=await db.prepare("SELECT id,member_user_id,power,support,positioned,revision FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''")
    .bind(scope.accountGroupId,input.projectId,input.stakeholderId).first<StakeholderRow>();
  if(!stakeholder)throw expectedHttpError('resource_not_found');if(stakeholder.revision!==input.revision)throw expectedHttpError('state_conflict');
  const id=crypto.randomUUID(),now=new Date().toISOString(),nextPower=input.power??stakeholder.power,nextSupport=input.support??stakeholder.support;
  const scoreChanged=input.power!==null&&(nextPower!==stakeholder.power||nextSupport!==stakeholder.support||!stakeholder.positioned);
  const statements:D1PreparedStatement[]=[db.prepare(`UPDATE project_stakeholders SET power=?,support=?,positioned=?,revision=revision+1,updated_at=?
    WHERE account_group_id=? AND project_id=? AND id=? AND revision=? AND deleted_at=''`).bind(nextPower,nextSupport,input.power===null?stakeholder.positioned:1,now,scope.accountGroupId,input.projectId,input.stakeholderId,input.revision),
    db.prepare(`INSERT INTO project_stakeholder_contacts(id,account_group_id,project_id,stakeholder_id,contact_date,method,summary,reaction,post_power,post_support,details_visibility,actor_id,actor_username,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,scope.accountGroupId,input.projectId,input.stakeholderId,input.contactDate,input.method,input.summary,input.reaction,input.power,input.support,input.detailsVisibility,scope.actorUserId,scope.actorUsername,now)];
  if(scoreChanged)statements.push(db.prepare(`INSERT INTO project_stakeholder_score_history(id,account_group_id,project_id,stakeholder_id,before_power,before_support,before_positioned,after_power,after_support,after_positioned,source,actor_id,actor_username,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),scope.accountGroupId,input.projectId,input.stakeholderId,stakeholder.power,stakeholder.support,stakeholder.positioned,nextPower,nextSupport,1,'contact_log',scope.actorUserId,scope.actorUsername,now));
  statements.push(db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .bind(scope.accountGroupId,input.projectId,scope.actorUserId,'contact',input.requestKey,inputDigest,JSON.stringify({id,stakeholderId:input.stakeholderId,revision:input.revision+1}),now));
  const linked=stakeholderLinkedAccountPredicate(scope,stakeholder.member_user_id);
  const checks=[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true)),stakeholderPredicateCheck(db,stakeholderRowPredicate(scope,input.projectId,input.stakeholderId,input.revision)),stakeholderPredicateCheck(db,linked)];
  try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks});}
  catch(error){
    if(!await replay(db,scope.accountGroupId,scope.actorUserId,input.requestKey,inputDigest))throw error;
    const currentScope=await resolveStakeholderManagementScope(db,actor,input.projectId);
    const raced=await replay(db,currentScope.accountGroupId,currentScope.actorUserId,input.requestKey,inputDigest);
    if(!raced)throw expectedHttpError('state_conflict');
    if(!await db.prepare("SELECT 1 FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''").bind(currentScope.accountGroupId,input.projectId,input.stakeholderId).first())throw expectedHttpError('resource_not_found');
    return dto(await contactFor(db,currentScope.accountGroupId,input.projectId,input.stakeholderId,raced));
  }
  return dto(await contactFor(db,scope.accountGroupId,input.projectId,input.stakeholderId,id));
}
