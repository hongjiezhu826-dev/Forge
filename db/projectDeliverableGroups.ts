import type { TenantScope } from './accountGroupTypes';
import { deliverableReadQuery } from './projectDeliverables';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';
import { boundedString, decisionPredicate, lensDigest, lensProjectPredicate, lensScope, predicateCheck, readableDeliverablePredicate, requirePredicate, type LensActor } from './projectDeliverableLensAccess';
import type { DeliverableGroup, DeliverableGroupsResponse, LensVersion } from '../lib/projects/diff/contracts';
import { expectedHttpError } from '../lib/server/httpErrors';

type VersionRow = {id:string;task_id:string;source_name:string;source_type:string;source_size:number;created_at:string;acceptance_note:string;acceptance_status:LensVersion['acceptanceStatus'];group_id:string|null;title:string|null;revision:number|null;ordinal:number|null};
export async function listDeliverableGroups(db:D1Database,actor:LensActor,projectId:string,taskId?:string):Promise<DeliverableGroupsResponse> {
  const scope=await lensScope(db,actor);
  await requirePredicate(db,lensProjectPredicate(scope,projectId));
  const query=deliverableReadQuery(scope);
  const prefix=`account-groups/${scope.accountGroupId}/`;
  const rows=await db.prepare(`SELECT visible.*,v.group_id,v.ordinal,g.title,g.revision FROM (${query.sql} AND d.project_id=? ${taskId?'AND d.task_id=?':''}) visible
    LEFT JOIN project_deliverable_group_versions v ON v.account_group_id=visible.account_group_id AND v.deliverable_id=visible.id AND v.project_id=visible.project_id
    LEFT JOIN project_deliverable_groups g ON g.account_group_id=v.account_group_id AND g.id=v.group_id AND g.task_id=visible.task_id AND g.deleted_at=''
    WHERE substr(visible.source_object_key,1,?)=? ORDER BY v.ordinal,visible.created_at,visible.id`)
    .bind(...query.bindings,projectId,...(taskId?[taskId]:[]),prefix.length,prefix).all<VersionRow>();
  const groups=new Map<string,DeliverableGroup>(),ungrouped:LensVersion[]=[];
  for(const row of rows.results??[]) {
    const decision=decisionPredicate(scope,row.id);
    const canDecide=Boolean(await db.prepare(`SELECT 1 WHERE ${decision.sql}`).bind(...decision.bindings).first());
    const item:LensVersion={id:row.id,taskId:row.task_id,sourceName:row.source_name,sourceType:row.source_type,sourceSize:row.source_size,
      createdAt:row.created_at,visibleVersion:0,canDecide,acceptanceNote:row.acceptance_note,acceptanceStatus:row.acceptance_status};
    if(!row.group_id||row.title===null) {ungrouped.push(item);continue;}
    const group=groups.get(row.group_id)??{id:row.group_id,taskId:row.task_id,title:row.title,revision:row.revision!,versions:[]};
    group.versions.push({...item,visibleVersion:group.versions.length+1}); groups.set(group.id,group);
  }
  const manage=lensProjectPredicate(scope,projectId,true,true);
  return {groups:[...groups.values()],ungrouped,capabilities:{canManage:Boolean(await db.prepare(`SELECT 1 WHERE ${manage.sql}`).bind(...manage.bindings).first())}};
}

