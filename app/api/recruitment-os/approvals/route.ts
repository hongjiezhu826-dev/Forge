import {env} from 'cloudflare:workers';
import {NextRequest,NextResponse} from 'next/server';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../../auth/singleUserAuth';
import {requireTenantScope} from '../../../auth/accountGroupContext';
import {DomainError,errorResponse,expectedHttpError} from '../../../../lib/server/httpErrors';
import {submitOfferApproval,decideOfferApproval,revokeOfferApproval,listOfferApprovals,listOfferApprovers,getOfferApprovalPolicy,updateOfferApprovalPolicy,getOfferApproval} from '../../../../db/recruitment/offerApprovals';
import {runRecruitmentAction} from '../../../../db/recruitmentOperatingSystem';
import {hasOwnerPermissions} from '../../../auth/roles';
import type {SubmitInput,DecideInput,RevokeInput} from '../../../../db/recruitment/offerApprovalTypes';
export const runtime='edge';
const route='/api/recruitment-os/approvals';
export async function GET(request:NextRequest){
 const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
 try{
  const scope=requireTenantScope(session),db=env.DB,applicationId=request.nextUrl.searchParams.get('applicationId')||'';
  if(!applicationId)throw expectedHttpError('invalid_request');
  const approvals=await listOfferApprovals(db,scope,applicationId),approvers=await listOfferApprovers(db,scope,applicationId);
  const profiles=await db.prepare("SELECT p.id,p.version FROM recruitment_job_profile_versions p JOIN recruitment_applications a ON a.account_group_id=p.account_group_id AND a.requisition_id=p.requisition_id WHERE a.account_group_id=? AND a.id=? AND p.status='published' ORDER BY p.version DESC").bind(scope.accountGroupId,applicationId).all<{id:string;version:number}>();
  return NextResponse.json({approvals,approvers,profiles:profiles.results,policy:await getOfferApprovalPolicy(db,scope),canManagePolicy:hasOwnerPermissions(scope.effectiveRole)},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse({request,route,error,fallbackCode:'OFFER_APPROVAL_UNAVAILABLE',fallbackMessage:'录用审批暂时不可用。'});}
}
export async function POST(request:NextRequest){
 const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
 try{
  const scope=requireTenantScope(session),db=env.DB,body=await request.json() as {action:string;input:Record<string,unknown>};
  if(!body.input||typeof body.input!=='object'||Array.isArray(body.input))throw expectedHttpError('invalid_request');
  let result:unknown;
  switch(body.action){
   case 'save-draft':throw new DomainError({code:'OFFER_DRAFT_RETIRED',status:410,publicMessage:'旧版录用草稿已停用，请使用录用通知书。',reasonCode:'offer_draft_retired'});
   case 'submit':result=await submitOfferApproval(db,scope,body.input as SubmitInput);break;
   case 'decide':result=await decideOfferApproval(db,scope,body.input as DecideInput);break;
   case 'revoke':result=await revokeOfferApproval(db,scope,body.input as RevokeInput);break;
   case 'policy':result=await updateOfferApprovalPolicy(db,scope,body.input as Parameters<typeof updateOfferApprovalPolicy>[2]);break;
   case 'record-sent':{
    const approval=body.input.approvalId?await getOfferApproval(db,scope,String(body.input.approvalId)):null;
    const applicationId=approval?.applicationId||String(body.input.applicationId||'');
    if(!approval){if((await getOfferApprovalPolicy(db,scope)).enforcementEnabledAt)throw expectedHttpError('state_conflict');await listOfferApprovals(db,scope,applicationId);}
    result=await runRecruitmentAction({username:scope.actorUsername,userId:scope.actorUserId,role:scope.effectiveRole,accountGroup:scope},'create_decision',{
     applicationId,decision:'offer',rationale:'已人工确认 Offer 发放时间与证据',evidence:body.input.evidence,
     sentAt:body.input.sentAt,approvalId:approval?.id,expectedApprovalVersion:body.input.expectedVersion,
    });break;
   }
   default:throw expectedHttpError('invalid_request');
  }
  return NextResponse.json({result},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse({request,route,error,fallbackCode:'OFFER_APPROVAL_FAILED',fallbackMessage:'录用审批操作未完成，请刷新后重试。'});}
}
