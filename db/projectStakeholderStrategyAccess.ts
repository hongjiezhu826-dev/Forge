import type {TenantScope} from './accountGroupTypes';
import {stakeholderProjectPredicate,stakeholderLinkedAccountPredicate} from './projectStakeholderAccess';
import type {StakeholderStrategyInput,StakeholderStrategy} from '../lib/projects/stakeholders/strategy';
import {tenantMutationGuard} from './tenantScope';

export type StrategyRow={account_group_id:string;id:string;project_id:string;stakeholder_id:string;stakeholder_revision:number;project_version:number;snapshot_json:string;source_digest:string;request_digest:string;created_by:string;request_key:string;status:StakeholderStrategy['status'];revision:number;attempt:number;details_visibility:'managers'|'project';result_json:string;error:string;created_at:string;updated_at:string};
export type StrategyAttempt={id:string;account_group_id:string;project_id:string;strategy_id:string;actor_id:string;attempt:number;central_run_id:string;input_json:string;status:string;created_at:string;updated_at:string};
export function strategyGuard(scope:TenantScope,row:StrategyRow,management=false,fresh=false){
 const read=stakeholderProjectPredicate(scope,row.project_id,management,fresh),privateRead=stakeholderProjectPredicate(scope,row.project_id,true),tenant=tenantMutationGuard(scope);
 const snapshot=JSON.parse(row.snapshot_json) as StakeholderStrategyInput;
 const background=['currentJudgment','majorContradiction','managementDecision'] as const;
 const linked=stakeholderLinkedAccountPredicate(scope,'');
 // Linked identity is taken from the current source row, not from request data.
 const linkedSql=linked.sql.replaceAll("?=''","s.member_user_id=''").replace('u.id=?','u.id=s.member_user_id');
 return {sql:`(${tenant.sql}) AND (${read.sql}) AND EXISTS(SELECT 1 FROM project_stakeholder_strategies r JOIN project_stakeholders s ON s.account_group_id=r.account_group_id AND s.project_id=r.project_id AND s.id=r.stakeholder_id
   WHERE r.account_group_id=? AND r.project_id=? AND r.id=? AND s.deleted_at='' ${!management?`AND (r.details_visibility='project' OR (${privateRead.sql}))`:''}
   ${fresh?`AND s.revision=? AND (${linkedSql}) AND EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=r.account_group_id AND p.id=r.project_id AND p.name=? ${background.map(k=>`AND (json_type(p.payload,'$.${k}') IS NULL OR json_type(p.payload,'$.${k}')='text') AND COALESCE(json_extract(p.payload,'$.${k}'),'')=?`).join(' ')})`:''})`,
 bindings:[...tenant.bindings,...read.bindings,scope.accountGroupId,row.project_id,row.id,...(!management?privateRead.bindings:[]),...(fresh?[row.stakeholder_revision,scope.accountGroupId,snapshot.project.name,...background.map(k=>snapshot.project[k]??'')]:[])]};
}
export async function stakeholderStrategyAiGuard(db:D1Database,scope:TenantScope,central:{id?:unknown;source_id?:unknown},management=false,fresh=false){
 const row=await db.prepare('SELECT * FROM project_stakeholder_strategies WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,String(central.source_id??'')).first<StrategyRow>();
 if(!row)return {sql:'0',bindings:[]};const guard=strategyGuard(scope,row,management,fresh);
 return {sql:`(${guard.sql}) AND EXISTS(SELECT 1 FROM project_stakeholder_strategy_attempts a WHERE a.account_group_id=? AND a.strategy_id=? AND a.central_run_id=? ${management?'AND a.attempt=?':''}) ${fresh?"AND EXISTS(SELECT 1 FROM project_stakeholder_strategies r WHERE r.account_group_id=? AND r.id=? AND r.status IN ('queued','running'))":''}`,bindings:[...guard.bindings,scope.accountGroupId,row.id,String(central.id??''),...(management?[row.attempt]:[]),...(fresh?[scope.accountGroupId,row.id]:[])]};
}
export async function canReadStakeholderStrategyRun(db:D1Database,scope:TenantScope,central:{id?:unknown;source_id?:unknown}){const g=await stakeholderStrategyAiGuard(db,scope,central);return Boolean(await db.prepare(`SELECT 1 WHERE ${g.sql}`).bind(...g.bindings).first());}
