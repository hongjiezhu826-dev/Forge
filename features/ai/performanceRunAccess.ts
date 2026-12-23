import { hasOwnerPermissions } from "../../app/auth/roles";
import type {TenantScope} from '../../db/accountGroupTypes';
import type {Predicate} from '../../db/performance/access';
import {livePerformanceGuard} from '../../db/performance/access';
import type {AiRunRow} from './runAdapters';

export function performanceAiGoalAuthority(scope:TenantScope):Predicate{
  const bindings:unknown[]=[];
  let sql='0=1';
  if(scope.platformRole==='platform_owner'||hasOwnerPermissions(scope.effectiveRole))sql='1=1';
  else if(scope.effectiveRole==='department_manager'){
    sql=`((g.level='company' AND EXISTS(SELECT 1 FROM employee_manager_scopes ms WHERE ms.account_group_id=g.account_group_id AND ms.user_id=? AND ms.status='active'))
      OR (g.level='org' AND EXISTS(SELECT 1 FROM employee_manager_scopes ms WHERE ms.account_group_id=g.account_group_id AND ms.user_id=? AND ms.status='active' AND ms.center_id=g.center_id
        AND (g.department_id IS NULL OR ms.department_id=g.department_id)))
      OR (g.level='personal' AND g.manager_user_id=? AND EXISTS(SELECT 1 FROM employee_records e JOIN employee_manager_scopes ms ON ms.account_group_id=e.account_group_id AND ms.center_id=e.center_id AND ms.department_id=e.department_id
        WHERE e.account_group_id=g.account_group_id AND e.id=g.employee_id AND e.status='active' AND e.employment_status IN ('active','probation') AND ms.user_id=? AND ms.status='active')))`;
    bindings.push(scope.actorUserId,scope.actorUserId,scope.actorUserId,scope.actorUserId);
  }else if(scope.effectiveRole==='hrbp'){
    sql=`((g.level='org' AND EXISTS(SELECT 1 FROM employee_hrbp_scopes hs WHERE hs.account_group_id=g.account_group_id AND lower(hs.username)=lower(?)
      AND hs.status='active' AND hs.center_id=g.center_id AND (hs.department_id='' OR hs.department_id=g.department_id)))
      OR (g.level='personal' AND EXISTS(SELECT 1 FROM employee_records e JOIN employee_hrbp_scopes hs ON hs.account_group_id=e.account_group_id AND hs.center_id=e.center_id AND (hs.department_id='' OR hs.department_id=e.department_id)
        WHERE e.account_group_id=g.account_group_id AND e.id=g.employee_id AND e.status='active' AND e.employment_status IN ('active','probation') AND lower(hs.username)=lower(?) AND hs.status='active')))`;
    bindings.push(scope.actorUsername,scope.actorUsername);
  }else if(scope.effectiveRole==='compensation_performance'){
    sql=`EXISTS(SELECT 1 FROM performance_grants pg WHERE pg.account_group_id=g.account_group_id AND pg.user_id=? AND pg.action IN ('read','goal.write') AND pg.active=1
      AND (pg.scope_type='company' OR (pg.center_id=g.center_id AND (pg.scope_type='center' OR pg.department_id=g.department_id))))`;
    bindings.push(scope.actorUserId);
  }else if(scope.effectiveRole!=='visitor'){
    sql=`g.level='personal' AND EXISTS(SELECT 1 FROM employee_account_bindings eb WHERE eb.account_group_id=g.account_group_id AND eb.employee_id=g.employee_id AND eb.user_id=?)`;
    bindings.push(scope.actorUserId);
  }
  return {sql,bindings};
}

