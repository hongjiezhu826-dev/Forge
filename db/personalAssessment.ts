import { requireAssessmentOwner } from './assessmentAccess';
import {revalidateTenantScope} from '../app/auth/accountGroupContext';
import type {AssessmentResultExport,AssessmentResultSummary} from '../lib/assessment/resultExport';
import type {TenantScope} from './accountGroupTypes';
import {tenantMutationGuard} from './tenantScope';
import {runTenantTransaction} from './tenantTransactions';
import {prepareTenantUserSummaryInvalidation} from './userSummaryInvalidation';
import {ASSESSMENT_SOURCE} from '../lib/operations/workItemPolicy';
import {completeDirectoryInvitation} from './talentMap/assessmentDirectory';
import {DomainError,expectedHttpError} from '../lib/server/httpErrors';
import {splitAssessmentReport} from '../lib/server/assessmentValidity';
import {assessmentFailure} from '../lib/server/assessmentFailure';
import {logServerEvent} from '../lib/server/safeLogger';
import {requiresInterview,ASSESSMENT_MODEL,isRandomForm,PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,currentAnswers,hasInterview,maxFollowUpsFor,maxTopicFollowUpsFor,narrativeQuestionsFor,parseAnswers,questionsFor,scoreAnswers,type AssessmentAnswers,type AssessmentQuestionDraft,type AssessmentRecord,type AssessmentSummary} from '../lib/assessment/contracts';

type Row={id:string;version:number;status:AssessmentRecord['status'];instrument_version:string;answers_json:string;report_json:string;model:string;error:string;started_at:string;created_at:string;updated_at:string;run_token:string;lease_until:string;provider_started:number;attempts:number};
const TABLE='personal_potential_assessments';
const controllers=new Map<string,AbortController>();
const workKey=(scope:TenantScope,id:string)=>`${scope.accountGroupId}:${scope.actorUserId}:${id}`;
const invalid=(message:string)=>new DomainError({code:'ASSESSMENT_INPUT_INVALID',status:400,publicMessage:message,reasonCode:'assessment_input_invalid'});
function identity(id:string,version?:number){if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||version!==undefined&&(!Number.isSafeInteger(version)||version<0))throw expectedHttpError('invalid_request');}
function validateAnswers(value:unknown,complete=false){try{return parseAnswers(value,complete);}catch(error){throw invalid(error instanceof Error?error.message:'测评作答无效。');}}
function record(row:Row):AssessmentRecord {
  const answers=parseAnswers(JSON.parse(row.answers_json),false);
  return {id:row.id,version:row.version,status:row.status,instrumentVersion:row.instrument_version,answers,scores:scoreAnswers(answers),
    report:row.report_json?splitAssessmentReport(JSON.parse(row.report_json)).report:null,model:row.model,error:row.error,
    startedAt:row.started_at,createdAt:row.created_at,updatedAt:row.updated_at};
}
async function ownedRow(db:D1Database,scope:TenantScope,id:string):Promise<Row>{
  identity(id);await revalidateTenantScope(db,scope);
  const guard=tenantMutationGuard(scope);
  const row=await db.prepare(`SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND (${guard.sql})`)
    .bind(scope.accountGroupId,scope.actorUserId,id,...guard.bindings).first<Row>();
  if(!row)throw expectedHttpError('resource_not_found');
  return row;
}
async function write(db:D1Database,scope:TenantScope,statement:D1PreparedStatement,required=true){
  await runTenantTransaction(db,scope,[statement],{requiredChanges:required?[0]:[]});
}
export async function getAssessmentAnswers(db:D1Database,scope:TenantScope,id:string):Promise<AssessmentAnswers>{
  const row=await ownedRow(db,scope,id);
  return parseAnswers(JSON.parse(row.answers_json),false);
}
export async function getAssessment(db:D1Database,scope:TenantScope,id:string):Promise<AssessmentRecord>{
  let row=await ownedRow(db,scope,id);
  if(row.status==='analyzing'&&row.lease_until<new Date().toISOString()){
    await write(db,scope,db.prepare(`UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
      WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND lease_until<?`)
      .bind('本次分析已中断或超时，作答已保留，可以重试。',new Date().toISOString(),scope.accountGroupId,scope.actorUserId,id,row.run_token,new Date().toISOString()),false);
    row=await ownedRow(db,scope,id);
  }
  return record(row);
}
export async function listAssessments(db:D1Database,scope:TenantScope,offset=0):Promise<{items:AssessmentSummary[];total:number;activeId:string|null}>{
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000)throw expectedHttpError('invalid_request');
  await revalidateTenantScope(db,scope);const guard=tenantMutationGuard(scope);
  const clause=`account_group_id=? AND user_id=? AND (${guard.sql})`,bindings=[scope.accountGroupId,scope.actorUserId,...guard.bindings];
  const rows=await db.prepare(`SELECT id,version,status,created_at,updated_at,started_at FROM ${TABLE} WHERE ${clause} ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET ?`).bind(...bindings,offset).all<Row>();
  const total=Number(await db.prepare(`SELECT count(*) FROM ${TABLE} WHERE ${clause}`).bind(...bindings).first('count(*)'));
  const activeId=await db.prepare(`SELECT id FROM ${TABLE} WHERE ${clause} AND status<>'completed' LIMIT 1`).bind(...bindings).first<string>('id');
  return {items:rows.results.map(r=>({id:r.id,version:r.version,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at,startedAt:r.started_at})),total,activeId};
}
async function ownerResultSource(db:D1Database,scope:TenantScope){
  const guard=await requireAssessmentOwner(db,scope);
  return {
    sql:`FROM ${TABLE} a JOIN forge_users u ON u.id=a.user_id
      WHERE a.account_group_id=? AND a.status='completed' AND (${guard.sql})`,
    bindings:[scope.accountGroupId,...guard.bindings],
  };
}

