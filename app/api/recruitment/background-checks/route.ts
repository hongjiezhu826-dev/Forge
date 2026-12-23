import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { executeBackgroundCheck, listBackgroundCheckOffers } from '../../../../db/recruitment/backgroundChecks';
import { errorResponse } from '../../../../lib/server/httpErrors';
export const runtime='edge';
const route='/api/recruitment/background-checks',headers={'Cache-Control':'private, no-store'};
export async function GET(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();try{return NextResponse.json({ok:true,data:{offers:await listBackgroundCheckOffers(env.DB,requireTenantScope(session))}},{headers});}catch(error){return errorResponse({request,route,error,fallbackCode:'BACKGROUND_CHECK_READ_FAILED',fallbackMessage:'暂时无法读取背调记录。'});}}
export async function POST(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();try{return NextResponse.json({ok:true,data:await executeBackgroundCheck(env.DB,requireTenantScope(session),await request.json().catch(()=>null))},{headers});}catch(error){return errorResponse({request,route,error,fallbackCode:'BACKGROUND_CHECK_FAILED',fallbackMessage:'背调操作未完成，请核对当前状态。'});}}
