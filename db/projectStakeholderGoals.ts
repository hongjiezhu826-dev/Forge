import {expectedHttpError} from '../lib/server/httpErrors';
import {strategyDigest} from '../lib/projects/stakeholders/strategy';
import {stakeholderScope,requireStakeholderProject,resolveStakeholderManagementScope,type StakeholderActor} from './projectStakeholderAccess';
import {runTenantTransaction} from './tenantTransactions';
import {followupInput,followupText,followupRevision,followupPerson,followupChecks,followupReplay,followupReceipt} from './projectStakeholderFollowupAccess';

export type StakeholderGoal={stakeholderId:string;targetSupport:number;currentReason:string;revision:number;createdAt:string;updatedAt:string};
function goalScore(value:unknown){if(!Number.isInteger(value)||Number(value)<0||Number(value)>10)throw expectedHttpError('invalid_request');return Number(value);}
function goalReason(value:unknown){if(value===undefined)return '';if(typeof value!=='string'||value.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))throw expectedHttpError('invalid_request');return value.trim();}

export async function getStakeholderGoal(db:D1Database,actor:StakeholderActor,value:unknown):Promise<{goal:StakeholderGoal|null}>{
  const input=followupInput(value,['projectId','stakeholderId']),projectId=followupText(input.projectId),stakeholderId=followupText(input.stakeholderId),scope=await stakeholderScope(db,actor);
  await requireStakeholderProject(db,scope,projectId);await followupPerson(db,scope,projectId,stakeholderId);
  const row=await db.prepare('SELECT stakeholder_id,target_support,current_reason,revision,created_at,updated_at FROM project_stakeholder_goals WHERE account_group_id=? AND project_id=? AND stakeholder_id=?')
    .bind(scope.accountGroupId,projectId,stakeholderId).first<{stakeholder_id:string;target_support:number;current_reason:string;revision:number;created_at:string;updated_at:string}>();
  await requireStakeholderProject(db,await stakeholderScope(db,actor),projectId);
  return {goal:row?{stakeholderId:row.stakeholder_id,targetSupport:row.target_support,currentReason:row.current_reason,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at}:null};
}

export async function saveStakeholderGoal(db:D1Database,actor:StakeholderActor,value:unknown):Promise<StakeholderGoal|null>{
  const raw=followupInput(value,['projectId','stakeholderId','targetSupport','currentReason','revision','requestKey']);
  const input={projectId:followupText(raw.projectId),stakeholderId:followupText(raw.stakeholderId),targetSupport:goalScore(raw.targetSupport),currentReason:goalReason(raw.currentReason),revision:followupRevision(raw.revision,0),requestKey:followupText(raw.requestKey,128)};
  let scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
  const digest=await strategyDigest(input);
  const readCurrent=async()=>{
    scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
    return (await getStakeholderGoal(db,actor,{projectId:input.projectId,stakeholderId:input.stakeholderId})).goal;
  };
  if(await followupReplay(db,scope,'goal',input.requestKey,digest))return readCurrent();
  try{
  const person=await followupPerson(db,scope,input.projectId,input.stakeholderId),now=new Date().toISOString();
  const statement=input.revision===0?db.prepare(`INSERT INTO project_stakeholder_goals(account_group_id,id,project_id,stakeholder_id,target_support,current_reason,revision,created_by,created_at,updated_at)
    SELECT ?,?,?,?,?,?,1,?,?,? WHERE NOT EXISTS(SELECT 1 FROM project_stakeholder_goals WHERE account_group_id=? AND project_id=? AND stakeholder_id=?)`).bind(scope.accountGroupId,crypto.randomUUID(),input.projectId,input.stakeholderId,input.targetSupport,input.currentReason,scope.actorUsername,now,now,scope.accountGroupId,input.projectId,input.stakeholderId):
    db.prepare(`UPDATE project_stakeholder_goals SET target_support=?,current_reason=?,revision=revision+1,updated_at=? WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND revision=?`)
      .bind(input.targetSupport,input.currentReason,now,scope.accountGroupId,input.projectId,input.stakeholderId,input.revision);
  await runTenantTransaction(db,scope,[statement,followupReceipt(db,scope,input.projectId,'goal',input.requestKey,digest,input.stakeholderId,now)],{requiredChanges:[0],checks:followupChecks(db,scope,input.projectId,person)});}
  catch(error){scope=await resolveStakeholderManagementScope(db,actor,input.projectId);if(!await followupReplay(db,scope,'goal',input.requestKey,digest))throw error;}
  return readCurrent();
}