type CreateGroupInput={projectId:string;taskId:string;title:string;deliverableIds:string[];requestKey:string};
export async function createDeliverableGroup(db:D1Database,actor:LensActor,input:CreateGroupInput):Promise<DeliverableGroup> {
  const scope=await lensScope(db,actor);
  const projectId=boundedString(input.projectId,160),taskId=boundedString(input.taskId,160),title=boundedString(input.title,120),requestKey=boundedString(input.requestKey,128);
  const manage=lensProjectPredicate(scope,projectId,true,true);
  await requirePredicate(db,manage,true);
  if(!Array.isArray(input.deliverableIds)||!input.deliverableIds.length||input.deliverableIds.length>50)throw expectedHttpError('invalid_request');
  const ids=input.deliverableIds.map(id=>boundedString(id,160));
  if(new Set(ids).size!==ids.length)throw expectedHttpError('invalid_request');
  const digest=await lensDigest({projectId,taskId,title,deliverableIds:[...ids].sort()});
  const existingGroup=async()=>{
    const existing=await db.prepare('SELECT id,input_digest FROM project_deliverable_groups WHERE account_group_id=? AND created_by=? AND request_key=?')
      .bind(scope.accountGroupId,scope.actorUserId,requestKey).first<{id:string;input_digest:string}>();
    if(!existing)return null;
    if(existing.input_digest!==digest)throw expectedHttpError('state_conflict');
    await requirePredicate(db,manage,true);
    for(const source of ids)await requirePredicate(db,readableDeliverablePredicate(scope,source));
    const group=(await listDeliverableGroups(db,actor,projectId,taskId)).groups.find(g=>g.id===existing.id);
    if(!group)throw expectedHttpError('resource_not_found');return group;
  };
  const existing=await existingGroup();if(existing)return existing;
  const query=deliverableReadQuery(scope);
  const rows=await db.prepare(`${query.sql} AND d.id IN (${ids.map(()=>'?').join(',')}) ORDER BY d.created_at,d.id`)
    .bind(...query.bindings,...ids).all<{id:string;project_id:string;task_id:string;source_object_key:string}>();
  if(rows.results.length!==ids.length)throw expectedHttpError('resource_not_found');
  if(rows.results.some(r=>r.project_id!==projectId||r.task_id!==taskId))throw expectedHttpError('invalid_request');
  const id=`DG-${crypto.randomUUID()}`,now=new Date().toISOString();
  try { await runTenantTransaction(db,scope,[
    db.prepare(`INSERT INTO project_deliverable_groups(id,account_group_id,project_id,task_id,title,created_by,created_at,updated_at,request_key,input_digest)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(id,scope.accountGroupId,projectId,taskId,title,scope.actorUserId,now,now,requestKey,digest),
    ...rows.results.map((row,index)=>db.prepare(`INSERT INTO project_deliverable_group_versions(account_group_id,project_id,group_id,deliverable_id,ordinal,linked_by,linked_at)
      VALUES(?,?,?,?,?,?,?)`).bind(scope.accountGroupId,projectId,id,row.id,index+1,scope.actorUserId,now)),
  ],{requiredChanges:[0],checks:[predicateCheck(db,manage),...ids.map(source=>predicateCheck(db,readableDeliverablePredicate(scope,source))),
    ...ids.map(source=>tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_deliverables WHERE account_group_id=? AND id=? AND project_id=? AND task_id=?)
      AND NOT EXISTS(SELECT 1 FROM project_deliverable_group_versions WHERE account_group_id=? AND deliverable_id=?)`,scope.accountGroupId,source,projectId,taskId,scope.accountGroupId,source))]});
  }catch(error){const raced=await existingGroup();if(raced)return raced;throw error;}
  return (await listDeliverableGroups(db,actor,projectId,taskId)).groups.find(group=>group.id===id)!;
}

/** Appended to the existing upload registration transaction; never a second commit. */
export function prepareUploadGroup(db:D1Database,scope:TenantScope,input:{projectId:string;taskId:string;deliverableId:string;groupId?:string;groupTitle?:string},now:string) {
  if(!input.groupId&&!input.groupTitle)return {statements:[] as D1PreparedStatement[],checks:[] as D1PreparedStatement[]};
  if(input.groupId&&input.groupTitle)throw expectedHttpError('invalid_request');
  const id=input.groupId?boundedString(input.groupId,160):`DG-${crypto.randomUUID()}`;
  const statements:D1PreparedStatement[]=[],checks:D1PreparedStatement[]=[];
  if(input.groupId){
    const readable=deliverableReadQuery(scope),prefix=`account-groups/${scope.accountGroupId}/`;
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_deliverable_group_versions v JOIN (${readable.sql}) visible
      ON visible.account_group_id=v.account_group_id AND visible.id=v.deliverable_id
      WHERE v.account_group_id=? AND v.group_id=? AND substr(visible.source_object_key,1,?)=?)`,
      ...readable.bindings,scope.accountGroupId,id,prefix.length,prefix));
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_deliverable_groups WHERE account_group_id=? AND id=? AND project_id=? AND task_id=? AND deleted_at='')`,scope.accountGroupId,id,input.projectId,input.taskId));
    statements.push(db.prepare('UPDATE project_deliverable_groups SET revision=revision+1,updated_at=? WHERE account_group_id=? AND id=?').bind(now,scope.accountGroupId,id));
  }else{
    statements.push(db.prepare(`INSERT INTO project_deliverable_groups(id,account_group_id,project_id,task_id,title,created_by,created_at,updated_at,request_key,input_digest)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(id,scope.accountGroupId,input.projectId,input.taskId,boundedString(input.groupTitle,120),scope.actorUserId,now,now,`upload:${input.deliverableId}`,input.deliverableId));
  }
  statements.push(db.prepare(`INSERT INTO project_deliverable_group_versions(account_group_id,project_id,group_id,deliverable_id,ordinal,linked_by,linked_at)
    SELECT ?,?,?,?,COALESCE(MAX(ordinal),0)+1,?,? FROM project_deliverable_group_versions WHERE account_group_id=? AND group_id=?`)
    .bind(scope.accountGroupId,input.projectId,id,input.deliverableId,scope.actorUserId,now,scope.accountGroupId,id));
  return {statements,checks};
}
