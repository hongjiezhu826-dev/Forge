import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { exportBackgroundCheck } from '../../../../../db/recruitment/backgroundChecks';
import { errorResponse } from '../../../../../lib/server/httpErrors';
export const runtime='edge';
export async function GET(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();try{const html=await exportBackgroundCheck(env.DB,requireTenantScope(session),request.nextUrl.searchParams.get('id')??'');return new NextResponse(html,{headers:{'Content-Type':'text/html; charset=utf-8','Content-Disposition':'attachment; filename="background-check.html"','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});}catch(error){return errorResponse({request,route:'/api/recruitment/background-checks/export',error,fallbackCode:'BACKGROUND_EXPORT_FAILED',fallbackMessage:'暂时无法导出背调档案。'});}}
