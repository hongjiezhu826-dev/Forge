import {env} from 'cloudflare:workers';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../../auth/singleUserAuth';
import {errorResponse,expectedHttpError} from '../../../../lib/server/httpErrors';
import {readBoundedJson} from '../../../../lib/server/readBoundedJson';
import {collaborationRead,collaborationWrite} from '../../../../db/projectCollaboration';
async function handle(request:Request,write=false){
 try{
  const session=await getAuthenticatedUserFromRequest(request as never);if(!session)return unauthorizedResponse(request);
  const db=(env as {DB?:D1Database}).DB;if(!db)throw new Error('PROJECT_STORAGE_UNAVAILABLE');
  if(write){const body=await readBoundedJson(request,16000);if(!body||typeof body!=='object'||Array.isArray(body))throw expectedHttpError('invalid_request');return Response.json(await collaborationWrite(db,session,body as Record<string,unknown>));}
  const q=new URL(request.url).searchParams;return Response.json(await collaborationRead(db,session,q.get('projectId')??'',q.get('targetType')??'',q.get('targetId')??''),{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse({request,route:'/api/project-hubs/collaboration',error,fallbackCode:'PROJECT_COLLABORATION_FAILED',fallbackMessage:'操作未完成，请刷新后重试；当前输入已保留。'});}
}
export function GET(request:Request){return handle(request);}
export function POST(request:Request){return handle(request,true);}
