import type { RecruitmentActor } from './types';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { tenantTransactionCheck } from '../tenantTransactions';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot, recruitmentTenant } from './tenancy';
import { resolveRecruitmentScope } from './policy';

export const DIRECT_POSITION_STATUS = 'position_direct';
type Position = {id:string;title:string;business_unit:string;department:string;summary:string;profile_payload:string;maintained_by:string;status:string;version:number;authorized_headcount:number;filled_headcount:number;center_id:string;department_id:string;org_position_id:string};

/** Prepare only: the caller commits this bridge with its candidate/application and audit. */
export async function prepareDirectPositionBridge(database:D1Database,actor:RecruitmentActor,positionId:string,expectedVersion?:number,occurredAt=new Date().toISOString()) {
 const tenant=await recruitmentTenant(database,actor),group=tenant.accountGroupId;
 const authorization=await recruitmentAuthorizationSnapshot(database,tenant),scope=await resolveRecruitmentScope(database,actor);
 const position=await database.prepare("SELECT * FROM recruitment_positions WHERE account_group_id=? AND id=? AND deleted_at=''").bind(group,positionId).first<Position>();
 if(!position)throw expectedHttpError('resource_not_found');
 if(!scope.elevated)throw expectedHttpError('access_denied');
 if(!['active','paused'].includes(position.status)||expectedVersion!==undefined&&(!Number.isInteger(expectedVersion)||expectedVersion!==position.version))throw expectedHttpError('state_conflict');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${group}\0${positionId}`));
 const key=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('').slice(0,40);
 const requisitionId=`RDP-${key}`,legacyId=`position-direct:${positionId}`;
 const checks=[recruitmentAuthorizationCheck(database,tenant,authorization),tenantTransactionCheck(database,
  "EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND version=? AND status IN('active','paused') AND deleted_at='')",group,positionId,position.version)];
 const statements=[
  database.prepare(`INSERT OR IGNORE INTO recruitment_requisitions(account_group_id,id,legacy_id,title,business_unit,department,status,headcount,reason,business_reason,job_profile_payload,hrbp_username,approved_by,approved_at,version,created_by,deleted_at,created_at,updated_at,center_id,department_id,org_position_id)
   VALUES(?,?,?,?,?,?,'position_direct',0,'岗位直接关联候选人',?,?,?,'','',1,?,'',?,?,?,?,?)`)
   .bind(group,requisitionId,legacyId,position.title,position.business_unit,position.department,position.summary,position.profile_payload,position.maintained_by,position.maintained_by,occurredAt,occurredAt,position.center_id,position.department_id,position.org_position_id),
  database.prepare('INSERT OR IGNORE INTO recruitment_position_requisitions(account_group_id,id,position_id,requisition_id,created_at) VALUES(?,?,?,?,?)').bind(group,`RDL-${key}`,positionId,requisitionId,occurredAt),
  tenantTransactionCheck(database,`EXISTS(SELECT 1 FROM recruitment_requisitions r JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
   WHERE r.account_group_id=? AND r.id=? AND r.legacy_id=? AND r.status='position_direct' AND r.deleted_at='' AND r.approved_by='' AND r.approved_at='' AND r.headcount=0 AND l.position_id=?)`,group,requisitionId,legacyId,positionId),
 ];
 return {requisitionId,position,statements,checks};
}

/** Applications are a candidate pipeline, so multiple candidates do not reserve headcount. */
export function noActivePositionApplication(database:D1Database,group:string,positionId:string,candidateId:string,includeHistory=false) {
 return tenantTransactionCheck(database,`NOT EXISTS(SELECT 1 FROM recruitment_applications a
  JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
  WHERE a.account_group_id=? AND l.position_id=? AND a.candidate_id=? AND a.deleted_at='' ${includeHistory ? "" : "AND a.status='active'"})`,group,positionId,candidateId);
}
