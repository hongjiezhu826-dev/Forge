import type {TenantScope} from './accountGroupTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {stakeholderLinkedAccountPredicate,stakeholderRowPredicate,stakeholderPredicateCheck,stakeholderProjectPredicate} from './projectStakeholderAccess';

export function followupInput(value:unknown,keys:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw expectedHttpError('invalid_request');
  return value as Record<string,unknown>;
}
export function followupText(value:unknown,max=160,optional=false){
  if(typeof value!=='string'||value.length>max||/\u0000/u.test(value)||(!optional&&!value.trim()))throw expectedHttpError('invalid_request');
  return value.trim();
}
export function followupRevision(value:unknown,min=1){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min)throw expectedHttpError('invalid_request');return value;
}
export const SCORE_REVISION_SQL=`(SELECT COUNT(*)+1 FROM project_stakeholder_score_history h WHERE h.account_group_id=s.account_group_id AND h.project_id=s.project_id AND h.stakeholder_id=s.id)`;
export async function followupPerson(db:D1Database,scope:TenantScope,projectId:string,id:string){
  const row=await db.prepare(`SELECT s.id,s.name,s.power,s.support,s.revision,s.member_user_id,${SCORE_REVISION_SQL} AS score_revision FROM project_stakeholders s WHERE s.account_group_id=? AND s.project_id=? AND s.id=? AND s.deleted_at=''`).bind(scope.accountGroupId,projectId,id).first<{id:string;name:string;power:number;support:number;revision:number;member_user_id:string;score_revision:number}>();
  if(!row)throw expectedHttpError('resource_not_found');return row;
}
export function followupChecks(db:D1Database,scope:TenantScope,projectId:string,person:{id:string;revision:number;member_user_id:string}){
  return [stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,projectId,true,true)),
    stakeholderPredicateCheck(db,stakeholderRowPredicate(scope,projectId,person.id,person.revision)),
    stakeholderPredicateCheck(db,stakeholderLinkedAccountPredicate(scope,person.member_user_id))];
}
/** Project members may receive work; a currently authorized manager may also self-assign. */
export function followupAssigneePredicate(scope:TenantScope,projectId:string,username:string){
  const self=stakeholderProjectPredicate(scope,projectId,true,true);
  return {sql:`EXISTS(SELECT 1 FROM forge_users u LEFT JOIN account_group_memberships gm ON gm.user_id=u.id AND gm.account_group_id=? AND gm.status='active'
    WHERE lower(u.username)=lower(?) AND u.status='active' AND (u.platform_role='platform_owner' OR (gm.user_id IS NOT NULL AND gm.role<>'visitor'))
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
    AND (EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(u.username) AND m.status='active')
      OR (lower(u.username)=lower(?) AND (${self.sql}))))`,bindings:[scope.accountGroupId,username,scope.accountGroupId,projectId,scope.actorUsername,...self.bindings]};
}
export async function requireFollowupAssignee(db:D1Database,scope:TenantScope,projectId:string,username:string){
  const guard=followupAssigneePredicate(scope,projectId,username);
  if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw expectedHttpError('invalid_request');
  return stakeholderPredicateCheck(db,guard);
}
export async function followupReplay(db:D1Database,scope:TenantScope,action:string,key:string,digest:string){
  const row=await db.prepare('SELECT input_digest,result_json FROM project_stakeholder_requests WHERE account_group_id=? AND actor_id=? AND action=? AND request_key=?').bind(scope.accountGroupId,scope.actorUserId,action,key).first<{input_digest:string;result_json:string}>();
  if(!row)return null;if(row.input_digest!==digest)throw expectedHttpError('state_conflict');
  return JSON.parse(row.result_json) as {id:string};
}
export function followupReceipt(db:D1Database,scope:TenantScope,projectId:string,action:string,key:string,digest:string,id:string,now:string){
  return db.prepare('INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,projectId,scope.actorUserId,action,key,digest,JSON.stringify({id}),now);
}
