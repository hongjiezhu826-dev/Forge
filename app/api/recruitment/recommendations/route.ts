import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { createRecommendation, listRecommendations } from '../../../../db/recruitment/recommendations';
import { feishuConfig } from '../../../../lib/server/feishuClient';
import { errorResponse } from '../../../../lib/server/httpErrors';
export const runtime='edge';
const route='/api/recruitment/recommendations',headers={'Cache-Control':'private, no-store'};
export async function GET(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);try{return NextResponse.json({ok:true,data:await listRecommendations(env.DB,requireTenantScope(session),request.nextUrl.searchParams.get('applicationId')??'')},{headers});}catch(error){return errorResponse({request,route,error,fallbackCode:'RECOMMENDATIONS_READ_FAILED',fallbackMessage:'暂时无法读取简历推荐记录。'});}}
export async function POST(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);try{return NextResponse.json({ok:true,data:await createRecommendation(env.DB,requireTenantScope(session),await request.json().catch(()=>null),feishuConfig())},{status:201,headers});}catch(error){return errorResponse({request,route,error,fallbackCode:'RECOMMENDATION_CREATE_FAILED',fallbackMessage:'简历推荐未提交，请核对内容和接收人。'});}}
