import {expectedHttpError} from '../lib/server/httpErrors';
import {communicationCandidate,type CommunicationPlan} from '../lib/projects/stakeholders/communication';
import {strategyDigest} from '../lib/projects/stakeholders/strategy';
import {stakeholderScope,requireStakeholderProject,resolveStakeholderManagementScope,type StakeholderActor} from './projectStakeholderAccess';
import {runTenantTransaction} from './tenantTransactions';
import {followupInput,followupText,followupRevision,followupPerson,followupChecks,requireFollowupAssignee,followupReplay,followupReceipt,SCORE_REVISION_SQL} from './projectStakeholderFollowupAccess';

export async function listStakeholderPlans(db:D1Database,actor:StakeholderActor,value:unknown):Promise<{items:CommunicationPlan[]}>{
  const input=followupInput(value,['projectId','savedOnly']),projectId=followupText(input.projectId),scope=await stakeholderScope(db,actor);
  if(input.savedOnly!==undefined&&typeof input.savedOnly!=='boolean')throw expectedHttpError('invalid_request');
  await requireStakeholderProject(db,scope,projectId);
  const rows=await db.prepare(`SELECT s.id,s.name,s.power,s.support,${SCORE_REVISION_SQL} AS current_score_revision,
    c.revision,c.source_score_revision,c.frequency,c.channel,c.content,c.assignee FROM project_stakeholders s LEFT JOIN project_stakeholder_plans c
    ON c.account_group_id=s.account_group_id AND c.project_id=s.project_id AND c.stakeholder_id=s.id
    WHERE s.account_group_id=? AND s.project_id=? AND s.deleted_at='' ${input.savedOnly?'AND c.revision IS NOT NULL':''} ORDER BY s.name,s.id`)
    .bind(scope.accountGroupId,projectId).all<{id:string;name:string;power:number;support:number;current_score_revision:number;revision:number|null;source_score_revision:number|null;frequency:string;channel:string;content:string;assignee:string}>();
  await requireStakeholderProject(db,await stakeholderScope(db,actor),projectId);
  return {items:rows.results.map(row=>({...communicationCandidate(row),stakeholderId:row.id,name:row.name,
    ...(row.revision?{frequency:row.frequency,channel:row.channel,content:row.content,assignee:row.assignee}:{assignee:''}),
    revision:row.revision??0,sourceScoreRevision:row.source_score_revision??row.current_score_revision,currentScoreRevision:row.current_score_revision,
    needsReview:row.revision!==null&&row.source_score_revision!==row.current_score_revision,saved:row.revision!==null}))};
}
export async function saveStakeholderPlan(db:D1Database,actor:StakeholderActor,value:unknown){
  const raw=followupInput(value,['projectId','stakeholderId','revision','sourceScoreRevision','frequency','channel','content','assignee','requestKey']);
  const input={projectId:followupText(raw.projectId),stakeholderId:followupText(raw.stakeholderId),revision:followupRevision(raw.revision,0),sourceScoreRevision:followupRevision(raw.sourceScoreRevision),
    frequency:followupText(raw.frequency,100),channel:followupText(raw.channel,100),content:followupText(raw.content,2000),assignee:followupText(raw.assignee),requestKey:followupText(raw.requestKey,128)};
  let scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
  const digest=await strategyDigest(input);
  const readCurrent=async()=>{
    scope=await resolveStakeholderManagementScope(db,actor,input.projectId);
    const person=await followupPerson(db,scope,input.projectId,input.stakeholderId);
    if(!person)throw expectedHttpError('resource_not_found');
    const result=(await listStakeholderPlans(db,actor,{projectId:input.projectId,savedOnly:true})).items.find(item=>item.stakeholderId===input.stakeholderId);
    if(!result)throw expectedHttpError('state_conflict');return result;
  };
  if(await followupReplay(db,scope,'plan',input.requestKey,digest))return readCurrent();
  try{
  const person=await followupPerson(db,scope,input.projectId,input.stakeholderId);
  if(person.score_revision!==input.sourceScoreRevision)throw expectedHttpError('state_conflict');
  const assignee=await requireFollowupAssignee(db,scope,input.projectId,input.assignee),now=new Date().toISOString();
  const statement=input.revision===0?db.prepare(`INSERT INTO project_stakeholder_plans(account_group_id,project_id,stakeholder_id,frequency,channel,content,assignee,source_score_revision,revision,updated_at)
    SELECT ?,?,?,?,?,?,?,?,1,? WHERE NOT EXISTS(SELECT 1 FROM project_stakeholder_plans WHERE account_group_id=? AND project_id=? AND stakeholder_id=?)`).bind(scope.accountGroupId,input.projectId,input.stakeholderId,input.frequency,input.channel,input.content,input.assignee,input.sourceScoreRevision,now,scope.accountGroupId,input.projectId,input.stakeholderId):
    db.prepare(`UPDATE project_stakeholder_plans SET frequency=?,channel=?,content=?,assignee=?,source_score_revision=?,revision=revision+1,updated_at=? WHERE account_group_id=? AND project_id=? AND stakeholder_id=? AND revision=?`).bind(input.frequency,input.channel,input.content,input.assignee,input.sourceScoreRevision,now,scope.accountGroupId,input.projectId,input.stakeholderId,input.revision);
  await runTenantTransaction(db,scope,[statement,followupReceipt(db,scope,input.projectId,'plan',input.requestKey,digest,input.stakeholderId,now)],{requiredChanges:[0],checks:[...followupChecks(db,scope,input.projectId,person),assignee]});}
  catch(error){scope=await resolveStakeholderManagementScope(db,actor,input.projectId);if(!await followupReplay(db,scope,'plan',input.requestKey,digest))throw error;}
  return readCurrent();
}
