import { env } from 'cloudflare:workers';
import { readBotRosterSnapshot } from '../../../../../../db/hrBotRoster';
import { sha256Hex } from '../../../../../../lib/server/botRosterContacts';
import { errorResponse } from '../../../../../../lib/server/httpErrors';
import { authenticateInternalBot, internalBotAuthFailure } from '../../../../../../lib/server/internalBotAuth';

export const runtime = 'edge';

export async function GET(request: Request) {
  try {
    const bot = await authenticateInternalBot(request, 'roster');
    if ('status' in bot) return internalBotAuthFailure(bot.status);
    const body = JSON.stringify(await readBotRosterSnapshot(env.DB, bot.accountGroupId));
    const etag = `"${await sha256Hex(body)}"`;
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Authorization' };
    const validators = request.headers.get('if-none-match')?.split(',').map(value => value.trim());
    if (validators?.some(value => value === '*' || value === etag || value === 'W/' + etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/internal/bot/v1/roster-snapshot', error,
      fallbackCode: 'BOT_ROSTER_FAILED', fallbackMessage: '暂时无法读取花名册。' });
  }
}
