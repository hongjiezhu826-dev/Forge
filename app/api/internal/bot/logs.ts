import { ingestMonitorEvents } from '../../../../db/hrBotMonitoring';
import { parseMonitorEvent, type MonitorEvent } from '../../../../features/hrBotMonitoring/contracts';
import { DomainError, errorResponse, expectedHttpError } from '../../../../lib/server/httpErrors';
import { authenticateInternalBot, internalBotAuthFailure } from '../../../../lib/server/internalBotAuth';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

export async function postMonitorBatch(request: Request) {
  try {
    const bot = await authenticateInternalBot(request, 'monitor');
    if ('status' in bot) return internalBotAuthFailure(bot.status);
    const body = await readBoundedJson(request, 2_500_000);
    if (!body || typeof body !== 'object' || !('events' in body) || Object.keys(body).length !== 1 ||
        !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 50) throw expectedHttpError('invalid_request');

    const events: MonitorEvent[] = [];
    const rejected: { id: string; code: string }[] = [];
    for (const input of body.events as unknown[]) {
      try {
        events.push(parseMonitorEvent(input));
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
        const id = input && typeof input === 'object' && 'id' in input && typeof input.id === 'string' ? input.id : '';
        rejected.push({ id, code: error.code });
      }
    }
    await ingestMonitorEvents(bot.accountGroupId, events);
    return Response.json({ ok: true, acknowledged: events.map(event => event.id), rejected }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse({ request, route: new URL(request.url).pathname, error,
      fallbackCode: 'HR_LOG_INGEST_FAILED', fallbackMessage: '日志未能保存，请稍后重试。' });
  }
}
