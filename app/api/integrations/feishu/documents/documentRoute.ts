import { env } from 'cloudflare:workers';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../../lib/server/readBoundedJson';
import { feishuConfig } from '../../../../../lib/server/feishuClient';
import { resolveFeishuActorScope } from '../../../../../db/feishuActorScope';
type Session = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>;
export async function documentActor(db: D1Database, session: Session) {
  const config = feishuConfig(), scope = session.accountGroup;
  if (!config || !scope || config.groupId !== scope.accountGroupId) throw expectedHttpError('access_denied');
  const binding = await db.prepare('SELECT open_id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND enabled=1 AND app_id=? AND tenant_key=?')
    .bind(scope.accountGroupId, session.userId, config.appId, config.tenantKey).first<{ open_id: string }>();
  const actor = binding && await resolveFeishuActorScope(db, config, binding.open_id);
  if (!actor || actor.scope.actorUserId !== session.userId) throw expectedHttpError('access_denied');
  return { actor, config };
}
export async function documentRoute(request: Request, handler: (db: D1Database, session: Session) => Promise<unknown>) {
  try {
    if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('Origin') !== new URL(request.url).origin) throw expectedHttpError('access_denied');
    const session = await getAuthenticatedUserFromRequest(request as never); if (!session) return unauthorizedResponse(request);
    const result = await handler(env.DB, session);
    if (result instanceof Response) return result;
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return errorResponse({ request, route: new URL(request.url).pathname, error, fallbackCode: 'MEETING_DOCUMENT_FAILED', fallbackMessage: '纪要请求未完成，请稍后重试。' }); }
}
export async function documentBody(request: Request) {
  const body = await readBoundedJson(request, 48_000);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw expectedHttpError('invalid_request');
  return body as Record<string, unknown>;
}
