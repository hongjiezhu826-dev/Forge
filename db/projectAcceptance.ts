import type { TenantScope } from './accountGroupTypes';
import { deliverableReadQuery } from './projectDeliverables';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';
import { boundedString, decisionPredicate, lensDigest, lensScope, predicateCheck, readableDeliverablePredicate, requirePredicate, type LensActor } from './projectDeliverableLensAccess';
import { expectedHttpError } from '../lib/server/httpErrors';
import type { AcceptanceChecklist, AcceptanceChecklistResponse, AcceptanceComment, AcceptanceCommentsResponse, AcceptanceNoteSource } from '../lib/projects/diff/contracts';

type SourceRow={id:string;project_id:string;task_id:string;acceptance_note:string;decided_by:string;decided_at:string;updated_at:string;group_id:string|null;group_revision:number|null;detail:string;task_version:number;project_version:number;payload:string;metadata:string};
async function source(db:D1Database,scope:TenantScope,id:string,write=false) {
  await requirePredicate(db,write?decisionPredicate(scope,id):readableDeliverablePredicate(scope,id),write);
  const row=await db.prepare(`SELECT d.*,v.group_id,g.revision AS group_revision,a.detail,a.version AS task_version,p.version AS project_version,p.payload,a.metadata
    FROM project_deliverables d JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id
    JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id
    LEFT JOIN project_deliverable_group_versions v ON v.account_group_id=d.account_group_id AND v.deliverable_id=d.id
    LEFT JOIN project_deliverable_groups g ON g.account_group_id=v.account_group_id AND g.id=v.group_id
    WHERE d.account_group_id=? AND d.id=?`).bind(scope.accountGroupId,id).first<SourceRow>();
  if(!row)throw expectedHttpError('resource_not_found');return row;
}
export function splitAcceptanceText(text:string) {
  return text.split(/[\r\n；;。]+/u).map(line=>line.replace(/^\s*(?:[-*•]|\d+[.、)）])\s*/u,'').trim()).filter(Boolean);
}
function contents(value:unknown):string[] {
  if(!Array.isArray(value)||!value.length||value.length>30)throw expectedHttpError('invalid_request');
  return value.map(item=>boundedString(item,1000));
}
function noteSource(row:SourceRow):AcceptanceNoteSource {return {originalText:row.acceptance_note,decidedBy:row.decided_by,decidedAt:row.decided_at,updatedAt:row.updated_at};}
async function canDecide(db:D1Database,scope:TenantScope,id:string){const p=decisionPredicate(scope,id);return Boolean(await db.prepare(`SELECT 1 WHERE ${p.sql}`).bind(...p.bindings).first());}
async function replay(db:D1Database,scope:TenantScope,action:string,key:string,digest:string) {
  const row=await db.prepare('SELECT input_digest FROM project_deliverable_lens_requests WHERE account_group_id=? AND actor_id=? AND action=? AND request_key=?')
    .bind(scope.accountGroupId,scope.actorUserId,action,key).first<{input_digest:string}>();
  if(row&&row.input_digest!==digest)throw expectedHttpError('state_conflict');return Boolean(row);
}
async function commitRequest(db:D1Database,scope:TenantScope,request:{action:string;key:string;digest:string},statements:D1PreparedStatement[],options:Parameters<typeof runTenantTransaction>[3]) {
  try {await runTenantTransaction(db,scope,statements,options);}
  catch(error) {if(!await replay(db,scope,request.action,request.key,request.digest))throw error;}
}
function requestStatement(db:D1Database,scope:TenantScope,action:string,key:string,digest:string,now:string) {
  return db.prepare(`INSERT INTO project_deliverable_lens_requests(account_group_id,actor_id,action,request_key,input_digest,result_json,created_at)
    VALUES(?,?,?,?,?,'{}',?)`).bind(scope.accountGroupId,scope.actorUserId,action,key,digest,now);
}