export async function listAssessmentSummariesForOwner(db:D1Database,scope:TenantScope,offset:number,q:string):Promise<{items:AssessmentResultSummary[];total:number}>{
  const {sql,bindings}=await ownerResultSource(db,scope);
  const source=q?`${sql} AND (instr(lower(u.display_name),lower(?))>0 OR instr(lower(u.username),lower(?))>0)`:sql;
  if(q)bindings.push(q,q);
  const [page,count]=await db.batch([
    db.prepare(`SELECT a.id,coalesce(nullif(u.display_name,''),u.username) AS displayName,u.username,
      a.updated_at AS completedAt,a.instrument_version AS instrumentVersion ${source}
      ORDER BY a.updated_at DESC,a.id DESC LIMIT 20 OFFSET ?`).bind(...bindings,offset),
    db.prepare(`SELECT count(*) AS total ${source}`).bind(...bindings),
  ]);
  return {items:page.results as AssessmentResultSummary[],total:(count.results[0] as {total:number}).total};
}

async function removeWithInterviews(db:D1Database,scope:TenantScope,id:string,remove:D1PreparedStatement){
  await runTenantTransaction(db,scope,[
    remove,
    db.prepare("DELETE FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='assessment-interview' AND entity_id=?")
      .bind(scope.accountGroupId,id),
  ],{requiredChanges:[0]});
}
export async function deleteAssessmentForOwner(db:D1Database,scope:TenantScope,id:string,completedAt:string){
  identity(id);
  const {sql,bindings}=await ownerResultSource(db,scope);
  await removeWithInterviews(db,scope,id,db.prepare(`DELETE FROM ${TABLE}
    WHERE account_group_id=? AND id=? AND status='completed' AND updated_at=?
      AND EXISTS(SELECT 1 ${sql} AND a.id=?)`)
    .bind(scope.accountGroupId,id,completedAt,...bindings,id));
}

export async function getAssessmentResultForOwner(db:D1Database,scope:TenantScope,id:string):Promise<AssessmentResultExport>{
  identity(id);
  const [item]=await listAssessmentResultsForOwner(db,scope,{includeAnswers:true,id});
  if(!item)throw expectedHttpError('resource_not_found');
  return item;
}

