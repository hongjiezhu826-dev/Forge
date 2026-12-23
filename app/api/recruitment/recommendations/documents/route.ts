import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { listRecommendationDocuments } from '../../../../../db/recruitment/recommendations';
import { errorResponse } from '../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);try{return NextResponse.json({ok:true,data:await listRecommendationDocuments(env.DB,requireTenantScope(session),request.nextUrl.searchParams.get('applicationId')??'')},{headers:{'Cache-Control':'private, no-store'}});}catch(error){return errorResponse({request,route:'/api/recruitment/recommendations/documents',error,fallbackCode:'RECOMMENDATION_DOCUMENTS_FAILED',fallbackMessage:'暂时无法读取可推送的候选人简历附件。'});}}
