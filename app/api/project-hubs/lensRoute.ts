import { env } from 'cloudflare:workers';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../auth/singleUserAuth';
import { errorResponse, expectedHttpError } from '../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../lib/server/readBoundedJson';

type Session=NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>;
export async function lensRoute(request:Request,handler:(db:D1Database,session:Session)=>Promise<unknown>,status=200) {
  try {
    const session=await getAuthenticatedUserFromRequest(request as never);
    if(!session)return unauthorizedResponse(request);
    const db=(env as {DB?:D1Database}).DB;if(!db)throw new Error('LENS_DATABASE_UNAVAILABLE');
    return Response.json(await handler(db,session),{status,headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return errorResponse({request,route:new URL(request.url).pathname,error,fallbackCode:'DELIVERABLE_LENS_FAILED',fallbackMessage:'交付物对比请求未完成，请稍后重试。'});}
}
export async function lensBody(request:Request) {
  const body=await readBoundedJson(request,180_000);
  if(!body||typeof body!=='object'||Array.isArray(body))throw expectedHttpError('invalid_request');
  return body as Record<string,unknown>;
}
export function lensParam(request:Request,name:string){const value=new URL(request.url).searchParams.get(name)?.trim();if(!value||value.length>160)throw expectedHttpError('invalid_request');return value;}
