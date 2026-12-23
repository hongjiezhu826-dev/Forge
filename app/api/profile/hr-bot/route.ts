import { NextRequest } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { assertAccountGroupRequest } from '../../../auth/accountGroupRequest';
import { parseMonitorQuery, monitorCsv } from '../../../../features/hrBotMonitoring/contracts';
import { openHrBotMonitor } from '../../../../db/hrBotMonitoring';
import { errorResponse } from '../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';
export const runtime = 'edge';
const route = '/api/profile/hr-bot';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
async function auth(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if(!session) return null;
  const monitor=await openHrBotMonitor(session);
  assertAccountGroupRequest(request,requireTenantScope(session));
  return monitor;
}
function failed(request:NextRequest,error:unknown) {
  const response=errorResponse({request,route,error,fallbackCode:'HR_MONITOR_FAILED',fallbackMessage:'问答日志暂时无法读取或保存，请稍后重试。'});
  response.headers.set('Cache-Control','private, no-store'); return response;
}
export async function GET(request:NextRequest) {
  try {
    const monitor=await auth(request); if(!monitor) return unauthorizedResponse(request);
    const params=new URL(request.url).searchParams;
    if(params.has('id')) return Response.json({record:await monitor.detail(params.get('id')!)},{headers});
    const query=parseMonitorQuery(params);
    if(params.get('export')==='csv') return new Response(monitorCsv(await monitor.exportCsvRows(query)),{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="hr-bot-logs.csv"'}});
    if(query.employeeKey) return Response.json(await monitor.employee(query),{headers});
    return Response.json(await monitor.list(query),{headers});
  } catch(error) {return failed(request,error);}
}
export async function PATCH(request:NextRequest) {
  try {
    const monitor=await auth(request); if(!monitor) return unauthorizedResponse(request);
    const input=await readBoundedJson(request,16000) as Parameters<typeof monitor.review>[0];
    return Response.json({record:await monitor.review(input)},{headers});
  } catch(error) {return failed(request,error);}
}
