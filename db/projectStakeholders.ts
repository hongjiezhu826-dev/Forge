import {expectedHttpError} from '../lib/server/httpErrors';
import {
  decodeStakeholderCursor,encodeStakeholderCursor,parseCreateStakeholderInput,parseDeleteStakeholderHistoryInput,parseDeleteStakeholderInput,
  parseStakeholderPageInput,parseUpdateStakeholderInput,parseUpdateStakeholderSettingsInput,
} from '../lib/projects/stakeholders/contracts';
import type {
  ProjectStakeholder,StakeholderHistoryItem,StakeholderHistoryResponse,StakeholderListResponse,StakeholderSettings,
} from '../lib/projects/stakeholders/types';
import {findTenantContact,tenantContactCheck,type TenantContact} from './tenantDirectory';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {
  canManageStakeholders,canReadStakeholderPrivateDetails,requireStakeholderManagement,requireStakeholderProject,
  resolveStakeholderManagementScope,stakeholderLinkedAccountPredicate,stakeholderPredicateCheck,
  stakeholderProjectPredicate,stakeholderScope,type StakeholderActor,
} from './projectStakeholderAccess';

type StakeholderRow={
  id:string;project_id:string;name:string;org_role:string;member_user_id:string;member_username:string|null;
  power:number;support:number;positioned:number;concern:string;details_visibility:'managers'|'project';revision:number;
  created_at:string;updated_at:string;deleted_at:string;
};
type SettingsRow={project_id:string;threshold_days:number;revision:number;updated_at:string};
type RequestRow={input_digest:string;result_json:string};
type HistoryRow={id:string;stakeholder_id:string;before_power:number;before_support:number;before_positioned:number;after_power:number;after_support:number;after_positioned:number;source:'manual'|'contact_log'|'ai_suggest';actor_username:string;created_at:string};

const stakeholderSelect=`SELECT s.*,
  CASE WHEN u.status='active' AND (u.platform_role='platform_owner' OR gm.user_id IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
    THEN u.username ELSE NULL END AS member_username
  FROM project_stakeholders s LEFT JOIN forge_users u ON u.id=s.member_user_id
  LEFT JOIN account_group_memberships gm ON gm.user_id=u.id AND gm.account_group_id=s.account_group_id AND gm.status='active'`;

async function digest(value:unknown){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map(item=>item.toString(16).padStart(2,'0')).join('');
}
function dto(row:StakeholderRow,canReadPrivateDetails:boolean):ProjectStakeholder{
  return {id:row.id,projectId:row.project_id,name:row.name,orgRole:row.org_role,memberUsername:row.member_username,
    power:row.power,support:row.support,positioned:Boolean(row.positioned),concern:canReadPrivateDetails||row.details_visibility==='project'?row.concern:'',
    detailsVisibility:row.details_visibility,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at};
}
function historyDto(row:HistoryRow):StakeholderHistoryItem{
  return {id:row.id,stakeholderId:row.stakeholder_id,before:{power:row.before_power,support:row.before_support,positioned:Boolean(row.before_positioned)},
    after:{power:row.after_power,support:row.after_support,positioned:Boolean(row.after_positioned)},source:row.source,actor:row.actor_username,createdAt:row.created_at};
}
async function rowFor(db:D1Database,accountGroupId:string,projectId:string,id:string,active=true){
  const row=await db.prepare(`${stakeholderSelect} WHERE s.account_group_id=? AND s.project_id=? AND s.id=? ${active?"AND s.deleted_at=''":''}`)
    .bind(accountGroupId,projectId,id).first<StakeholderRow>();
  if(!row)throw expectedHttpError('resource_not_found');return row;
}
async function requestFor(db:D1Database,accountGroupId:string,actorId:string,action:string,key:string){
  return db.prepare(`SELECT input_digest,result_json FROM project_stakeholder_requests
    WHERE account_group_id=? AND actor_id=? AND action=? AND request_key=?`).bind(accountGroupId,actorId,action,key).first<RequestRow>();
}
async function replayId(db:D1Database,accountGroupId:string,actorId:string,action:string,key:string,inputDigest:string){
  const request=await requestFor(db,accountGroupId,actorId,action,key);if(!request)return null;
  if(request.input_digest!==inputDigest)throw expectedHttpError('state_conflict');
  const result=JSON.parse(request.result_json) as {id?:unknown,revision?:unknown};
  if(typeof result.id!=='string')throw expectedHttpError('state_conflict');return result as {id:string;revision?:number};
}
async function currentReplay(db:D1Database,actor:StakeholderActor,projectId:string,action:string,key:string,inputDigest:string){
  const scope=await resolveStakeholderManagementScope(db,actor,projectId);
  const replayed=await replayId(db,scope.accountGroupId,scope.actorUserId,action,key,inputDigest);
  if(!replayed)throw expectedHttpError('state_conflict');
  return {scope,replayed};
}
async function deletedRowFor(db:D1Database,accountGroupId:string,projectId:string,id:string){
  const row=await rowFor(db,accountGroupId,projectId,id,false);
  if(!row.deleted_at)throw expectedHttpError('state_conflict');
  return row;
}
async function linkedContact(db:D1Database,scope:Awaited<ReturnType<typeof stakeholderScope>>,username:string|null):Promise<TenantContact|null>{
  if(!username)return null;const contact=await findTenantContact(db,scope,username);if(!contact)throw expectedHttpError('invalid_request');return contact;
}
function settingsDto(row:SettingsRow|undefined,projectId:string):StakeholderSettings{
  return row?{projectId:row.project_id,thresholdDays:row.threshold_days,revision:row.revision,updatedAt:row.updated_at}
    :{projectId,thresholdDays:14,revision:1,updatedAt:''};
}

