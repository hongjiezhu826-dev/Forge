import type {FeishuActorContext} from '../lib/feishu/contracts';
import type {FeishuCardContent,FeishuConfig} from '../lib/server/feishuClient';
import type {FeishuIntegrationHandler} from '../worker/feishuIntegrationJobs';
import {DomainError,expectedHttpError} from '../lib/server/httpErrors';
import {validateDecisionComment} from './recruitment/offerApprovalPolicy';
import type {OfferApprovalDecision,OfferApprovalStatus} from './recruitment/offerApprovalTypes';
import {revalidateFeishuActorScope} from './feishuActorScope';
import {acceptFeishuWork} from './feishuInbound';
import {queueFeishuResult} from './feishuResultOutbox';
import {isFeishuFeatureAllowed} from './feishuFeaturePolicy';
import {getRuntimeEnv} from '../app/runtimeEnv';
import {readFeishuCapabilities} from '../lib/feishu/features';
export type RecruitmentCardSubmission={approvalId:string;expectedVersion:number;decision:OfferApprovalDecision;comment:string;requestKey:string};
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw expectedHttpError('invalid_request');return v as Record<string,unknown>;}
async function hash(v:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export function parseRecruitmentCardSubmission(value:unknown,formValue:unknown):RecruitmentCardSubmission{
 const v=object(value),form=object(formValue),version=Number(v.expectedVersion);
 if(v.action!=='recruitment-decision'||typeof v.approvalId!=='string'||!v.approvalId||v.approvalId.length>200||!Number.isSafeInteger(version)||version<1||typeof v.requestKey!=='string'||!v.requestKey||v.requestKey.length>200)throw expectedHttpError('invalid_request');
 const decision=form.decision as OfferApprovalDecision,comment=validateDecisionComment(decision,form.comment===undefined?'':form.comment as string);
 return {approvalId:v.approvalId,expectedVersion:version,decision,comment,requestKey:v.requestKey};
}
export function recruitmentApprovalCard(input:{id:string;version:number;status:OfferApprovalStatus;expiresAt:string;applicationId?:string}):FeishuCardContent{
 const labels={pending:'待审批',approved:'审批通过，可按批准版本发 Offer',returned:'已退回，请回站补充',rejected:'本轮方案已拒绝',revoked:'已撤销',expired:'已过期'};
 const card:FeishuCardContent={title:'FORGE · 录用审批',detail:`审批编号：${input.id}\n状态：${labels[input.status]}\n有效期：${input.expiresAt}`,path:`/recruitment?view=interviews&approvalId=${encodeURIComponent(input.id)}${input.applicationId?'&applicationId='+encodeURIComponent(input.applicationId):''}`};
 if(input.status==='pending')return {...card,decisionForm:{value:{action:'recruitment-decision',approvalId:input.id,expectedVersion:String(input.version),requestKey:`${input.id}:${input.version}`},decisionName:'decision',commentName:'comment',submitText:'确认提交决定'}};
 return card;
}
function unavailableDecisionCard(input:Parameters<typeof recruitmentApprovalCard>[0]):FeishuCardContent{
 const card=recruitmentApprovalCard(input);
 return {title:'FORGE · 录用审批决定未生效',detail:`审批编号：${input.id}\n本次决定未生效，审批状态、版本或有效期可能已变化。请回本站查看当前记录。`,path:card.path};
}
export async function acceptFeishuRecruitmentDecision(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,value:unknown,formValue:unknown){
 const current=await revalidateFeishuActorScope(db,config,actor);if(!current)throw expectedHttpError('access_denied');
 if(!await isFeishuFeatureAllowed(db,current.scope,'recruitment-approval',readFeishuCapabilities(getRuntimeEnv)['recruitment-approval']))throw expectedHttpError('access_denied');
 const input=parseRecruitmentCardSubmission(value,formValue),{getOfferApproval}=await import('./recruitment/offerApprovals');
 const approval=await getOfferApproval(db,current.scope,input.approvalId);
 if(approval.approverUserId!==current.scope.actorUserId)throw expectedHttpError('access_denied');
 const dedupeKey=await hash(JSON.stringify({approval:input.approvalId,version:input.expectedVersion,actor:current.scope.actorUserId,decision:input.decision,comment:input.comment}));
 return acceptFeishuWork(db,current,{kind:'recruitment-decision',resourceId:input.approvalId,dedupeKey,payload:{...input,requestKey:dedupeKey}});
}
export async function executeFeishuRecruitmentDecision(db:D1Database,config:FeishuConfig,actor:FeishuActorContext,input:RecruitmentCardSubmission,workId:string):Promise<void>{
 const current=await revalidateFeishuActorScope(db,config,actor);if(!current)throw expectedHttpError('access_denied');
 const {decideOfferApproval}=await import('./recruitment/offerApprovals');
 const view=await decideOfferApproval(db,current.scope,input);
 await queueFeishuResult(db,current,{workId,resourceId:input.approvalId,target:{kind:'p2p',openId:current.openId},purpose:'result',card:recruitmentApprovalCard(view)});
}
export function createRecruitmentApprovalHandler(db:D1Database):FeishuIntegrationHandler{return {
 feature:'recruitment-approval',
 async execute({config,actor,work}){
  try{await executeFeishuRecruitmentDecision(db,config,actor,work.payload as RecruitmentCardSubmission,work.id);return {kind:'completed',resultRef:work.resourceId};}
  catch(error){
   if(error instanceof DomainError&&[400,403,404,409].includes(error.status)){
    if([400,409].includes(error.status)){
     const {getOfferApproval}=await import('./recruitment/offerApprovals');
     const view=await getOfferApproval(db,actor.scope,work.resourceId).catch(()=>null);
     if(view?.approverUserId===actor.scope.actorUserId)await queueFeishuResult(db,actor,{workId:work.id,resourceId:work.resourceId,target:{kind:'p2p',openId:actor.openId},purpose:'error',card:unavailableDecisionCard(view)});
    }
    return {kind:'blocked',errorCode:error.code};
   }
   throw error;
  }
 },
 async resolveResult(actor,resourceId,target,purpose){
  if(target.kind!=='p2p'||target.openId!==actor.openId)return null;
  try{const {getOfferApproval}=await import('./recruitment/offerApprovals');const view=await getOfferApproval(db,actor.scope,resourceId);if(view.approverUserId!==actor.scope.actorUserId)return null;return purpose==='error'?unavailableDecisionCard(view):recruitmentApprovalCard(view);}catch{return null;}
 },
 async visiblePath(actor,work){try{const {getOfferApproval}=await import('./recruitment/offerApprovals');const view=await getOfferApproval(db,actor.scope,work.resourceId);return recruitmentApprovalCard(view).path;}catch{return null;}},
};}