export function performanceAiGoalGuard(scope:TenantScope,targetId:string,targetVersion:number):Predicate{
  const live=livePerformanceGuard(scope),authority=performanceAiGoalAuthority(scope);
  return {sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_goals g WHERE g.account_group_id=? AND g.id=? AND g.version=? AND (${authority.sql}))`,bindings:[...live.bindings,scope.accountGroupId,targetId,targetVersion,...authority.bindings]};
}

export function performanceAiReviewAuthority(scope:TenantScope):Predicate{
  const bindings:unknown[]=[];
  let sql='0=1';
  if(scope.platformRole==='platform_owner'||hasOwnerPermissions(scope.effectiveRole))sql='1=1';
  else if(scope.effectiveRole==='department_manager'){
    sql=`r.assigned_manager_user_id=? AND EXISTS(SELECT 1 FROM employee_manager_scopes ms
      WHERE ms.account_group_id=r.account_group_id AND ms.user_id=? AND ms.status='active'
      AND ms.center_id=e.center_id AND ms.department_id=e.department_id)`;
    bindings.push(scope.actorUserId,scope.actorUserId);
  }else if(scope.effectiveRole==='hrbp'){
    sql=`EXISTS(SELECT 1 FROM employee_hrbp_scopes hs WHERE hs.account_group_id=r.account_group_id
      AND lower(hs.username)=lower(?) AND hs.status='active' AND hs.center_id=e.center_id
      AND (hs.department_id='' OR hs.department_id=e.department_id))`;
    bindings.push(scope.actorUsername);
  }else if(scope.effectiveRole==='compensation_performance'){
    sql=`EXISTS(SELECT 1 FROM performance_grants pg WHERE pg.account_group_id=r.account_group_id AND pg.user_id=?
      AND pg.action IN ('read','manager.submit') AND pg.active=1
      AND (pg.scope_type='company' OR (pg.center_id=e.center_id AND (pg.scope_type='center' OR pg.department_id=e.department_id))))`;
    bindings.push(scope.actorUserId);
  }else if(scope.effectiveRole!=='visitor'){
    sql=`r.subject_user_id=? AND EXISTS(SELECT 1 FROM employee_account_bindings eb
      WHERE eb.account_group_id=r.account_group_id AND eb.employee_id=r.employee_id AND eb.user_id=?)`;
    bindings.push(scope.actorUserId,scope.actorUserId);
  }
  return {sql,bindings};
}

export function performanceAiReviewGuard(scope:TenantScope,targetId:string,targetVersion:number):Predicate{
  const live=livePerformanceGuard(scope),authority=performanceAiReviewAuthority(scope);
  return {sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_reviews r
    JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
    WHERE r.account_group_id=? AND r.id=? AND r.version=? AND (${authority.sql}))`,bindings:[...live.bindings,scope.accountGroupId,targetId,targetVersion,...authority.bindings]};
}

export function performanceAiResultAuthority(scope:TenantScope):Predicate{
  const bindings:unknown[]=[];
  let sql='0=1';
  if(scope.platformRole==='platform_owner'||hasOwnerPermissions(scope.effectiveRole))sql='1=1';
  else if(scope.effectiveRole==='department_manager'){
    sql=`EXISTS(SELECT 1 FROM employee_manager_scopes ms WHERE ms.account_group_id=pr.account_group_id
      AND ms.user_id=? AND ms.status='active' AND ms.center_id=e.center_id AND ms.department_id=e.department_id)`;
    bindings.push(scope.actorUserId);
  }else if(scope.effectiveRole==='hrbp'){
    sql=`EXISTS(SELECT 1 FROM employee_hrbp_scopes hs WHERE hs.account_group_id=pr.account_group_id
      AND lower(hs.username)=lower(?) AND hs.status='active' AND hs.center_id=e.center_id
      AND (hs.department_id='' OR hs.department_id=e.department_id))`;
    bindings.push(scope.actorUsername);
  }else if(scope.effectiveRole==='compensation_performance'){
    sql=`EXISTS(SELECT 1 FROM performance_grants pg WHERE pg.account_group_id=pr.account_group_id AND pg.user_id=?
      AND pg.action IN ('read','result.apply') AND pg.active=1
      AND (pg.scope_type='company' OR (pg.center_id=e.center_id AND (pg.scope_type='center' OR pg.department_id=e.department_id))))`;
    bindings.push(scope.actorUserId);
  }else if(scope.effectiveRole!=='visitor'){
    sql=`EXISTS(SELECT 1 FROM employee_account_bindings eb WHERE eb.account_group_id=pr.account_group_id
      AND eb.employee_id=pr.employee_id AND eb.user_id=?)`;
    bindings.push(scope.actorUserId);
  }
  return {sql,bindings};
}