export async function listStakeholders(db:D1Database,actor:StakeholderActor,projectId:string):Promise<StakeholderListResponse>{
  const scope=await stakeholderScope(db,actor);if(typeof projectId!=='string'||!projectId.trim()||projectId.length>160)throw expectedHttpError('invalid_request');
  await requireStakeholderProject(db,scope,projectId);
  const [canReadPrivateDetails,canManage]=await Promise.all([
    canReadStakeholderPrivateDetails(db,scope,projectId),canManageStakeholders(db,scope,projectId),
  ]);
  const [rows,settings]=await Promise.all([
    db.prepare(`${stakeholderSelect} WHERE s.account_group_id=? AND s.project_id=? AND s.deleted_at='' ORDER BY lower(s.name),s.id`).bind(scope.accountGroupId,projectId).all<StakeholderRow>(),
    db.prepare('SELECT project_id,threshold_days,revision,updated_at FROM project_stakeholder_settings WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,projectId).first<SettingsRow>(),
  ]);
  return {stakeholders:rows.results.map(row=>dto(row,canReadPrivateDetails)),capabilities:{canManage},settings:settingsDto(settings??undefined,projectId)};
}

export async function createStakeholder(db:D1Database,actor:StakeholderActor,value:unknown):Promise<ProjectStakeholder>{
  const input=parseCreateStakeholderInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),existing=await replayId(db,scope.accountGroupId,scope.actorUserId,'create',input.requestKey,inputDigest);
  if(existing)return dto(await rowFor(db,scope.accountGroupId,input.projectId,existing.id),true);
  const contact=await linkedContact(db,scope,input.memberUsername),id=crypto.randomUUID(),now=new Date().toISOString();
  const statements=[
    db.prepare(`INSERT INTO project_stakeholders(account_group_id,id,project_id,name,org_role,member_user_id,power,support,positioned,concern,details_visibility,revision,created_by,created_at,updated_at,deleted_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,'')`).bind(scope.accountGroupId,id,input.projectId,input.name,input.orgRole,contact?.userId??'',input.power,input.support,input.positioned?1:0,input.concern,input.detailsVisibility,scope.actorUserId,now,now),
    db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,input.projectId,scope.actorUserId,'create',input.requestKey,inputDigest,JSON.stringify({id,revision:1}),now),
  ];
  const checks=[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true)),
    tenantTransactionCheck(db,"(SELECT COUNT(*) FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND deleted_at='')<200",scope.accountGroupId,input.projectId)];
  if(contact)checks.push(tenantContactCheck(db,scope,contact));
  try{await runTenantTransaction(db,scope,statements,{checks});}
  catch(error){
    if(!await replayId(db,scope.accountGroupId,scope.actorUserId,'create',input.requestKey,inputDigest))throw error;
    const current=await currentReplay(db,actor,input.projectId,'create',input.requestKey,inputDigest);
    return dto(await rowFor(db,current.scope.accountGroupId,input.projectId,current.replayed.id),true);
  }
  return dto(await rowFor(db,scope.accountGroupId,input.projectId,id),true);
}

