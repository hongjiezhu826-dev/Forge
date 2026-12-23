import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { actOnIntake, reviewIntake } from '../../../../../db/recruitment/intakeReconciliation';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request:NextRequest) {
 try {
  const session=await getAuthenticatedUserFromRequest(request);
  if(!session) return unauthorizedResponse(request);
  const data=await reviewIntake(env.DB,requireTenantScope(session),request.nextUrl.searchParams.get('cursor') || '');
  return NextResponse.json({ok:true,data},{headers});
 } catch(error) { return errorResponse({request,route:'/api/recruitment/intake/review',error,fallbackCode:'INTAKE_REVIEW_FAILED',fallbackMessage:'登记核对列表暂不可用。'}); }
}
export async function POST(request:NextRequest) {
 try {
  const session=await getAuthenticatedUserFromRequest(request);
  if(!session) return unauthorizedResponse(request);
  const input=await request.json().catch(()=>{throw expectedHttpError('invalid_request');});
  return NextResponse.json({ok:true,data:await actOnIntake(env.DB,requireTenantScope(session),input)},{headers});
 } catch(error) { return errorResponse({request,route:'/api/recruitment/intake/review',error,fallbackCode:'INTAKE_REVIEW_FAILED',fallbackMessage:'登记核对未完成。'}); }
}
