import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { listRecommendationRecipients } from '../../../../../db/recruitment/recommendations';
import { feishuConfig } from '../../../../../lib/server/feishuClient';
import { errorResponse } from '../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);try{return NextResponse.json({ok:true,data:await listRecommendationRecipients(env.DB,requireTenantScope(session),feishuConfig(),request.nextUrl.searchParams.get('applicationId')??'')},{headers:{'Cache-Control':'private, no-store'}});}catch(error){return errorResponse({request,route:'/api/recruitment/recommendations/recipients',error,fallbackCode:'RECOMMENDATION_RECIPIENTS_FAILED',fallbackMessage:'暂时无法读取可接收飞书推荐的人员。'});}}
