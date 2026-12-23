import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { startStandaloneOffer } from '../../../../../db/recruitment/offerDeliveryStandalone';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function POST(request:NextRequest){
 const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
 try{
  const input:unknown=await request.json().catch(()=>null);
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='instanceCode')||!('instanceCode' in input)||typeof input.instanceCode!=='string')throw expectedHttpError('invalid_request');
  const data=await startStandaloneOffer(env.DB,requireTenantScope(session),input.instanceCode);
  return NextResponse.json({ok:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse({request,route:'/api/recruitment/offers/standalone',error,fallbackCode:'OFFER_STANDALONE_START_FAILED',fallbackMessage:'独立 OFFER 未创建，请核对录用审批及招聘权限后重试。'});}
}
