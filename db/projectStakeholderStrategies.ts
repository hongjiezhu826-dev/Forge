import type {TenantScope} from './accountGroupTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {canManageStakeholders,resolveStakeholderManagementScope,stakeholderScope,stakeholderProjectPredicate,stakeholderPredicateCheck,requireStakeholderProject,type StakeholderActor} from './projectStakeholderAccess';
import {strategyGuard,type StrategyRow,type StrategyAttempt} from './projectStakeholderStrategyAccess';
import {runTenantTransaction} from './tenantTransactions';
import {createQueuedRun} from '../features/ai/runRepository';
import {selectStakeholderStrategyBackground} from './knowledgeLibrary';
import {sameStakeholderStrategyInput,buildStakeholderStrategyInput,parseStakeholderStrategyResult,stakeholderStrategyProviderInput,strategyDigest,strategyObject,strategyRevision,strategyText,strategyVisibility,STAKEHOLDER_STRATEGY_MODEL,STAKEHOLDER_STRATEGY_PROMPT_VERSION,type StakeholderStrategy,type StakeholderStrategyInput,type StakeholderScoreMove,type StakeholderContactNote} from '../lib/projects/stakeholders/strategy';

export async function strategyRow(db:D1Database,scope:TenantScope,projectId:string,id:string){
 const row=await db.prepare('SELECT * FROM project_stakeholder_strategies WHERE account_group_id=? AND project_id=? AND id=?').bind(scope.accountGroupId,projectId,id).first<StrategyRow>();
 if(!row)throw expectedHttpError('resource_not_found');return row;
}
async function allowed(db:D1Database,guard:{sql:string;bindings:unknown[]}){return Boolean(await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());}
/** Recent score moves and logged contacts, trimmed so the prompt stays inside its character budget. */
export async function loadStakeholderTrail(db:D1Database,scope:TenantScope,projectId:string,stakeholderId:string){
 const history=(await db.prepare(`SELECT before_power,before_support,after_power,after_support,source,created_at FROM project_stakeholder_score_history
  WHERE account_group_id=? AND project_id=? AND stakeholder_id=? ORDER BY created_at DESC,id DESC LIMIT 5`)
  .bind(scope.accountGroupId,projectId,stakeholderId).all<{before_power:number;before_support:number;after_power:number;after_support:number;source:string;created_at:string}>()).results
  .map((row):StakeholderScoreMove=>({beforePower:row.before_power,beforeSupport:row.before_support,afterPower:row.after_power,afterSupport:row.after_support,source:row.source,at:row.created_at})).reverse();
 const contacts=(await db.prepare(`SELECT contact_date,method,summary,reaction,post_support FROM project_stakeholder_contacts
  WHERE account_group_id=? AND project_id=? AND stakeholder_id=? ORDER BY contact_date DESC,id DESC LIMIT 5`)
  .bind(scope.accountGroupId,projectId,stakeholderId).all<{contact_date:string;method:string;summary:string;reaction:string;post_support:number|null}>()).results
  .map((row):StakeholderContactNote=>({date:row.contact_date,method:row.method,summary:row.summary.slice(0,120),reaction:row.reaction.slice(0,80),postSupport:row.post_support})).reverse();
 return {history,contacts};
}
async function requireGuard(db:D1Database,guard:{sql:string;bindings:unknown[]},write=false){if(!await allowed(db,guard))throw expectedHttpError(write?'access_denied':'resource_not_found');}
/** Removes one generated strategy; its attempts and invocations go with it through the foreign keys. */
export async function deleteStakeholderStrategy(db:D1Database,actor:StakeholderActor,input:unknown):Promise<{runId:string}>{
 const raw=strategyObject(input),projectId=strategyText(raw.projectId),id=strategyText(raw.runId);
 strategyRevision(raw.revision);
 const scope=await resolveStakeholderManagementScope(db,actor,projectId),row=await strategyRow(db,scope,projectId,id);
 await requireGuard(db,strategyGuard(scope,row,true),true);
 // The revision is advisory: a trigger can bump it between the list read and this request, and the
 // user's intent is simply removal. Safety comes from the status rule below, not from the revision.
 if(['queued','running'].includes(row.status))throw expectedHttpError('state_conflict');
 // A running strategy is canceled first; deleting mid-flight would orphan its central run.
 // Zero rows means it was already gone between the read and the delete; removal is idempotent.
 await runTenantTransaction(db,scope,[db.prepare("DELETE FROM project_stakeholder_strategies WHERE account_group_id=? AND project_id=? AND id=? AND status NOT IN ('queued','running')")
  .bind(scope.accountGroupId,projectId,id)],{});
 return {runId:id};
}
async function currentAttempt(db:D1Database,scope:TenantScope,row:StrategyRow){
 const a=await db.prepare('SELECT * FROM project_stakeholder_strategy_attempts WHERE account_group_id=? AND strategy_id=? AND attempt=?').bind(scope.accountGroupId,row.id,row.attempt).first<StrategyAttempt>();
 if(!a)throw expectedHttpError('state_conflict');return a;
}
async function view(db:D1Database,scope:TenantScope,row:StrategyRow):Promise<StakeholderStrategy>{
 await requireGuard(db,strategyGuard(scope,row));
 const a=await currentAttempt(db,scope,row),canManage=await allowed(db,strategyGuard(scope,row,true));
 const writable=await canManageStakeholders(db,scope,row.project_id),fresh=await allowed(db,strategyGuard(scope,row,true,true));
 // Freshness is a source property; readers may inspect it without acquiring management rights.
 const source=JSON.parse(row.snapshot_json) as StakeholderStrategyInput;
 const current=await db.prepare(`SELECT s.name,s.org_role,s.power,s.support,s.positioned,s.concern,s.revision,p.name AS project_name,p.payload,g.target_support AS goal_support,g.current_reason AS goal_reason FROM project_stakeholders s JOIN project_hubs p ON p.account_group_id=s.account_group_id AND p.id=s.project_id LEFT JOIN project_stakeholder_goals g ON g.account_group_id=s.account_group_id AND g.project_id=s.project_id AND g.stakeholder_id=s.id WHERE s.account_group_id=? AND s.project_id=? AND s.id=? AND s.deleted_at=''`).bind(scope.accountGroupId,row.project_id,row.stakeholder_id).first<{name:string;org_role:string;power:number;support:number;positioned:number;concern:string;revision:number;project_name:string;payload:string;goal_support:number|null;goal_reason:string|null}>();
 let inputFresh=false;try{inputFresh=!!current&&current.revision===row.stakeholder_revision&&sameStakeholderStrategyInput(buildStakeholderStrategyInput({name:current.project_name,payload:current.payload},current,undefined,current.goal_support===null?undefined:{support:current.goal_support,reason:current.goal_reason??''}),source);}catch{/* A newly over-budget source still leaves historical results readable. */}
 const result:StakeholderStrategy={runId:row.id,projectId:row.project_id,stakeholderId:row.stakeholder_id,centralRunRef:a.central_run_id?{id:a.central_run_id,store:'generic',accountGroupId:scope.accountGroupId}:null,status:row.status,revision:row.revision,attempt:row.attempt,detailsVisibility:row.details_visibility,inputFreshness:{fresh:inputFresh,sourceDigest:row.source_digest,stakeholderRevision:row.stakeholder_revision,projectVersion:row.project_version},result:row.result_json?parseStakeholderStrategyResult(JSON.parse(row.result_json)):null,error:row.error||null,capabilities:{canRead:true,canCancel:canManage&&['queued','running'].includes(row.status),canRetry:fresh&&['failed','canceled'].includes(row.status),canExecute:fresh&&row.status==='queued',canShare:writable},createdAt:row.created_at,updatedAt:row.updated_at};
 await requireGuard(db,strategyGuard(scope,row));return result;
}
export async function getStakeholderStrategy(db:D1Database,actor:StakeholderActor,input:unknown){const raw=strategyObject(input),scope=await stakeholderScope(db,actor);return view(db,scope,await strategyRow(db,scope,strategyText(raw.projectId),strategyText(raw.runId)));}
export async function listStakeholderStrategies(db:D1Database,actor:StakeholderActor,input:unknown){
 const raw=strategyObject(input),projectId=strategyText(raw.projectId),stakeholderId=strategyText(raw.stakeholderId),scope=await stakeholderScope(db,actor);await requireStakeholderProject(db,scope,projectId);
 let cursor:{at:string;id:string}|null=null;if(raw.cursor){try{cursor=JSON.parse(strategyText(raw.cursor,1000));}catch{throw expectedHttpError('invalid_request');}if(!cursor||typeof cursor.at!=='string'||typeof cursor.id!=='string')throw expectedHttpError('invalid_request');}
 const privateRead=stakeholderProjectPredicate(scope,projectId,true);
 const rows=await db.prepare(`SELECT * FROM project_stakeholder_strategies WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND (details_visibility='project' OR (${privateRead.sql})) ${cursor?'AND (created_at<? OR (created_at=? AND id<?))':''} ORDER BY created_at DESC,id DESC LIMIT 51`).bind(scope.accountGroupId,projectId,stakeholderId,...privateRead.bindings,...(cursor?[cursor.at,cursor.at,cursor.id]:[])).all<StrategyRow>();
 const runs:StakeholderStrategy[]=[];for(const row of rows.results.slice(0,50)){if(await allowed(db,strategyGuard(scope,row)))runs.push(await view(db,scope,row));}
 const last=rows.results[49];return {runs,nextCursor:rows.results.length>50?JSON.stringify({at:last.created_at,id:last.id}):null};
}
async function ensureCentral(db:D1Database,scope:TenantScope,row:StrategyRow){
 const a=await currentAttempt(db,scope,row);if(a.central_run_id)return;
 await createQueuedRun(db,{accountGroup:scope,actorRole:scope.effectiveRole,username:scope.actorUsername,store:'generic',surface:'project-stakeholder-strategy',sourceId:row.id,projectId:row.project_id,sourcePath:'/projects',model:STAKEHOLDER_STRATEGY_MODEL,promptVersion:STAKEHOLDER_STRATEGY_PROMPT_VERSION,schemaVersion:'v1',requestId:a.id,inputSnapshot:JSON.parse(a.input_json)});
}
export async function createStakeholderStrategy(db:D1Database,actor:StakeholderActor,input:unknown):Promise<StakeholderStrategy>{
 const raw=strategyObject(input),projectId=strategyText(raw.projectId),stakeholderId=strategyText(raw.stakeholderId),revision=strategyRevision(raw.revision),key=strategyText(raw.requestKey,128),visibility=strategyVisibility(raw.detailsVisibility??'managers');
 const digest=await strategyDigest({projectId,stakeholderId,revision,key,visibility});let scope=await resolveStakeholderManagementScope(db,actor,projectId);
 const replay=async()=>{scope=await resolveStakeholderManagementScope(db,actor,projectId);const prior=await db.prepare('SELECT * FROM project_stakeholder_strategies WHERE account_group_id=? AND created_by=? AND request_key=?').bind(scope.accountGroupId,scope.actorUserId,key).first<StrategyRow>();if(!prior)return null;if(prior.request_digest!==digest)throw expectedHttpError('state_conflict');await requireGuard(db,strategyGuard(scope,prior,true),true);await ensureCentral(db,scope,prior);return view(db,scope,await strategyRow(db,scope,projectId,prior.id));};
 const prior=await replay();if(prior)return prior;
 const person=await db.prepare("SELECT * FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''").bind(scope.accountGroupId,projectId,stakeholderId).first<{name:string;org_role:string;power:number;support:number;positioned:number;concern:string;revision:number}>();
 if(!person)throw expectedHttpError('resource_not_found');if(person.revision!==revision){const raced=await replay();if(raced)return raced;throw expectedHttpError('state_conflict');}
 const project=(await db.prepare('SELECT name,payload,version FROM project_hubs WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,projectId).first<{name:string;payload:string;version:number}>())!;
 const goal=await db.prepare('SELECT target_support,current_reason FROM project_stakeholder_goals WHERE account_group_id=? AND project_id=? AND stakeholder_id=?').bind(scope.accountGroupId,projectId,stakeholderId).first<{target_support:number;current_reason:string}>();
 // Approved library material is ranked against this project and person, then trimmed to the prompt budget.
 const library=await selectStakeholderStrategyBackground({accountGroup:actor.accountGroup,role:scope.effectiveRole,username:scope.actorUsername,input:{project:{name:project.name},stakeholder:{name:person.name,orgRole:person.org_role,power:person.power,support:person.support,concern:person.concern},goal:goal?{support:goal.target_support,reason:goal.current_reason}:null}});
 const snapshot=buildStakeholderStrategyInput(project,person,await loadStakeholderTrail(db,scope,projectId,stakeholderId),goal?{support:goal.target_support,reason:goal.current_reason}:undefined,library),id=crypto.randomUUID(),now=new Date().toISOString();
 const row:StrategyRow={id,account_group_id:scope.accountGroupId,project_id:projectId,stakeholder_id:stakeholderId,stakeholder_revision:revision,project_version:project.version,snapshot_json:JSON.stringify(snapshot),source_digest:await strategyDigest(snapshot),request_digest:digest,created_by:scope.actorUserId,request_key:key,status:'queued',revision:1,attempt:1,details_visibility:visibility,result_json:'',error:'',created_at:now,updated_at:now};
 const provider=stakeholderStrategyProviderInput(snapshot,id,1);
 try{await runTenantTransaction(db,scope,[
  db.prepare('INSERT INTO project_stakeholder_strategies(account_group_id,id,project_id,stakeholder_id,stakeholder_revision,project_version,snapshot_json,source_digest,request_digest,created_by,request_key,details_visibility,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,id,projectId,stakeholderId,revision,project.version,row.snapshot_json,row.source_digest,digest,scope.actorUserId,key,visibility,now,now),
  db.prepare('INSERT INTO project_stakeholder_strategy_attempts(account_group_id,id,project_id,strategy_id,actor_id,attempt,input_json,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)').bind(scope.accountGroupId,crypto.randomUUID(),projectId,id,scope.actorUserId,JSON.stringify(provider),now,now),
  stakeholderPredicateCheck(db,strategyGuard(scope,row,true,true)),
 ]);}catch(error){const raced=await replay();if(raced)return raced;throw error;}
 await ensureCentral(db,scope,row);return getStakeholderStrategy(db,actor,{projectId,runId:id});
}
export async function updateStakeholderStrategy(db:D1Database,actor:StakeholderActor,input:unknown):Promise<StakeholderStrategy>{
 const raw=strategyObject(input),projectId=strategyText(raw.projectId),id=strategyText(raw.runId),revision=strategyRevision(raw.revision),key=strategyText(raw.requestKey,128);
 if(!['cancel','retry','visibility'].includes(String(raw.action)))throw expectedHttpError('invalid_request');const action=String(raw.action),visibility=action==='visibility'?strategyVisibility(raw.detailsVisibility):null;
 let scope=await stakeholderScope(db,actor),row=await strategyRow(db,scope,projectId,id);await requireGuard(db,strategyGuard(scope,row,true),true);
 if(action!=='cancel')scope=await resolveStakeholderManagementScope(db,actor,projectId);
 const digest=await strategyDigest({projectId,id,revision,key,action,visibility});
 const replay=async()=>{scope=await stakeholderScope(db,actor);row=await strategyRow(db,scope,projectId,id);await requireGuard(db,strategyGuard(scope,row,true),true);if(action!=='cancel')scope=await resolveStakeholderManagementScope(db,actor,projectId);const request=await db.prepare('SELECT input_digest FROM project_stakeholder_requests WHERE account_group_id=? AND actor_id=? AND action=? AND request_key=?').bind(scope.accountGroupId,scope.actorUserId,`strategy-${action}`,key).first<{input_digest:string}>();if(!request)return null;if(request.input_digest!==digest)throw expectedHttpError('state_conflict');if(action==='retry')await ensureCentral(db,scope,row);return view(db,scope,row);};
 const prior=await replay();if(prior)return prior;if(row.revision!==revision)throw expectedHttpError('state_conflict');
 const now=new Date().toISOString(),a=await currentAttempt(db,scope,row),statements:D1PreparedStatement[]=[];
 if(action==='cancel'){
  if(!['queued','running'].includes(row.status))throw expectedHttpError('state_conflict');
  statements.push(db.prepare("UPDATE project_stakeholder_strategies SET status='canceled',revision=revision+1,updated_at=? WHERE account_group_id=? AND id=? AND revision=? AND status IN ('queued','running')").bind(now,scope.accountGroupId,id,revision));
  if(a.central_run_id)statements.push(db.prepare("UPDATE forge_ai_runs SET status='canceled',cancel_requested_at=?,completed_at=?,updated_at=?,lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND status IN ('queued','running','canceling')").bind(now,now,now,scope.accountGroupId,a.central_run_id));
  if(a.central_run_id)statements.push(db.prepare("INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at) SELECT ?,?,'generic',?,'strategy_canceled',?,'canceled',?,'{}',? WHERE changes()=1").bind(scope.accountGroupId,crypto.randomUUID(),a.central_run_id,row.status,scope.actorUsername,now));
 }else if(action==='visibility'){
  statements.push(db.prepare('UPDATE project_stakeholder_strategies SET details_visibility=?,revision=revision+1,updated_at=? WHERE account_group_id=? AND id=? AND revision=?').bind(visibility,now,scope.accountGroupId,id,revision));
 }else{
  if(!['failed','canceled'].includes(row.status))throw expectedHttpError('state_conflict');await requireGuard(db,strategyGuard(scope,row,true,true),true);
  const next=row.attempt+1,provider=stakeholderStrategyProviderInput(JSON.parse(row.snapshot_json),id,next);
  statements.push(db.prepare("UPDATE project_stakeholder_strategies SET status='queued',attempt=?,revision=revision+1,error='',updated_at=? WHERE account_group_id=? AND id=? AND revision=?").bind(next,now,scope.accountGroupId,id,revision));
  statements.push(db.prepare('INSERT INTO project_stakeholder_strategy_attempts(account_group_id,id,project_id,strategy_id,actor_id,attempt,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,crypto.randomUUID(),projectId,id,scope.actorUserId,next,JSON.stringify(provider),now,now));
 }
 statements.push(db.prepare('INSERT INTO project_stakeholder_requests(account_group_id,project_id,actor_id,action,request_key,input_digest,result_json,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,projectId,scope.actorUserId,`strategy-${action}`,key,digest,JSON.stringify({id}),now));
 const checks=[stakeholderPredicateCheck(db,strategyGuard(scope,row,true,action==='retry'))];if(action==='visibility')checks.push(stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,projectId,true,true)));
 try{await runTenantTransaction(db,scope,statements,{requiredChanges:[0],checks});}catch(error){const raced=await replay();if(raced)return raced;throw error;}
 row=await strategyRow(db,scope,projectId,id);if(action==='retry')await ensureCentral(db,scope,row);return getStakeholderStrategy(db,actor,{projectId,runId:id});
}
export async function executableStakeholderStrategy(db:D1Database,actor:StakeholderActor,input:unknown){
 const raw=strategyObject(input),projectId=strategyText(raw.projectId),id=strategyText(raw.runId),revision=strategyRevision(raw.revision);strategyText(raw.requestKey,128);
 const scope=await resolveStakeholderManagementScope(db,actor,projectId),row=await strategyRow(db,scope,projectId,id);await requireGuard(db,strategyGuard(scope,row,true,true),true);
 if(row.revision!==revision||row.status!=='queued')throw expectedHttpError('state_conflict');await ensureCentral(db,scope,row);const a=await currentAttempt(db,scope,row);return {id:a.central_run_id,store:'generic' as const,accountGroupId:scope.accountGroupId};
}
