import {NextRequest} from 'next/server';
import {getAuthenticatedUserFromRequest,unauthorizedResponse} from '../../../auth/singleUserAuth';
import {assertAccountGroupRequest} from '../../../auth/accountGroupRequest';
import {requireTenantScope} from '../../../auth/accountGroupContext';
import {readHumanAgentSettings,saveHumanAgentSettings} from '../../../../db/hrBotAgents';
import {errorResponse,expectedHttpError} from '../../../../lib/server/httpErrors';
import {readBoundedJson} from '../../../../lib/server/readBoundedJson';

export const runtime='edge';
const route='/api/admin/hr-bot-agents';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
async function auth(request:NextRequest){
  const session=await getAuthenticatedUserFromRequest(request);
  if(session)assertAccountGroupRequest(request,requireTenantScope(session));
  return session;
}
function failed(request:NextRequest,error:unknown){
  const result=errorResponse({request,route,error:error instanceof TypeError?expectedHttpError('invalid_request'):error,fallbackCode:'HR_AGENT_SETTINGS_FAILED',fallbackMessage:'客服设置暂不可用，请稍后重试。'});
  result.headers.set('Cache-Control','private, no-store');return result;
}
export async function GET(request:NextRequest){
  try{const actor=await auth(request);if(!actor)return unauthorizedResponse(request);return Response.json(await readHumanAgentSettings(actor),{headers});}
  catch(error){return failed(request,error);}
}
export async function PUT(request:NextRequest){
  try{const actor=await auth(request);if(!actor)return unauthorizedResponse(request);return Response.json(await saveHumanAgentSettings(actor,await readBoundedJson(request,12000)),{headers});}
  catch(error){return failed(request,error);}
}