export async function getAcceptanceComments(db:D1Database,actor:LensActor,id:string):Promise<AcceptanceCommentsResponse> {
  const scope=await lensScope(db,actor),row=await source(db,scope,id),snapshot=noteSource(row);
  const fingerprint=await lensDigest(snapshot),query=deliverableReadQuery(scope);
  const prefix=`account-groups/${scope.accountGroupId}/`;
  const comments=await db.prepare(`SELECT c.id,c.group_id AS groupId,c.source_deliverable_id AS sourceDeliverableId,c.content,c.author_id AS author,c.revision,c.created_at AS createdAt
    FROM project_acceptance_comments c JOIN (${query.sql}) d ON d.account_group_id=c.account_group_id AND d.id=c.source_deliverable_id
    WHERE c.account_group_id=? AND c.group_id=? AND c.retired_at='' AND substr(d.source_object_key,1,?)=? ORDER BY c.created_at,c.id`)
    .bind(...query.bindings,scope.accountGroupId,row.group_id??'',prefix.length,prefix).all<AcceptanceComment>();
  const imported=Boolean(await db.prepare('SELECT 1 FROM project_acceptance_note_imports WHERE account_group_id=? AND source_deliverable_id=? AND source_fingerprint=?').bind(scope.accountGroupId,id,fingerprint).first());
  return {comments:comments.results??[],importPreview:{fingerprint,source:snapshot,candidates:splitAcceptanceText(snapshot.originalText),imported},capabilities:{canDecide:await canDecide(db,scope,id)}};
}

export async function saveAcceptanceComments(db:D1Database,actor:LensActor,input:{deliverableId:string;contents:string[];requestKey:string;sourceFingerprint?:string}):Promise<AcceptanceCommentsResponse> {
  const scope=await lensScope(db,actor),id=boundedString(input.deliverableId,160),key=boundedString(input.requestKey,128),texts=contents(input.contents);
  const row=await source(db,scope,id,true);if(!row.group_id)throw expectedHttpError('state_conflict');
  const digest=await lensDigest({id,texts,sourceFingerprint:input.sourceFingerprint??''});
  if(await replay(db,scope,'comments',key,digest))return getAcceptanceComments(db,actor,id);
  const now=new Date().toISOString(),snapshot=noteSource(row),fingerprint=await lensDigest(snapshot),importId=input.sourceFingerprint?crypto.randomUUID():'';
  const statements:D1PreparedStatement[]=[];
  if(input.sourceFingerprint){
    if(input.sourceFingerprint!==fingerprint||!snapshot.originalText.trim())throw expectedHttpError('state_conflict');
    if(await db.prepare('SELECT 1 FROM project_acceptance_note_imports WHERE account_group_id=? AND source_deliverable_id=? AND source_fingerprint=?').bind(scope.accountGroupId,id,fingerprint).first())return getAcceptanceComments(db,actor,id);
    statements.push(db.prepare(`INSERT INTO project_acceptance_note_imports(id,account_group_id,project_id,source_deliverable_id,source_fingerprint,source_snapshot,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(importId,scope.accountGroupId,row.project_id,id,fingerprint,JSON.stringify(snapshot),scope.actorUserId,now));
  }
  statements.push(...texts.map((text,index)=>db.prepare(`INSERT INTO project_acceptance_comments(id,account_group_id,project_id,group_id,source_deliverable_id,content,author_id,import_id,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).bind(`AC-${now}-${String(index).padStart(2,'0')}-${crypto.randomUUID()}`,scope.accountGroupId,row.project_id,row.group_id,id,text,scope.actorUserId,importId,now)),requestStatement(db,scope,'comments',key,digest,now));
  await commitRequest(db,scope,{action:"comments",key,digest},statements,{checks:[predicateCheck(db,decisionPredicate(scope,id)),
    tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_deliverable_groups g JOIN project_deliverable_group_versions v ON v.account_group_id=g.account_group_id AND v.group_id=g.id
      WHERE g.account_group_id=? AND g.id=? AND g.revision=? AND g.deleted_at='' AND v.deliverable_id=?)`,scope.accountGroupId,row.group_id,row.group_revision,id),
    tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM project_deliverables WHERE account_group_id=? AND id=? AND updated_at=? AND acceptance_note=? AND decided_by=? AND decided_at=?)`,
      scope.accountGroupId,id,row.updated_at,row.acceptance_note,row.decided_by,row.decided_at)]});
  return getAcceptanceComments(db,actor,id);
}

