import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../../auth/accountGroupContext';
import { searchStandaloneOfferSources } from '../../../../../../db/recruitment/offerDeliveryStandalone';
import { errorResponse } from '../../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest){
 const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
 try{
  const data=await searchStandaloneOfferSources(env.DB,requireTenantScope(session),request.nextUrl.searchParams.get('query')??'');
  return NextResponse.json({ok:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse({request,route:'/api/recruitment/offers/standalone/sources',error,fallbackCode:'OFFER_SOURCE_LOOKUP_FAILED',fallbackMessage:'暂时无法检索录用审批，请检查飞书连接及招聘权限。'});}
}
