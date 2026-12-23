import {env} from 'cloudflare:workers';
import {NextRequest} from 'next/server';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../../auth/singleUserAuth';
import {requireTenantScope,revalidateTenantScope} from '../../../auth/accountGroupContext';
import {listAssessmentResultsForOwner} from '../../../../db/personalAssessment';
import {assessmentResultsArchive} from '../../../../lib/server/assessmentResultsArchive';
import {errorResponse,expectedHttpError} from '../../../../lib/server/httpErrors';
import {logServerEvent} from '../../../../lib/server/safeLogger';

export const runtime='edge';
export async function GET(request:NextRequest){
  try{
    const session=await getAuthenticatedUserFromRequest(request);
    if(!session)return unauthorizedResponse(request);
    // Reject any repeated or non-allowlisted value: `include=answers&include=prompts` is invalid.
    const params=[...request.nextUrl.searchParams.entries()];
    if(params.length>1||params.some(([key,value])=>key!=='include'||value!=='answers'))throw expectedHttpError('invalid_request');
    const includeAnswers=params.length===1;
    const scope=requireTenantScope(session);
    const results=await listAssessmentResultsForOwner(env.DB,scope,{includeAnswers});
    const archive=await assessmentResultsArchive(results,{id:scope.accountGroupId,name:scope.accountGroupName},new Date().toISOString(),{includeAnswers});
    // Large archives may take time to build; re-check authorization before releasing the file.
    await revalidateTenantScope(env.DB,scope);
    if(archive.answersIncluded)logServerEvent('info',{event:'assessment.export',requestId:crypto.randomUUID(),route:'/api/personal-assessment/export',outcome:'succeeded',reasonCode:'owner_answers_included'});
    return new Response(archive.bytes.buffer as ArrayBuffer,{headers:{
      'Cache-Control':'private, no-store','Content-Type':'application/zip','X-Content-Type-Options':'nosniff',
      'Content-Disposition':`attachment; filename="assessment-results.zip"; filename*=UTF-8''${encodeURIComponent(archive.filename)}`,
      'X-Assessment-Count':String(archive.count),
      'X-Assessment-Answers':archive.answersIncluded?'included':'excluded',
      'X-Assessment-Answers-Skipped':String(archive.skippedAnswers),
    }});
  }catch(error){
    return errorResponse({request,route:'/api/personal-assessment/export',error,fallbackCode:'ASSESSMENT_EXPORT_FAILED',fallbackMessage:'导出暂未完成，请稍后重试。'});
  }
}