export function performanceAiResultGuard(scope:TenantScope,targetId:string,targetVersion:number):Predicate{
  const live=livePerformanceGuard(scope),authority=performanceAiResultAuthority(scope);
  return {sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_results pr
    JOIN employee_records e ON e.account_group_id=pr.account_group_id AND e.id=pr.employee_id
    WHERE pr.account_group_id=? AND pr.id=? AND pr.version=? AND (${authority.sql}))`,bindings:[...live.bindings,scope.accountGroupId,targetId,targetVersion,...authority.bindings]};
}

export function performanceAiQueueGuard(scope:TenantScope,draftId:string,queuedAt:string):Predicate{
  if(!draftId)return {sql:'0=1',bindings:[]};
  const live=livePerformanceGuard(scope),goalAuthority=performanceAiGoalAuthority(scope),reviewAuthority=performanceAiReviewAuthority(scope),resultAuthority=performanceAiResultAuthority(scope);
  const observed=Date.parse(queuedAt),cutoff=new Date((Number.isFinite(observed)?observed:Date.now())-60*60*1000).toISOString();
  return {sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
    WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.run_id IS NULL AND d.target_type='goal' AND d.feature IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9')
      AND d.state='draft' AND (SELECT COUNT(*) FROM forge_ai_runs prior_run JOIN performance_ai_drafts prior_draft
        ON prior_draft.account_group_id=prior_run.account_group_id AND prior_draft.id=prior_run.source_id
        WHERE prior_run.account_group_id=d.account_group_id AND prior_run.surface='performance' AND prior_draft.feature=d.feature AND prior_run.queued_at>=?)<20
      AND EXISTS(SELECT 1 FROM performance_goals g WHERE g.account_group_id=d.account_group_id AND g.id=d.target_id AND g.version=d.target_version AND (${goalAuthority.sql})))
    OR (${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_reviews r ON r.account_group_id=d.account_group_id AND r.id=d.target_id AND r.version=d.target_version
      JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.run_id IS NULL AND d.target_type='review' AND d.feature IN ('A10','A11')
        AND d.state='draft' AND (SELECT COUNT(*) FROM forge_ai_runs prior_run JOIN performance_ai_drafts prior_draft
          ON prior_draft.account_group_id=prior_run.account_group_id AND prior_draft.id=prior_run.source_id
          WHERE prior_run.account_group_id=d.account_group_id AND prior_run.surface='performance' AND prior_draft.feature=d.feature AND prior_run.queued_at>=?)<20
        AND (${reviewAuthority.sql}))
    OR (${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_results pr ON pr.account_group_id=d.account_group_id AND pr.id=d.target_id AND pr.version=d.target_version
      JOIN employee_records e ON e.account_group_id=pr.account_group_id AND e.id=pr.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.run_id IS NULL AND d.target_type='result' AND d.feature IN ('A12','A13','A14')
        AND d.state='draft' AND (SELECT COUNT(*) FROM forge_ai_runs prior_run JOIN performance_ai_drafts prior_draft
          ON prior_draft.account_group_id=prior_run.account_group_id AND prior_draft.id=prior_run.source_id
          WHERE prior_run.account_group_id=d.account_group_id AND prior_run.surface='performance' AND prior_draft.feature=d.feature AND prior_run.queued_at>=?)<20
        AND (${resultAuthority.sql}))`,bindings:[...live.bindings,scope.accountGroupId,draftId,scope.actorUserId,cutoff,...goalAuthority.bindings,...live.bindings,scope.accountGroupId,draftId,scope.actorUserId,cutoff,...reviewAuthority.bindings,...live.bindings,scope.accountGroupId,draftId,scope.actorUserId,cutoff,...resultAuthority.bindings]};
}

