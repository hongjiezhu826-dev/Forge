import type {TenantScope} from './accountGroupTypes';
import {readableDeliverablePredicate,decisionPredicate} from './projectDeliverableLensAccess';
export type ComparisonRow={id:string;account_group_id:string;project_id:string;group_id:string;baseline_id:string;target_id:string;group_revision:number;snapshot_json:string;input_digest:string;created_by:string;request_key:string;status:'queued'|'running'|'completed'|'failed'|'canceled';revision:number;attempt:number;error:string;created_at:string;updated_at:string};
export type CheckRow={id:string;account_group_id:string;project_id:string;comparison_id:string;comment_id:string;source_deliverable_id:string;comment_revision:number;comment_content:string;comment_author:string;status:'pending'|'completed'|'failed';ai_verdict:string|null;evidence_json:string;ai_reason:string;error:string;final_verdict:string|null;revision:number;updated_at:string};
export function comparisonGuard(scope:TenantScope,row:ComparisonRow,write=false,revisions=false){
 const read=readableDeliverablePredicate(scope,'');
 // Replace only the internally generated identity placeholder with the stored source relation.
 const sourceSql=read.sql.replace('d.id=?','d.id=source.id');const sourceBindings=read.bindings.filter((_,i)=>i!==read.bindings.length-3);
 const decision=write?decisionPredicate(scope,row.target_id):{sql:'1',bindings:[]};
 return {sql:`EXISTS(SELECT 1 FROM project_deliverable_comparisons r WHERE r.account_group_id=? AND r.id=?) AND (${decision.sql})
 AND NOT EXISTS(SELECT 1 FROM (SELECT ? AS id UNION SELECT ? UNION SELECT source_deliverable_id FROM project_acceptance_checks WHERE account_group_id=? AND comparison_id=?) source WHERE NOT (${sourceSql}))
 ${revisions?`AND EXISTS(SELECT 1 FROM project_deliverable_groups g JOIN project_deliverable_group_versions b ON b.account_group_id=g.account_group_id AND b.group_id=g.id
 JOIN project_deliverable_group_versions t ON t.account_group_id=g.account_group_id AND t.group_id=g.id
 JOIN project_deliverables bd ON bd.account_group_id=g.account_group_id AND bd.id=b.deliverable_id AND bd.task_id=g.task_id AND bd.project_id=g.project_id
 JOIN project_deliverables td ON td.account_group_id=g.account_group_id AND td.id=t.deliverable_id AND td.task_id=g.task_id AND td.project_id=g.project_id
 WHERE g.account_group_id=? AND g.id=? AND g.revision=? AND g.deleted_at='' AND b.deliverable_id=? AND t.deliverable_id=? AND b.ordinal<t.ordinal)
 AND NOT EXISTS(SELECT 1 FROM project_acceptance_checks k WHERE k.account_group_id=? AND k.comparison_id=? AND NOT EXISTS(
 SELECT 1 FROM project_acceptance_comments c JOIN project_deliverable_group_versions v ON v.account_group_id=c.account_group_id AND v.deliverable_id=c.source_deliverable_id
 JOIN project_deliverables sd ON sd.account_group_id=c.account_group_id AND sd.id=c.source_deliverable_id
 JOIN project_deliverable_groups sg ON sg.account_group_id=c.account_group_id AND sg.id=c.group_id AND sg.task_id=sd.task_id AND sg.project_id=sd.project_id
 JOIN project_deliverable_group_versions b ON b.account_group_id=v.account_group_id AND b.group_id=v.group_id AND b.deliverable_id=?
 WHERE c.account_group_id=k.account_group_id AND c.id=k.comment_id AND c.revision=k.comment_revision AND c.source_deliverable_id=k.source_deliverable_id
 AND c.group_id=? AND c.content=k.comment_content AND c.author_id=k.comment_author AND c.retired_at='' AND v.ordinal<=b.ordinal))`:''}`,
 bindings:[scope.accountGroupId,row.id,...decision.bindings,row.baseline_id,row.target_id,scope.accountGroupId,row.id,...sourceBindings,
 ...(revisions?[scope.accountGroupId,row.group_id,row.group_revision,row.baseline_id,row.target_id,scope.accountGroupId,row.id,row.baseline_id,row.group_id]:[])]};
}
export async function comparisonAiGuard(db:D1Database,scope:TenantScope,central:{id?:unknown;source_id?:unknown},write=false,revisions=false){
 const row=await db.prepare('SELECT * FROM project_deliverable_comparisons WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,String(central.source_id??'')).first<ComparisonRow>();
 if(!row)return {sql:'0',bindings:[]};const guard=comparisonGuard(scope,row,write,revisions);
 return {sql:`(${guard.sql}) AND EXISTS(SELECT 1 FROM project_deliverable_comparison_attempts a WHERE a.account_group_id=? AND a.comparison_id=? AND a.central_run_id=? ${revisions?'AND a.attempt=?':''})`,bindings:[...guard.bindings,scope.accountGroupId,row.id,String(central.id??''),...(revisions?[row.attempt]:[])]};
}
