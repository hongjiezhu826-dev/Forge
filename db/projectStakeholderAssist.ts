import {expectedHttpError} from '../lib/server/httpErrors';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {stakeholderScope,requireStakeholderProject,requireStakeholderManagement,canReadStakeholderPrivateDetails,stakeholderProjectPredicate,stakeholderPredicateCheck,type StakeholderActor} from './projectStakeholderAccess';
import {boundedText,type Fragment,type InterviewSuggestion,type InterviewCandidate,type StageSnapshot} from '../lib/projects/stakeholders/assist';

export async function assistContext(db:D1Database,actor:StakeholderActor,projectId:string){
 const scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,projectId);
 const project=await db.prepare('SELECT name,payload FROM project_hubs WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,projectId).first<{name:string;payload:string}>();
 const people=(await db.prepare("SELECT id,name,org_role AS orgRole,power,support,concern,revision FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND deleted_at='' ORDER BY name,id LIMIT 200").bind(scope.accountGroupId,projectId).all<{id:string;name:string;orgRole:string;power:number;support:number;concern:string;revision:number}>()).results;
 const payload=JSON.parse(project!.payload) as {currentJudgment?:string};
 return {scope,project:{name:project!.name,background:String(payload.currentJudgment??'')},people};
}
export async function reserveAssistCall(db:D1Database,actor:StakeholderActor,projectId:string,kind:string){
 const {scope}=await assistContext(db,actor,projectId),now=new Date().toISOString();
 await runTenantTransaction(db,scope,[db.prepare('INSERT INTO project_stakeholder_assist_usage(account_group_id,project_id,id,actor_id,kind,created_at) VALUES(?,?,?,?,?,?)').bind(scope.accountGroupId,projectId,crypto.randomUUID(),scope.actorUserId,kind,now)],{checks:[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,projectId,true,true)),tenantTransactionCheck(db,'(SELECT count(*) FROM project_stakeholder_assist_usage WHERE account_group_id=? AND actor_id=? AND created_at>?)<30',scope.accountGroupId,scope.actorUserId,new Date(Date.now()-3600000).toISOString())]});
}
export async function listAssistData(db:D1Database,actor:StakeholderActor,projectId:string){
 const scope=await stakeholderScope(db,actor);await requireStakeholderProject(db,scope,projectId);
 const manager=await canReadStakeholderPrivateDetails(db,scope,projectId);
 const snapshots=(await db.prepare('SELECT id,stage,created_at,points_json FROM project_stakeholder_snapshots WHERE account_group_id=? AND project_id=? ORDER BY created_at DESC,project_version DESC').bind(scope.accountGroupId,projectId).all<{id:string;stage:string;created_at:string;points_json:string}>()).results.map(r=>({id:r.id,stage:r.stage,createdAt:r.created_at,points:JSON.parse(r.points_json)} as StageSnapshot));
 const rows=manager?(await db.prepare('SELECT id,status,target_id,target_revision,proposal_json FROM project_stakeholder_interviews WHERE account_group_id=? AND project_id=? ORDER BY created_at DESC,id DESC LIMIT 100').bind(scope.accountGroupId,projectId).all<{id:string;status:string;target_id:string;target_revision:number;proposal_json:string}>()).results:[];
 const candidates:InterviewCandidate[]=rows.map(r=>({...JSON.parse(r.proposal_json),id:r.id,status:r.status,targetId:r.target_id,targetRevision:r.target_revision}));
 return {snapshots,candidates};
}
export async function saveInterviewCandidates(db:D1Database,actor:StakeholderActor,projectId:string,suggestions:InterviewSuggestion[],fragments:Fragment[]){
 const {scope,people}=await assistContext(db,actor,projectId),now=new Date().toISOString();
 const candidates=suggestions.map(s=>{const matched=people.filter(p=>p.name===s.name);return {...s,id:crypto.randomUUID(),status:'pending',targetId:matched.length===1?matched[0].id:'',targetRevision:matched.length===1?matched[0].revision:0,fragmentText:fragments.find(f=>f.id===s.fragmentId)!.text};});
 if(candidates.length)await runTenantTransaction(db,scope,candidates.map(c=>db.prepare('INSERT INTO project_stakeholder_interviews(account_group_id,project_id,id,proposal_json,target_id,target_revision,created_at) VALUES(?,?,?,?,?,?,?)').bind(scope.accountGroupId,projectId,c.id,JSON.stringify(c),c.targetId,c.targetRevision,now)),{checks:[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,projectId,true,true))]});
 return candidates;
}
export async function decideInterview(db:D1Database,actor:StakeholderActor,input:Record<string,unknown>){
 const projectId=boundedText(input.projectId,160),id=boundedText(input.id,160),decision=input.decision;
 if(!['accepted','ignored'].includes(String(decision)))throw expectedHttpError('invalid_request');
 const scope=await stakeholderScope(db,actor);await requireStakeholderManagement(db,scope,projectId);
 const row=await db.prepare('SELECT status,target_id,proposal_json FROM project_stakeholder_interviews WHERE account_group_id=? AND project_id=? AND id=?').bind(scope.accountGroupId,projectId,id).first<{status:string;target_id:string;proposal_json:string}>();
 if(!row)throw expectedHttpError('resource_not_found');
 if(row.status!=='pending'){if(row.status===decision&&(decision==='ignored'||row.target_id===input.targetId))return {ok:true};throw expectedHttpError('state_conflict');}
 const now=new Date().toISOString(),statements:D1PreparedStatement[]=[],checks=[stakeholderPredicateCheck(db,stakeholderProjectPredicate(scope,projectId,true,true))];
 let targetId='';
 if(decision==='accepted'){
  targetId=boundedText(input.targetId,160);if(!Number.isInteger(input.revision))throw expectedHttpError('invalid_request');
  const before=await db.prepare("SELECT power,support,positioned,revision,concern FROM project_stakeholders WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''").bind(scope.accountGroupId,projectId,targetId).first<{power:number;support:number;positioned:number;revision:number;concern:string}>();
  if(!before)throw expectedHttpError('resource_not_found');if(before.revision!==input.revision)throw expectedHttpError('state_conflict');
  const proposal=JSON.parse(row.proposal_json) as InterviewSuggestion;
  const concern=[before.concern,...proposal.concerns.filter(c=>!before.concern.includes(c))].filter(Boolean).join('\n');
  if(concern.length>2000)throw expectedHttpError('invalid_request');
  statements.push(db.prepare("UPDATE project_stakeholders SET power=?,support=?,positioned=1,concern=?,details_visibility=CASE WHEN ? THEN 'managers' ELSE details_visibility END,revision=revision+1,updated_at=? WHERE account_group_id=? AND project_id=? AND id=? AND revision=? AND deleted_at=''").bind(proposal.power,proposal.support,concern,proposal.concerns.length>0?1:0,now,scope.accountGroupId,projectId,targetId,input.revision));
  statements.push(db.prepare("INSERT INTO project_stakeholder_score_history(account_group_id,id,project_id,stakeholder_id,before_power,before_support,before_positioned,after_power,after_support,after_positioned,source,actor_id,actor_username,created_at) VALUES(?,?,?,?,?,?,?,?,?,1,'ai_suggest',?,?,?)").bind(scope.accountGroupId,crypto.randomUUID(),projectId,targetId,before.power,before.support,before.positioned,proposal.power,proposal.support,scope.actorUserId,scope.actorUsername,now));
 }
 statements.push(db.prepare("UPDATE project_stakeholder_interviews SET status=?,target_id=?,decided_at=? WHERE account_group_id=? AND project_id=? AND id=? AND status='pending'").bind(decision,targetId,now,scope.accountGroupId,projectId,id));
 await runTenantTransaction(db,scope,statements,{checks,requiredChanges:decision==='accepted'?[0,2]:[0]});return {ok:true};
}