export function performanceAiBindDraft(database:D1Database,scope:TenantScope,draftId:string,runId:string,now:string){
  return database.prepare("UPDATE performance_ai_drafts SET run_id=?,state='running',updated_at=? WHERE account_group_id=? AND id=? AND run_id IS NULL AND state='draft'")
    .bind(runId,now,scope.accountGroupId,draftId);
}

export function performanceAiWriteGuard(scope:TenantScope,run:AiRunRow,appliedReceiptId?:string):Predicate{
  if(run.surface!=='performance'||typeof run.id!=='string'||!run.id||typeof run.source_id!=='string'||!run.source_id)return {sql:'0=1',bindings:[]};
  const live=livePerformanceGuard(scope),goalAuthority=performanceAiGoalAuthority(scope),reviewAuthority=performanceAiReviewAuthority(scope),resultAuthority=performanceAiResultAuthority(scope);
  const active={sql:`(${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
    JOIN performance_goals g ON g.account_group_id=d.account_group_id AND g.id=d.target_id AND g.version=d.target_version
    WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.target_type='goal' AND d.feature IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9')
      AND d.state IN ('running','ready') AND (${goalAuthority.sql}))
    OR (${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_reviews r ON r.account_group_id=d.account_group_id AND r.id=d.target_id AND r.version=d.target_version
      JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.target_type='review' AND d.feature IN ('A10','A11')
        AND d.state IN ('running','ready') AND (${reviewAuthority.sql}))
    OR (${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_results pr ON pr.account_group_id=d.account_group_id AND pr.id=d.target_id AND pr.version=d.target_version
      JOIN employee_records e ON e.account_group_id=pr.account_group_id AND e.id=pr.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.target_type='result' AND d.feature IN ('A12','A13','A14')
        AND d.state IN ('running','ready') AND (${resultAuthority.sql}))`,bindings:[...live.bindings,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...goalAuthority.bindings,...live.bindings,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...reviewAuthority.bindings,...live.bindings,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...resultAuthority.bindings]};
  if(!appliedReceiptId||String(run.status)!=='applied')return active;
  const recoveryLive=livePerformanceGuard(scope),recoveryGoalAuthority=performanceAiGoalAuthority(scope),recoveryReviewAuthority=performanceAiReviewAuthority(scope),recoveryResultAuthority=performanceAiResultAuthority(scope);
  return {sql:`(${active.sql}) OR ((${recoveryLive.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
    JOIN performance_goals g ON g.account_group_id=d.account_group_id AND g.id=d.target_id
      AND g.version=CASE WHEN d.feature='A3' THEN d.target_version+1 ELSE d.target_version END
    JOIN forge_ai_apply_receipts receipt ON receipt.account_group_id=d.account_group_id AND receipt.id=? AND receipt.run_store='generic'
      AND receipt.run_id=d.run_id AND receipt.status='applied' AND receipt.target_type='performance-goal' AND receipt.target_id=d.target_id
      AND receipt.target_version_before=d.target_version AND receipt.target_version_after=g.version
    WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.state='adopted' AND (${recoveryGoalAuthority.sql})))
    OR ((${recoveryLive.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_reviews r ON r.account_group_id=d.account_group_id AND r.id=d.target_id AND r.version=d.target_version+1
      JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
      JOIN forge_ai_apply_receipts receipt ON receipt.account_group_id=d.account_group_id AND receipt.id=? AND receipt.run_store='generic'
        AND receipt.run_id=d.run_id AND receipt.status='applied' AND receipt.target_type='performance-review' AND receipt.target_id=d.target_id
        AND receipt.target_version_before=d.target_version AND receipt.target_version_after=r.version
      WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.state='adopted' AND d.target_type='review' AND d.feature IN ('A10','A11') AND (${recoveryReviewAuthority.sql})))
    OR ((${recoveryLive.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_results pr ON pr.account_group_id=d.account_group_id AND pr.id=d.target_id AND pr.version=d.target_version
      JOIN employee_records e ON e.account_group_id=pr.account_group_id AND e.id=pr.employee_id
      JOIN forge_ai_apply_receipts receipt ON receipt.account_group_id=d.account_group_id AND receipt.id=? AND receipt.run_store='generic'
        AND receipt.run_id=d.run_id AND receipt.status='applied' AND receipt.target_type='performance-result' AND receipt.target_id=d.target_id
        AND receipt.target_version_before=d.target_version AND receipt.target_version_after=pr.version
      WHERE d.account_group_id=? AND d.id=? AND d.run_id=? AND d.creator_user_id=? AND d.state='adopted' AND d.target_type='result' AND d.feature IN ('A12','A13','A14') AND (${recoveryResultAuthority.sql})))`,bindings:[...active.bindings,...recoveryLive.bindings,appliedReceiptId,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...recoveryGoalAuthority.bindings,...recoveryLive.bindings,appliedReceiptId,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...recoveryReviewAuthority.bindings,...recoveryLive.bindings,appliedReceiptId,scope.accountGroupId,run.source_id,run.id,scope.actorUserId,...recoveryResultAuthority.bindings]};
}

