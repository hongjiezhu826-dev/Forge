import type {ProjectAction} from '../app/projects/projectHubTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {strategyDigest} from '../lib/projects/stakeholders/strategy';
import {getReadableProjectHub,prepareProjectHubUpdate,runCurrentProjectManagementBatch,ProjectConflictError} from './projectHubs';
import {getStakeholderStrategy,strategyRow} from './projectStakeholderStrategies';
import {strategyGuard} from './projectStakeholderStrategyAccess';
import {stakeholderScope,requireStakeholderProject,resolveStakeholderManagementScope,stakeholderPredicateCheck,type StakeholderActor} from './projectStakeholderAccess';
import {followupInput,followupText,followupRevision,followupPerson,followupChecks,followupAssigneePredicate,requireFollowupAssignee,followupReplay,followupReceipt} from './projectStakeholderFollowupAccess';

export type StakeholderTaskResult={projectId:string;taskId:string;projectVersion:number;task:ProjectAction;strategyId:string|null};
export async function getStakeholderTaskContext(db:D1Database,actor:StakeholderActor,value:unknown){
  const input=followupInput(value,['projectId','stakeholderId']),projectId=followupText(input.projectId),stakeholderId=followupText(input.stakeholderId),scope=await stakeholderScope(db,actor);
  await requireStakeholderProject(db,scope,projectId);await followupPerson(db,scope,projectId,stakeholderId);
  const project=await getReadableProjectHub(actor.username,scope.effectiveRole,projectId,scope);
  if(!project)throw expectedHttpError('resource_not_found');
  const links=await db.prepare('SELECT task_id,strategy_id,project_version FROM project_stakeholder_tasks WHERE account_group_id=? AND project_id=? AND stakeholder_id=?').bind(scope.accountGroupId,projectId,stakeholderId).all<{task_id:string;strategy_id:string;project_version:number}>();
  const tasks:StakeholderTaskResult[]=[];
  for(const link of links.results){
    const task=project.actions.find(item=>item.id===link.task_id);if(!task)continue;
    let strategyId:string|null=link.strategy_id;
    try{await getStakeholderStrategy(db,actor,{projectId,runId:link.strategy_id});}
    catch(error){if([403,404].includes(Number((error as {status?:number}).status)))strategyId=null;else throw error;}
    tasks.push({projectId,taskId:task.id,projectVersion:link.project_version,task,strategyId});
  }
  const candidates=await db.prepare(`SELECT u.username,COALESCE(NULLIF(u.display_name,''),u.username) AS displayName FROM forge_users u WHERE u.status='active' AND
    (EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(u.username) AND m.status='active') OR lower(u.username)=lower(?)) ORDER BY u.username`)
    .bind(scope.accountGroupId,projectId,scope.actorUsername).all<{username:string;displayName:string}>();
  const assignees:typeof candidates.results=[];
  for(const candidate of candidates.results){const check=followupAssigneePredicate(scope,projectId,candidate.username);if(await db.prepare(`SELECT 1 WHERE ${check.sql}`).bind(...check.bindings).first())assignees.push(candidate);}
  await requireStakeholderProject(db,await stakeholderScope(db,actor),projectId);
  return {projectVersion:project.version,milestones:project.milestones,assignees,tasks};
}
export async function createStakeholderTask(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderTaskResult>{
  const raw=followupInput(value,['projectId','stakeholderId','strategyId','strategyRevision','milestoneId','projectVersion','assignedTo','title','detail','dueDate','requestKey']);
  const input={projectId:followupText(raw.projectId),stakeholderId:followupText(raw.stakeholderId),strategyId:followupText(raw.strategyId),strategyRevision:followupRevision(raw.strategyRevision),
    milestoneId:followupText(raw.milestoneId),projectVersion:followupRevision(raw.projectVersion),assignedTo:followupText(raw.assignedTo),title:followupText(raw.title,180),detail:followupText(raw.detail,2000),dueDate:followupText(raw.dueDate,10),requestKey:followupText(raw.requestKey,128)};
  if(!/^\d{4}-\d{2}-\d{2}$/u.test(input.dueDate)||!Number.isFinite(Date.parse(input.dueDate))||new Date(input.dueDate).toISOString().slice(0,10)!==input.dueDate)throw expectedHttpError('invalid_request');
  const digest=await strategyDigest(input);
  let scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
  const replay=async()=>{
    scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
    const prior=await followupReplay(db,scope,'strategy-task',input.requestKey,digest);if(!prior)return null;
    const result=(await getStakeholderTaskContext(db,actor,{projectId:input.projectId,stakeholderId:input.stakeholderId})).tasks.find(item=>item.taskId===prior.id);
    if(!result)throw expectedHttpError('state_conflict');return result;
  };
  const prior=await replay();if(prior)return prior;
  try{
  const person=await followupPerson(db,scope,input.projectId,input.stakeholderId);
  const strategy=await getStakeholderStrategy(db,actor,{projectId:input.projectId,runId:input.strategyId});
  if(strategy.stakeholderId!==input.stakeholderId)throw expectedHttpError('invalid_request');
  if(strategy.status!=='completed'||strategy.revision!==input.strategyRevision||!strategy.inputFreshness.fresh)throw expectedHttpError('state_conflict');
  const project=await getReadableProjectHub(actor.username,scope.effectiveRole,input.projectId,scope);
  if(!project)throw expectedHttpError('resource_not_found');
  if(project.version!==input.projectVersion)throw expectedHttpError('state_conflict');
  if(project.actions.length>=60||!project.milestones.some(item=>item.id===input.milestoneId))throw expectedHttpError('invalid_request');
  const assignee=await requireFollowupAssignee(db,scope,input.projectId,input.assignedTo),now=new Date().toISOString();
  const task:ProjectAction={id:crypto.randomUUID(),task:input.title,deliverable:input.detail,owner:input.assignedTo,startDate:'',dueDate:input.dueDate,milestoneId:input.milestoneId,dependsOn:[],progress:0,status:'todo',sourceType:'project',sourceId:project.id,itemType:'task'};
  const {saved,statements}=await prepareProjectHubUpdate(db,scope,{...project,actions:[...project.actions,task],updatedAt:now},
    project.version,new Map(project.actions.map(action=>[action.id,action])));
  const source=await strategyRow(db,scope,input.projectId,input.strategyId);
  const checks=[...followupChecks(db,scope,input.projectId,person),assignee,stakeholderPredicateCheck(db,strategyGuard(scope,source,true,true)),
    stakeholderPredicateCheck(db,{sql:"EXISTS(SELECT 1 FROM project_stakeholder_strategies WHERE account_group_id=? AND project_id=? AND id=? AND revision=? AND status='completed')",bindings:[scope.accountGroupId,input.projectId,input.strategyId,input.strategyRevision]})];
  statements.push(db.prepare('INSERT INTO project_stakeholder_tasks(account_group_id,project_id,stakeholder_id,task_id,strategy_id,strategy_revision,project_version,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(scope.accountGroupId,input.projectId,input.stakeholderId,task.id,input.strategyId,input.strategyRevision,saved.version,now),followupReceipt(db,scope,input.projectId,'strategy-task',input.requestKey,digest,task.id,now));
  await runCurrentProjectManagementBatch(db,{projectId:input.projectId,username:actor.username,role:scope.effectiveRole,scope,expectedVersion:input.projectVersion,actionIds:saved.actions.map(item=>item.id),checks},statements);
  return {projectId:input.projectId,taskId:task.id,projectVersion:saved.version,task,strategyId:input.strategyId};
  }catch(error){const raced=await replay();if(raced)return raced;if(error instanceof ProjectConflictError)throw expectedHttpError('state_conflict');throw error;}
}