function standard(row:SourceRow):AcceptanceChecklistResponse['standard'] {
  let text=row.detail||'';
  if(!text.trim()){
    try {
      const metadata=JSON.parse(row.metadata||'{}') as {milestoneId?:string};
      const payload=JSON.parse(row.payload||'{}') as {milestones?:Array<{id:string;deliverable?:string}>};
      text=payload.milestones?.find(m=>m.id===metadata.milestoneId)?.deliverable??'';
    }catch { text=''; }
  }
  return {text,taskVersion:row.task_version,projectVersion:row.project_version};
}
type ChecklistRow={id:string;deliverable_id:string;revision:number;standard_snapshot:string;items_json:string;confirmed_by:string;updated_at:string};
function checklistView(row:ChecklistRow):AcceptanceChecklist{return {id:row.id,deliverableId:row.deliverable_id,revision:row.revision,standardSnapshot:JSON.parse(row.standard_snapshot),items:JSON.parse(row.items_json),confirmedBy:row.confirmed_by,updatedAt:row.updated_at};}
export async function getAcceptanceChecklist(db:D1Database,actor:LensActor,id:string):Promise<AcceptanceChecklistResponse> {
  const scope=await lensScope(db,actor),row=await source(db,scope,id);
  const checklist=await db.prepare('SELECT * FROM project_acceptance_checklists WHERE account_group_id=? AND deliverable_id=?').bind(scope.accountGroupId,id).first<ChecklistRow>();
  const events=await db.prepare('SELECT id,decision,decided_by,decided_at,snapshot FROM project_acceptance_checklist_events WHERE account_group_id=? AND deliverable_id=? ORDER BY decided_at DESC,id DESC')
    .bind(scope.accountGroupId,id).all<{id:string;decision:'accepted'|'returned';decided_by:string;decided_at:string;snapshot:string}>();
  const value=standard(row);
  return {checklist:checklist?checklistView(checklist):null,standard:value,candidates:splitAcceptanceText(value.text),
    acceptanceEvents:events.results.map(event=>({id:event.id,decision:event.decision,decidedBy:event.decided_by,decidedAt:event.decided_at,checklist:JSON.parse(event.snapshot)})),capabilities:{canDecide:await canDecide(db,scope,id)}};
}
export async function saveAcceptanceChecklist(db:D1Database,actor:LensActor,input:{deliverableId:string;standard:AcceptanceChecklistResponse['standard'];contents:string[];requestKey:string}):Promise<AcceptanceChecklistResponse> {
  const scope=await lensScope(db,actor),id=boundedString(input.deliverableId,160),key=boundedString(input.requestKey,128),texts=contents(input.contents),row=await source(db,scope,id,true);
  const digest=await lensDigest({id,standard:input.standard,texts});
  if(await replay(db,scope,'checklist-create',key,digest))return getAcceptanceChecklist(db,actor,id);
  const actual=standard(row);if(await lensDigest(actual)!==await lensDigest(input.standard))throw expectedHttpError('state_conflict');
  const now=new Date().toISOString(),items=texts.map(text=>({id:crypto.randomUUID(),text,checked:false}));
  await commitRequest(db,scope,{action:"checklist-create",key,digest},[
    db.prepare(`INSERT INTO project_acceptance_checklists(id,account_group_id,project_id,task_id,deliverable_id,standard_snapshot,items_json,confirmed_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),scope.accountGroupId,row.project_id,row.task_id,id,JSON.stringify(actual),JSON.stringify(items),scope.actorUserId,now,now),
    requestStatement(db,scope,'checklist-create',key,digest,now),
  ],{checks:[predicateCheck(db,decisionPredicate(scope,id)),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_action_items a JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id
    WHERE a.account_group_id=? AND a.id=? AND a.version=? AND p.version=?) AND NOT EXISTS(SELECT 1 FROM project_acceptance_checklists WHERE account_group_id=? AND deliverable_id=?)`,
    scope.accountGroupId,row.task_id,row.task_version,row.project_version,scope.accountGroupId,id)],requiredChanges:[0]});
  return getAcceptanceChecklist(db,actor,id);
}
export async function updateAcceptanceChecklist(db:D1Database,actor:LensActor,input:{deliverableId:string;revision:number;checkedIds:string[];requestKey:string}):Promise<AcceptanceChecklistResponse> {
  const scope=await lensScope(db,actor),id=boundedString(input.deliverableId,160),key=boundedString(input.requestKey,128);await source(db,scope,id,true);
  if(!Number.isSafeInteger(input.revision)||input.revision<1||!Array.isArray(input.checkedIds)||input.checkedIds.length>30||input.checkedIds.some(value=>typeof value!=='string'))throw expectedHttpError('invalid_request');
  const digest=await lensDigest({id,revision:input.revision,checkedIds:[...input.checkedIds].sort()});
  if(await replay(db,scope,'checklist-check',key,digest))return getAcceptanceChecklist(db,actor,id);
  const row=await db.prepare('SELECT * FROM project_acceptance_checklists WHERE account_group_id=? AND deliverable_id=?').bind(scope.accountGroupId,id).first<ChecklistRow>();
  if(!row||row.revision!==input.revision){if(await replay(db,scope,'checklist-check',key,digest))return getAcceptanceChecklist(db,actor,id);throw expectedHttpError('state_conflict');}
  const current=checklistView(row),ids=new Set(input.checkedIds);
  if(ids.size!==input.checkedIds.length||input.checkedIds.some(item=>!current.items.some(i=>i.id===item)))throw expectedHttpError('invalid_request');
  const items=current.items.map(item=>({...item,checked:ids.has(item.id)})),now=new Date().toISOString();
  await commitRequest(db,scope,{action:"checklist-check",key,digest},[db.prepare('UPDATE project_acceptance_checklists SET items_json=?,revision=revision+1,updated_at=? WHERE account_group_id=? AND deliverable_id=? AND revision=?')
    .bind(JSON.stringify(items),now,scope.accountGroupId,id,input.revision),requestStatement(db,scope,'checklist-check',key,digest,now)],
    {checks:[predicateCheck(db,decisionPredicate(scope,id))],requiredChanges:[0]});
  return getAcceptanceChecklist(db,actor,id);
}

/** SELECT executes within the original acceptance transaction, freezing the actual latest checks. */
export function prepareAcceptanceChecklistSnapshot(db:D1Database,scope:TenantScope,id:string,decision:'accepted'|'returned',now:string) {
  return db.prepare(`INSERT INTO project_acceptance_checklist_events(id,account_group_id,project_id,deliverable_id,checklist_id,checklist_revision,snapshot,decision,decided_by,decided_at)
    SELECT ?,account_group_id,project_id,deliverable_id,id,revision,json_object('id',id,'deliverableId',deliverable_id,'revision',revision,
      'standardSnapshot',json(standard_snapshot),'items',json(items_json),'confirmedBy',confirmed_by,'updatedAt',updated_at),?,?,?
    FROM project_acceptance_checklists WHERE account_group_id=? AND deliverable_id=?`)
    .bind(crypto.randomUUID(),decision,scope.actorUserId,now,scope.accountGroupId,id);
}
