import {env} from 'cloudflare:workers';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../auth/singleUserAuth';
import {errorResponse,expectedHttpError} from '../../../lib/server/httpErrors';
import {readBoundedJson} from '../../../lib/server/readBoundedJson';

type Session=NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>;
export async function stakeholderRoute(request:Request,handler:(db:D1Database,session:Session)=>Promise<unknown>,status=200){
  try{
    const session=await getAuthenticatedUserFromRequest(request as never);if(!session)return unauthorizedResponse(request);
    const db=(env as {DB?:D1Database}).DB;if(!db)throw new Error('STAKEHOLDER_DATABASE_UNAVAILABLE');
    return Response.json(await handler(db,session),{status,headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return errorResponse({request,route:new URL(request.url).pathname,error,fallbackCode:'PROJECT_STAKEHOLDER_FAILED',fallbackMessage:'干系人请求未完成，请稍后重试。'});}
}
export async function stakeholderBody(request:Request){
  const value=await readBoundedJson(request,16_000);if(!value||typeof value!=='object'||Array.isArray(value))throw expectedHttpError('invalid_request');return value as Record<string,unknown>;
}
export function stakeholderParam(request:Request,name:string,optional=false){
  const value=new URL(request.url).searchParams.get(name)?.trim()??'';if((!optional&&!value)||value.length>1000)throw expectedHttpError('invalid_request');return value;
}
export function stakeholderAction(body:Record<string,unknown>,allowed:readonly string[]){
  if(typeof body.action!=='string'||!allowed.includes(body.action))throw expectedHttpError('invalid_request');
  const input={...body};delete input.action;return input;
}