export async function listAssessmentResultsForOwner(db:D1Database,scope:TenantScope,options:{includeAnswers?:boolean;id?:string}={}):Promise<AssessmentResultExport[]>{
  const {sql,bindings}=await ownerResultSource(db,scope);
  if(options.id!==undefined)bindings.push(options.id);
  // The default archive never selects raw answers. Scores come only from the stored report.
  const rows=await db.prepare(`SELECT a.id,a.user_id,u.username,u.display_name,a.version,a.instrument_version,
    a.report_json,a.model,a.started_at,a.created_at,a.updated_at${options.includeAnswers?',a.answers_json':''}
    ${sql}${options.id!==undefined?' AND a.id=?':''}
    ORDER BY a.updated_at DESC,a.id DESC`)
    .bind(...bindings)
    .all<Pick<Row,'id'|'version'|'instrument_version'|'report_json'|'model'|'started_at'|'created_at'|'updated_at'>&{user_id:string;username:string;display_name:string;answers_json?:string}>();
  return rows.results.map(row=>{
    // Keep the report when historical answers are unreadable or belong to a different form.
    const answers=(()=>{
      if(!options.includeAnswers||!row.answers_json)return undefined;
      let parsed:AssessmentAnswers;
      try{parsed=parseAnswers(JSON.parse(row.answers_json),false);}catch{return undefined;}
      if(parsed.instrumentVersion!==row.instrument_version)return undefined;
      // Only the respondent's copy retains interview planning and prior choice snapshots.
      delete parsed.questionPlans;
      return parsed;
    })();
    const {report,ownerDeviation}=splitAssessmentReport(JSON.parse(row.report_json));
    return {
      ...(options.id!==undefined&&ownerDeviation?{deviation:ownerDeviation}:{}),
      id:row.id,userId:row.user_id,username:row.username,displayName:row.display_name||row.username,
      version:row.version,instrumentVersion:row.instrument_version,model:row.model,
      startedAt:row.started_at,createdAt:row.created_at,completedAt:row.updated_at,
      report,
      ...(answers?{answers}:{}),
    };
  });
}
export async function assessmentActivity(db:D1Database,scope:TenantScope):Promise<(AssessmentSummary&{error:string})|null>{
  await revalidateTenantScope(db,scope);const guard=tenantMutationGuard(scope);
  const row=await db.prepare(`SELECT id FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND started_at<>'' AND (${guard.sql}) ORDER BY started_at DESC LIMIT 1`)
    .bind(scope.accountGroupId,scope.actorUserId,...guard.bindings).first<{id:string}>();
  if(!row)return null;
  const item=await getAssessment(db,scope,row.id);
  if(item.status!=='analyzing'&&Date.parse(item.updatedAt)<Date.now()-86400000)return null;
  return {id:item.id,version:item.version,status:item.status,createdAt:item.createdAt,updatedAt:item.updatedAt,startedAt:item.startedAt,error:item.error};
}
export async function saveAssessment(db:D1Database,scope:TenantScope,input:{id:string;expectedVersion:number;answers:unknown}):Promise<AssessmentRecord>{
  identity(input.id,input.expectedVersion);const answers=validateAnswers(input.answers),payload=JSON.stringify(answers),now=new Date().toISOString();
  await revalidateTenantScope(db,scope);
  if(input.expectedVersion===0){
    if(!requiresInterview(answers.instrumentVersion)&&answers.instrumentVersion!==PREVIOUS_INTERVIEW_ASSESSMENT_VERSION)throw invalid('题目已更新，请刷新后开始新版测评。原作答仍保留。');
    const existing=await db.prepare(`SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=?`).bind(scope.accountGroupId,scope.actorUserId,input.id).first<Row>();
    if(existing){if(existing.version===1&&existing.status==='draft'&&existing.answers_json===payload)return record(existing);throw expectedHttpError('state_conflict');}
    try{await write(db,scope,db.prepare(`INSERT INTO ${TABLE}(account_group_id,user_id,id,instrument_version,answers_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId,scope.actorUserId,input.id,answers.instrumentVersion,payload,now,now));}
    catch(error){if(error instanceof Error&&/UNIQUE constraint/.test(error.message))throw new DomainError({code:'ASSESSMENT_ACTIVE_EXISTS',status:409,reasonCode:'assessment_active_exists',publicMessage:'你已有未完成的测评，请先继续或删除该测评。'});throw error;}
  }else{
    const row=await ownedRow(db,scope,input.id);
    if(answers.instrumentVersion!==row.instrument_version)throw invalid('题目版本已变化，请刷新后继续。');
    const saved=parseAnswers(JSON.parse(row.answers_json),false);
    if(JSON.stringify(saved.scenarioIds)!==JSON.stringify(answers.scenarioIds))throw invalid('本次测评的题目和顺序已固定，请刷新后继续。');
    if(JSON.stringify(answers.legacyRatings??{})!==JSON.stringify(saved.legacyRatings??{}))throw invalid('旧版作答已归档，不能修改。');
    await write(db,scope,db.prepare(`UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=? WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`)
      .bind(payload,now,scope.accountGroupId,scope.actorUserId,input.id,input.expectedVersion));
  }
  return getAssessment(db,scope,input.id);
}
export async function upgradeAssessment(db:D1Database,scope:TenantScope,id:string,expectedVersion:number):Promise<AssessmentRecord>{
  identity(id,expectedVersion);const row=await ownedRow(db,scope,id);
  if(row.version!==expectedVersion||!['draft','failed'].includes(row.status))throw expectedHttpError('state_conflict');
  if(requiresInterview(row.instrument_version)||row.instrument_version===PREVIOUS_INTERVIEW_ASSESSMENT_VERSION)return record(row);
  const answers=currentAnswers(parseAnswers(JSON.parse(row.answers_json),false));
  await write(db,scope,db.prepare(`UPDATE ${TABLE} SET instrument_version=?,answers_json=?,version=version+1,status='draft',error='',updated_at=? WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`)
    .bind(answers.instrumentVersion,JSON.stringify(answers),new Date().toISOString(),scope.accountGroupId,scope.actorUserId,id,expectedVersion));
  return getAssessment(db,scope,id);
}
export type AssessmentJob={item:AssessmentRecord;token:string};
export async function startAssessment(db:D1Database,scope:TenantScope,id:string,expectedVersion:number):Promise<AssessmentJob>{
  identity(id,expectedVersion);const row=await ownedRow(db,scope,id);
  if(row.status==='analyzing')return {item:await getAssessment(db,scope,id),token:row.run_token};
  if(row.version!==expectedVersion||!['draft','failed'].includes(row.status))throw expectedHttpError('state_conflict');
  validateAnswers(JSON.parse(row.answers_json),true);
  if(row.attempts>=10)throw invalid('该测评已尝试分析 10 次，请保留作答并联系管理员检查 AI 服务。');
  const token=crypto.randomUUID(),now=new Date().toISOString();
  await write(db,scope,db.prepare(`UPDATE ${TABLE} SET status='analyzing',version=version+1,run_token=?,lease_until=?,provider_started=0,attempts=attempts+1,error='',model=?,started_at=?,updated_at=?
    WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`)
    .bind(token,new Date(Date.now()+1200000).toISOString(),ASSESSMENT_MODEL,now,now,scope.accountGroupId,scope.actorUserId,id,expectedVersion));
  return {item:await getAssessment(db,scope,id),token};
}
export async function cancelAssessment(db:D1Database,scope:TenantScope,id:string,expectedVersion:number):Promise<AssessmentRecord>{
  identity(id,expectedVersion);const row=await ownedRow(db,scope,id);
  if(row.status==='draft'&&row.version===expectedVersion+1)return record(row);
  await write(db,scope,db.prepare(`UPDATE ${TABLE} SET status='draft',version=version+1,run_token='',lease_until='',error='',updated_at=? WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status='analyzing'`)
    .bind(new Date().toISOString(),scope.accountGroupId,scope.actorUserId,id,expectedVersion));
  controllers.get(workKey(scope,id))?.abort();
  return getAssessment(db,scope,id);
}
export async function deleteAssessment(db:D1Database,scope:TenantScope,id:string,expectedVersion:number):Promise<void>{
  identity(id,expectedVersion);await ownedRow(db,scope,id);
  await removeWithInterviews(db,scope,id,db.prepare(`DELETE FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status<>'analyzing'`).bind(scope.accountGroupId,scope.actorUserId,id,expectedVersion));
}
export async function executeAssessment(db:D1Database,scope:TenantScope,job:AssessmentJob,provider:(answers:AssessmentAnswers,signal:AbortSignal)=>Promise<unknown>):Promise<void>{
  const id=job.item.id,key=workKey(scope,id),controller=new AbortController();
  let claimed=false,stage:'generation'|'storage'='generation';
  try{
    const row=await ownedRow(db,scope,id);
    if(row.status!=='analyzing'||row.run_token!==job.token||row.provider_started||row.lease_until<new Date().toISOString())return;
    const claim=await runTenantTransaction(db,scope,[db.prepare(`UPDATE ${TABLE} SET provider_started=1 WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND provider_started=0`)
      .bind(scope.accountGroupId,scope.actorUserId,id,job.token)],{requiredChanges:[0]});
    if(!claim.length)return;
    claimed=true;
    controllers.set(key,controller);
    const answers=parseAnswers(JSON.parse(row.answers_json),true);
    const {report,ownerDeviation}=splitAssessmentReport(await provider(answers,controller.signal));
    const output={...report,ownerDeviation};
    stage='storage';
    const now=new Date().toISOString();
    await runTenantTransaction(db,scope,[
      db.prepare(`UPDATE ${TABLE} SET status='completed',report_json=?,version=version+1,run_token='',lease_until='',updated_at=?
      WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND lease_until>?`)
        .bind(JSON.stringify(output),now,scope.accountGroupId,scope.actorUserId,id,job.token,now),
      db.prepare(`UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1
        WHERE changes()=1 AND account_group_id=? AND source_type=? AND source_id=? AND lower(assigned_to)=lower(?)
        AND deleted_at='' AND status='pending' AND created_at<=?
        AND (coalesce(json_extract(metadata,'$.assessmentScope'),'fulfillment')='fulfillment'
          OR (json_extract(metadata,'$.assessmentScope')='both' AND EXISTS(
            SELECT 1 FROM potential_ceiling_assessments c
            WHERE c.account_group_id=forge_action_items.account_group_id AND c.user_id=? AND c.status='completed' AND c.updated_at>=forge_action_items.created_at
          )))`)
        .bind(now,scope.accountGroupId,ASSESSMENT_SOURCE,scope.actorUserId,scope.actorUsername,row.started_at,scope.actorUserId),
      completeDirectoryInvitation(db,scope,row,now),
      prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[scope.actorUsername]}),
    ]);
  }catch(error){
    if(!claimed)return;
    const failure=assessmentFailure(error,stage);
    logServerEvent('error',{event:'assessment.report.failed',requestId:job.token,route:'/api/personal-assessment',outcome:'failed',reasonCode:failure.reasonCode});
    // Never persist prompts, upstream bodies, or exception text as operational errors.
    try{await write(db,scope,db.prepare(`UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
      WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=?`)
      .bind(failure.message,new Date().toISOString(),scope.accountGroupId,scope.actorUserId,id,job.token),false);}catch{/* Account revocation must also stop background writes. */}
  }finally{if(controllers.get(key)===controller)controllers.delete(key);}
}
type QuestionProvider=(answers:AssessmentAnswers,parentId:string,signal:AbortSignal,kind:'main'|'followup')=>Promise<string|AssessmentQuestionDraft>;
async function generateQuestion(answers:AssessmentAnswers,parentId:string,signal:AbortSignal,provider:QuestionProvider,kind:'main'|'followup'):Promise<AssessmentAnswers>{
  const draft=await provider(answers,parentId,signal,kind);
  if(signal.aborted)throw expectedHttpError('state_conflict');
  const question=(typeof draft==='string'?draft:draft?.question)?.trim(),plan=typeof draft==='string'?undefined:draft?.plan;
  if(!question)throw invalid('题目生成未完成，请重试。');
  if(kind==='main')return {
    ...answers,questionTexts:{...answers.questionTexts,[parentId]:question},
    ...(plan?{questionPlans:{...answers.questionPlans,[parentId]:plan}}:{}),
  };
  return {...answers,followUps:[...answers.followUps,{id:`followup-${answers.followUps.length+1}`,parentId,question,answer:''}]};
}

export async function regenerateAssessmentInterview(db:D1Database,scope:TenantScope,id:string,expectedVersion:number,signal:AbortSignal,provider:QuestionProvider):Promise<AssessmentRecord>{
  identity(id,expectedVersion);
  const row=await ownedRow(db,scope,id);
  if(row.version!==expectedVersion||!['draft','failed'].includes(row.status))throw expectedHttpError('state_conflict');
  const answers=parseAnswers(JSON.parse(row.answers_json),false);
  if(questionsFor(answers).some(q=>answers.ratings[q.id]===undefined))throw invalid('请先答完行为题，再重新生成访谈题。');
  if(!hasInterview(answers))throw invalid('还没有访谈题，请先开始访谈。');

  // Later questions depend on earlier answers. Never pass the old thread or its plans to the new round.
  const topics=narrativeQuestionsFor(answers);
  for(const topic of topics)answers[topic.id]='';
  answers.questionTexts={};
  answers.followUps=[];
  delete answers.questionPlans;
  const next=await generateQuestion(answers,topics[0].id,signal,provider,'main');
  const payload=JSON.stringify(validateAnswers(next)),now=new Date().toISOString();
  await runTenantTransaction(db,scope,[
    db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,created_by,created_at)
      SELECT account_group_id,?,'assessment-interview',id,version,answers_json,?,? FROM ${TABLE}
      WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`)
      .bind(crypto.randomUUID(),scope.actorUsername,now,scope.accountGroupId,scope.actorUserId,id,expectedVersion),
    db.prepare(`UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
      WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`)
      .bind(payload,now,scope.accountGroupId,scope.actorUserId,id,expectedVersion),
  ],{requiredChanges:[0,1]});
  return getAssessment(db,scope,id);
}

export async function addAssessmentFollowUp(db:D1Database,scope:TenantScope,id:string,expectedVersion:number,parentId:string,signal:AbortSignal,provider:QuestionProvider,kind:'main'|'followup'='followup'):Promise<AssessmentRecord>{
  identity(id,expectedVersion);
  const row=await ownedRow(db,scope,id);
  if(row.version!==expectedVersion||!['draft','failed'].includes(row.status))throw expectedHttpError('state_conflict');
  const answers=parseAnswers(JSON.parse(row.answers_json),false),topics=narrativeQuestionsFor(answers),parent=topics.find(q=>q.id===parentId);
  const requiredInterview=requiresInterview(answers.instrumentVersion);
  if(isRandomForm(answers.instrumentVersion)&&answers.scenarioIds!.some(id=>answers.ratings[id]===undefined))throw invalid('请先答完本次 36 道情境题，再开始开放访谈。');
  if(!parent)throw invalid('访谈主题无效。');
  if(kind==='main'&&answers.questionTexts[parentId])return record(row);
  if(kind==='main'&&answers[parent.id])throw invalid('这道题已有作答，不能改换问题。');
  if(requiredInterview&&topics.slice(0,topics.findIndex(q=>q.id===parentId)).some(q=>answers[q.id].trim().length<20||answers.followUps.filter(f=>f.parentId===q.id).length!==maxTopicFollowUpsFor(answers)))throw invalid('请先完成前面主题的主问题和两个追问，每个回答至少 20 字。');
  if(kind==='followup'&&answers[parent.id].trim().length<20)throw invalid('请先写下至少二十字的具体回答，再继续追问。');
  if(kind==='followup'&&answers.followUps.length>=maxFollowUpsFor(answers))throw invalid(requiredInterview?'十个追问已全部生成，请完成作答。':'开放题已达到十五个，请继续完成剩余主问题。');
  if(kind==='followup'&&answers.followUps.filter(q=>q.parentId===parentId).length>=maxTopicFollowUpsFor(answers))throw invalid(requiredInterview?'本主题已经追问两个问题，请继续下一个主题。':'本主题已经追问三个问题，请继续下一个主题。');
  if(answers.followUps.some(q=>q.answer.trim().length<20&&(requiredInterview||q.answer!=='暂不回答')))throw invalid(requiredInterview?'请先完成已有追问，每个回答至少 20 字；没有相关经历可以如实说明。':'请先回答已有追问，也可以选择暂不回答。');
  const next=await generateQuestion(answers,parentId,signal,provider,kind);
  return saveAssessment(db,scope,{id,expectedVersion,answers:next});
}