export function performanceAiReadGuard(scope:TenantScope,run:AiRunRow):Predicate{
  const active=performanceAiWriteGuard(scope,run);
  const terminal=['succeeded','reviewed','applied','rejected','audited','failed','canceled','cancelled'].includes(String(run.status));
  if(!terminal)return active;
  const live=livePerformanceGuard(scope),goalAuthority=performanceAiGoalAuthority(scope),reviewAuthority=performanceAiReviewAuthority(scope),resultAuthority=performanceAiResultAuthority(scope);
  return {sql:`(${active.sql}) OR ((${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
    JOIN performance_goals g ON g.account_group_id=d.account_group_id AND g.id=d.target_id
    WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.target_type='goal' AND d.feature IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9')
      AND (${goalAuthority.sql})))
    OR ((${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_reviews r ON r.account_group_id=d.account_group_id AND r.id=d.target_id
      JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=r.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.target_type='review' AND d.feature IN ('A10','A11')
        AND (${reviewAuthority.sql})))
    OR ((${live.sql}) AND EXISTS(SELECT 1 FROM performance_ai_drafts d
      JOIN performance_results pr ON pr.account_group_id=d.account_group_id AND pr.id=d.target_id
      JOIN employee_records e ON e.account_group_id=pr.account_group_id AND e.id=pr.employee_id
      WHERE d.account_group_id=? AND d.id=? AND d.creator_user_id=? AND d.target_type='result' AND d.feature IN ('A12','A13','A14')
        AND (${resultAuthority.sql})))`,bindings:[...active.bindings,...live.bindings,scope.accountGroupId,String(run.source_id??''),scope.actorUserId,...goalAuthority.bindings,...live.bindings,scope.accountGroupId,String(run.source_id??''),scope.actorUserId,...reviewAuthority.bindings,...live.bindings,scope.accountGroupId,String(run.source_id??''),scope.actorUserId,...resultAuthority.bindings]};
}

export async function canAccessPerformanceAiRun(database:D1Database,scope:TenantScope,run:AiRunRow,write=false){
  const guard=write?performanceAiWriteGuard(scope,run):performanceAiReadGuard(scope,run);
  return Boolean(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
}