export async function updateStakeholder(db:D1Database,actor:StakeholderActor,value:unknown):Promise<ProjectStakeholder>{
  const input=parseUpdateStakeholderInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),replayed=await replayId(db,scope.accountGroupId,scope.actorUserId,'update',input.requestKey,inputDigest);
  if(replayed)return dto(await rowFor(db,scope.accountGroupId,input.projectId,replayed.id),true);
  const before=await rowFor(db,scope.accountGroupId,input.projectId,input.id);
  if(before.revision!==input.revision){
    if(!await replayId(db,scope.accountGroupId,scope.actorUserId,'update',input.requestKey,inputDigest))throw expectedHttpError('state_conflict');
    const current=await currentReplay(db,actor,input.projectId,'update',input.requestKey,inputDigest);
    return dto(await rowFor(db,current.scope.accountGroupId,input.projectId,current.replayed.id),true);
  }
  const contact=Object.hasOwn(input,'memberUsername')?await linkedContact(db,scope,input.memberUsername??null):null;
  const memberUserId=Object.hasOwn(input,'memberUsername')?(contact?.userId??''):before.member_user_id;
  const power=input.power??before.power,support=input.support??before.support;
  const scoreSupplied=input.power!==undefined||input.support!==undefined;
  const positioned=input.positioned??(scoreSupplied?true:Boolean(before.positioned));
  const scoreChanged=power!==before.power||support!==before.support||positioned!==Boolean(before.positioned);
  const now=new Date().toISOString(),revision=before.revision+1;
  const statements:D1PreparedStatement[]=[db.prepare(`UPDATE project_stakeholders SET name=?,org_role=?,member_user_id=?,power=?,support=?,positioned=?,concern=?,details_visibility=?,revision=revision+1,updated_at=?
    WHERE account_group_id=? AND project_id=? AND id=? AND revision=? AND deleted_at=''`).bind(input.name??before.name,input.orgRole??before.org_role,memberUserId,power,support,positioned?1:0,input.concern??before.concern,input.detailsVisibility??before.details_visibility,now,scope.accountGroupId,input.projectId,input.id,input.revision)];
  if(scoreChanged)statements.push(db.prepare(`INSERT INTO project_stakeholder_score_history(id,account_group_id,project_id,stakeholder_id,before_power,before_support,before_positioned,after_power,after_support,after_positioned,source,actor_id,actor_username,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),scope.accountGroupId,input.projectId,input.id,before.power,before.support,before.positioned,power,support,positioned?1:0,'manual',scope.actorUserId,scope.actorUsername,now));
  statements.push(db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at)
    VALUES(?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,input.projectId,scope.actorUserId,'update',input.requestKey,inputDigest,JSON.stringify({id:input.id,revision}),now));
  const linked=stakeholderLinkedAccountPredicate(scope,memberUserId);
  const checks=[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true)),stakeholderPredicateCheck(db,linked)];
  if(contact)checks.push(tenantContactCheck(db,scope,contact));
  try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks});}
  catch(error){
    if(!await replayId(db,scope.accountGroupId,scope.actorUserId,'update',input.requestKey,inputDigest))throw error;
    const current=await currentReplay(db,actor,input.projectId,'update',input.requestKey,inputDigest);
    return dto(await rowFor(db,current.scope.accountGroupId,input.projectId,current.replayed.id),true);
  }
  return dto(await rowFor(db,scope.accountGroupId,input.projectId,input.id),true);
}

export async function deleteStakeholder(db:D1Database,actor:StakeholderActor,value:unknown){
  const input=parseDeleteStakeholderInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),replayed=await replayId(db,scope.accountGroupId,scope.actorUserId,'delete',input.requestKey,inputDigest);
  if(replayed){const deleted=await deletedRowFor(db,scope.accountGroupId,input.projectId,replayed.id);return {id:replayed.id,projectId:input.projectId,revision:typeof replayed.revision==='number'?replayed.revision:deleted.revision,deleted:true as const};}
  const before=await rowFor(db,scope.accountGroupId,input.projectId,input.id,false);
  if(before.deleted_at||before.revision!==input.revision){
    const concurrent=await replayId(db,scope.accountGroupId,scope.actorUserId,'delete',input.requestKey,inputDigest);
    if(!concurrent){if(before.deleted_at)throw expectedHttpError('resource_not_found');throw expectedHttpError('state_conflict');}
    const current=await currentReplay(db,actor,input.projectId,'delete',input.requestKey,inputDigest);
    const deleted=await deletedRowFor(db,current.scope.accountGroupId,input.projectId,current.replayed.id);
    return {id:current.replayed.id,projectId:input.projectId,revision:typeof current.replayed.revision==='number'?current.replayed.revision:deleted.revision,deleted:true as const};
  }
  const now=new Date().toISOString(),revision=before.revision+1;
  const statements=[db.prepare(`UPDATE project_stakeholders SET deleted_at=?,updated_at=?,revision=revision+1
    WHERE account_group_id=? AND project_id=? AND id=? AND revision=? AND deleted_at=''`).bind(now,now,scope.accountGroupId,input.projectId,input.id,input.revision),
    db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,input.projectId,scope.actorUserId,'delete',input.requestKey,inputDigest,JSON.stringify({id:input.id,revision}),now)];
  try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks:[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true))]});}
  catch(error){
    if(!await replayId(db,scope.accountGroupId,scope.actorUserId,'delete',input.requestKey,inputDigest))throw error;
    const current=await currentReplay(db,actor,input.projectId,'delete',input.requestKey,inputDigest);
    const deleted=await deletedRowFor(db,current.scope.accountGroupId,input.projectId,current.replayed.id);
    return {id:current.replayed.id,projectId:input.projectId,revision:typeof current.replayed.revision==='number'?current.replayed.revision:deleted.revision,deleted:true as const};
  }
  return {id:input.id,projectId:input.projectId,revision,deleted:true as const};
}

/** Removes one recorded score move; the trail the map drew from it disappears with it. */
export async function deleteStakeholderHistory(db:D1Database,actor:StakeholderActor,value:unknown){
  const input=parseDeleteStakeholderHistoryInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),replayed=await replayId(db,scope.accountGroupId,scope.actorUserId,'history-delete',input.requestKey,inputDigest);
  if(replayed)return {id:replayed.id,stakeholderId:input.stakeholderId,deleted:true as const};
  const row=await db.prepare('SELECT id FROM project_stakeholder_score_history WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND id=?')
    .bind(scope.accountGroupId,input.projectId,input.stakeholderId,input.historyId).first<{id:string}>();
  if(!row)throw expectedHttpError('resource_not_found');
  const now=new Date().toISOString();
  const statements=[db.prepare('DELETE FROM project_stakeholder_score_history WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND id=?').bind(scope.accountGroupId,input.projectId,input.stakeholderId,input.historyId),
    db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,input.projectId,scope.actorUserId,'history-delete',input.requestKey,inputDigest,JSON.stringify({id:input.historyId}),now)];
  try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks:[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true))]});}
  catch(error){if(!await replayId(db,scope.accountGroupId,scope.actorUserId,'history-delete',input.requestKey,inputDigest))throw error;}
  return {id:input.historyId,stakeholderId:input.stakeholderId,deleted:true as const};
}

export async function listStakeholderHistory(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderHistoryResponse>{
  const input=parseStakeholderPageInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderProject(db,scope,input.projectId);
  if(!await db.prepare(`SELECT 1 FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=?`).bind(scope.accountGroupId,input.projectId,input.stakeholderId).first())throw expectedHttpError('resource_not_found');
  const cursor=input.cursor?decodeStakeholderCursor(input.cursor):null;
  const result=await db.prepare(`SELECT id,stakeholder_id,before_power,before_support,before_positioned,after_power,after_support,after_positioned,source,actor_username,created_at
    FROM project_stakeholder_score_history WHERE account_group_id=? AND project_id=? AND stakeholder_id=?
    ${cursor?'AND (created_at<? OR (created_at=? AND id<?))':''} ORDER BY created_at DESC,id DESC LIMIT 51`)
    .bind(scope.accountGroupId,input.projectId,input.stakeholderId,...(cursor?[cursor.createdAt,cursor.createdAt,cursor.id]:[])).all<HistoryRow>();
  const rows=result.results.slice(0,50),last=rows.at(-1);return {items:rows.map(historyDto),nextCursor:result.results.length>50&&last?encodeStakeholderCursor({createdAt:last.created_at,id:last.id}):null};
}

export async function getStakeholderSettings(db:D1Database,actor:StakeholderActor,projectId:string):Promise<StakeholderSettings>{
  const scope=await stakeholderScope(db,actor);if(typeof projectId!=='string'||!projectId.trim()||projectId.length>160)throw expectedHttpError('invalid_request');
  await requireStakeholderProject(db,scope,projectId);const row=await db.prepare('SELECT project_id,threshold_days,revision,updated_at FROM project_stakeholder_settings WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,projectId).first<SettingsRow>();
  return settingsDto(row??undefined,projectId);
}

export async function updateStakeholderSettings(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderSettings>{
  const input=parseUpdateStakeholderSettingsInput(value),scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,input.projectId);
  const inputDigest=await digest(input),replayed=await replayId(db,scope.accountGroupId,scope.actorUserId,'settings',input.requestKey,inputDigest);
  if(replayed)return getStakeholderSettings(db,actor,input.projectId);
  const current=await db.prepare('SELECT project_id,threshold_days,revision,updated_at FROM project_stakeholder_settings WHERE account_group_id=? AND project_id=?').bind(scope.accountGroupId,input.projectId).first<SettingsRow>();
  const actual=current?.revision??1;if(input.revision!==actual)throw expectedHttpError('state_conflict');const now=new Date().toISOString(),revision=actual+1;
  const mutation=current
    ?db.prepare(`UPDATE project_stakeholder_settings SET threshold_days=?,revision=revision+1,updated_by=?,updated_at=? WHERE account_group_id=? AND project_id=? AND revision=?`).bind(input.thresholdDays,scope.actorUserId,now,scope.accountGroupId,input.projectId,input.revision)
    :db.prepare(`INSERT INTO project_stakeholder_settings(account_group_id,project_id,threshold_days,revision,updated_by,created_at,updated_at) VALUES(?,?,?,2,?,?,?)`).bind(scope.accountGroupId,input.projectId,input.thresholdDays,scope.actorUserId,now,now);
  const statements=[mutation,db.prepare(`INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .bind(scope.accountGroupId,input.projectId,scope.actorUserId,'settings',input.requestKey,inputDigest,JSON.stringify({id:input.projectId,revision}),now)];
  try{await runTenantTransaction(db,scope,statements,{requiredChanges:current?[0]:[],checks:[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,input.projectId,true,true)),tenantTransactionCheck(db,`COALESCE((SELECT revision FROM project_stakeholder_settings WHERE account_group_id=? AND project_id=?),1)=?`,scope.accountGroupId,input.projectId,input.revision)]});}
  catch(error){
    if(await replayId(db,scope.accountGroupId,scope.actorUserId,'settings',input.requestKey,inputDigest)){
      await currentReplay(db,actor,input.projectId,'settings',input.requestKey,inputDigest);
      return getStakeholderSettings(db,actor,input.projectId);
    }
    if(error instanceof Error&&/UNIQUE constraint failed/u.test(error.message))throw expectedHttpError('state_conflict');throw error;
  }
  return getStakeholderSettings(db,actor,input.projectId);
}
