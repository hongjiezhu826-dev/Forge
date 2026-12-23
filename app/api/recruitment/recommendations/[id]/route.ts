import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { getRecommendation } from '../../../../../db/recruitment/recommendations';
import { errorResponse } from '../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest,context:{params:Promise<{id:string}>}){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse(request);try{return NextResponse.json({ok:true,data:await getRecommendation(env.DB,requireTenantScope(session),(await context.params).id)},{headers:{'Cache-Control':'private, no-store'}});}catch(error){return errorResponse({request,route:'/api/recruitment/recommendations/detail',error,fallbackCode:'RECOMMENDATION_READ_FAILED',fallbackMessage:'推荐记录不存在或当前账号无权查看。'});}}
