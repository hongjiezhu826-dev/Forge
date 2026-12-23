import type {TenantScope} from './accountGroupTypes';
import type {ProjectActor} from './projectTenancy';
import {projectAccessPredicate,projectScope} from './projectTenancy';
import {expectedHttpError} from '../lib/server/httpErrors';
import {tenantTransactionCheck} from './tenantTransactions';

export type StakeholderActor=ProjectActor&{userId?:string};
export async function stakeholderScope(db:D1Database,actor:StakeholderActor){
  return projectScope(db,actor.username,actor.accountGroup,actor.role);
}
export function stakeholderProjectPredicate(scope:TenantScope,projectId:string,management=false,write=false){
  const access=projectAccessPredicate(scope,management);
  return {sql:`EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    ${write?"AND p.lifecycle<>'archived' AND p.status NOT IN ('archived','completed','closed')":''} AND ${access.sql})`,
    bindings:[scope.accountGroupId,projectId,...access.bindings]};
}
export async function requireStakeholderProject(db:D1Database,scope:TenantScope,projectId:string){
  const predicate=stakeholderProjectPredicate(scope,projectId);
  if(!await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first())throw expectedHttpError('resource_not_found');
}
export async function requireStakeholderManagement(db:D1Database,scope:TenantScope,projectId:string){
  await requireStakeholderProject(db,scope,projectId);
  const predicate=stakeholderProjectPredicate(scope,projectId,true,true);
  if(!await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first())throw expectedHttpError('access_denied');
}
export async function resolveStakeholderManagementScope(db:D1Database,actor:StakeholderActor,projectId:string){
  const scope=await stakeholderScope(db,actor);
  await requireStakeholderManagement(db,scope,projectId);
  return scope;
}
export async function canReadStakeholderPrivateDetails(db:D1Database,scope:TenantScope,projectId:string){
  const predicate=stakeholderProjectPredicate(scope,projectId,true);
  return Boolean(await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first());
}
export async function canManageStakeholders(db:D1Database,scope:TenantScope,projectId:string){
  const predicate=stakeholderProjectPredicate(scope,projectId,true,true);
  return Boolean(await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first());
}
export function stakeholderPredicateCheck(db:D1Database,predicate:{sql:string;bindings:unknown[]}){
  return tenantTransactionCheck(db,predicate.sql,...predicate.bindings);
}
export function stakeholderRowPredicate(scope:TenantScope,projectId:string,id:string,revision?:number,active=true){
  return {sql:`EXISTS(SELECT 1 FROM project_stakeholders s WHERE s.account_group_id=? AND s.project_id=? AND s.id=?
    ${active?"AND s.deleted_at=''":''}${revision===undefined?'':' AND s.revision=?'})`,
    bindings:[scope.accountGroupId,projectId,id,...(revision===undefined?[]:[revision])]};
}
export function stakeholderLinkedAccountPredicate(scope:TenantScope,memberUserId:string){
  return {sql:`(?='' OR EXISTS(SELECT 1 FROM forge_users u LEFT JOIN account_group_memberships gm
      ON gm.user_id=u.id AND gm.account_group_id=? AND gm.status='active'
    WHERE u.id=? AND u.status='active' AND (u.platform_role='platform_owner' OR gm.user_id IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')))`,
    bindings:[memberUserId,scope.accountGroupId,memberUserId]};
}
