import { NextRequest } from 'next/server';
import { parseMonitorEvent } from '../../../../features/hrBotMonitoring/contracts';
import { ingestMonitorEvent } from '../../../../db/hrBotMonitoring';
import { errorResponse } from '../../../../lib/server/httpErrors';
import { authenticateInternalBot, internalBotAuthFailure } from '../../../../lib/server/internalBotAuth';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';
export const runtime='edge';
export async function POST(request:NextRequest) {
  const headers={'Cache-Control':'no-store'};
  try {
    const bot = await authenticateInternalBot(request, 'monitor');
    if ('status' in bot) return internalBotAuthFailure(bot.status);
    // Python's JSON exporter may encode every UTF-16 unit as six ASCII bytes.
    // Full questions, answers and 30 source titles fit below this bound.
    const input=await readBoundedJson(request,1100000);
    return Response.json(await ingestMonitorEvent(bot.accountGroupId,parseMonitorEvent(input)),{headers});
  } catch(error) {
    const response=errorResponse({request,route:'/api/internal/hr-bot-logs',error,fallbackCode:'HR_LOG_INGEST_FAILED',fallbackMessage:'日志未能保存，请稍后重试。'});
    response.headers.set('Cache-Control','no-store'); return response;
  }
}
