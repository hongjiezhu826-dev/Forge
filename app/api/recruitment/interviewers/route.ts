import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { listInterviewDirectoryChoices } from '../../../../db/recruitment/interviewDirectory';
import { feishuConfig } from '../../../../lib/server/feishuClient';
import { errorResponse } from '../../../../lib/server/httpErrors';

export async function GET(request:NextRequest) {
  const session=await getAuthenticatedUserFromRequest(request);
  if(!session)return unauthorizedResponse(request);
  try {
    const data=await listInterviewDirectoryChoices(env.DB,requireTenantScope(session),feishuConfig(),request.nextUrl.searchParams.get('applicationId')??'');
    return NextResponse.json(data,{headers:{'Cache-Control':'private, no-store'}});
  } catch(error) {
    return errorResponse({request,route:'/api/recruitment/interviewers',error,fallbackCode:'INTERVIEW_DIRECTORY_FAILED',fallbackMessage:'暂时无法读取企业面试官名单。'});
  }
}
