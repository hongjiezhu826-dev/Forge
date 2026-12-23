import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { assistantRequest, assistantRequestActor } from '../../../../../features/ai/feishuAssistantRunAccess';
import { readAssistantRequest } from '../../../../../db/feishuAssistant';
import { revalidateAssistantSources } from '../../../../../db/feishuAssistantSources';
import { retryAssistantRequest } from '../../../../../db/feishuAssistantIngress';
import { parseAssistantAnswer, deterministicTaskCountAnswer } from '../../../../../lib/feishu/assistantAnswer';
import type { AssistantSourceRef } from '../../../../../lib/feishu/assistantContracts';
export const runtime = 'edge';
const headers = { 'Cache-Control': 'no-store' };
const unavailable = () => NextResponse.json({ error: '问答结果不存在或已不可访问。' }, { status: 404, headers });
async function authorized(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return null;
  const scope = requireTenantScope(session);
  const id = request.nextUrl.searchParams.get('id') ?? '';
  if (!id || id.length > 160) return null;
  const row = await assistantRequest(env.DB, scope.accountGroupId, id);
  if (!row || row.actor_user_id !== scope.actorUserId) return null;
  const actor = await assistantRequestActor(env.DB, row);
  if (!actor || actor.scope.actorUserId !== scope.actorUserId || actor.scope.actorTokenVersion !== scope.actorTokenVersion
    || actor.scope.membershipVersion !== scope.membershipVersion) return null;
  const expired = row.outcome === 'expired' || row.created_at <= new Date(Date.now() - 30 * 86400000).toISOString();
  // Identity and live binding are already checked. Expired requests expose only
  // their status, never the query, sources, background or stored model output.
  if (expired) return { actor, row, expired: true };
  return await readAssistantRequest(env.DB, actor, id) ? { actor, row, expired: false } : null;
}
export async function GET(request: NextRequest) {
  try {
    if (!await getAuthenticatedUserFromRequest(request)) return NextResponse.json({ error: '请先登录。' }, { status: 401, headers });
    const current = await authorized(request);
    if (!current) return unavailable();
    const { actor, row } = current;
    if (current.expired) return NextResponse.json({ id: row.id, status: 'expired', answer: null, sources: [], createdAt: row.created_at, retryAllowed: false }, { headers });
    const refs = JSON.parse(row.source_refs) as AssistantSourceRef[];
    if (!await revalidateAssistantSources(env.DB, actor, [...refs, ...JSON.parse(row.background_refs)])) return NextResponse.json({ id: row.id, status: 'sources-changed', answer: null, sources: [], createdAt: row.created_at, retryAllowed: true }, { headers });
    const run = row.central_run_id ? await env.DB.prepare('SELECT status,output_snapshot FROM forge_ai_runs WHERE account_group_id=? AND id=? AND surface=?')
      .bind(actor.scope.accountGroupId, row.central_run_id, 'feishu-assistant').first<{ status: string; output_snapshot: string }>() : null;
    const status = row.outcome || run?.status || 'queued';
    const answer = status === 'task-count' ? deterministicTaskCountAnswer(refs) : status === 'succeeded' ? parseAssistantAnswer(JSON.parse(run!.output_snapshot), refs) : null;
    return NextResponse.json({ id: row.id, status, answer, sources: answer ? refs : [], createdAt: row.created_at,
      retryAllowed: !['queued', 'running', 'canceling'].includes(status) }, { headers });
  } catch { return unavailable(); }
}
export async function POST(request: NextRequest) {
  try {
    if (request.headers.get('origin') !== request.nextUrl.origin) return NextResponse.json({ error: '请求来源无效。' }, { status: 403, headers });
    if (!await getAuthenticatedUserFromRequest(request)) return NextResponse.json({ error: '请先登录。' }, { status: 401, headers });
    const current = await authorized(request);
    if (!current || current.expired) return unavailable();
    const body = await request.json() as { nonce?: unknown };
    if (!body || typeof body.nonce !== 'string') return NextResponse.json({ error: '请刷新后重试。' }, { status: 400, headers });
    const result = await retryAssistantRequest(env.DB, current.actor, current.row.id, body.nonce);
    return NextResponse.json(result, { status: 202, headers });
  } catch { return NextResponse.json({ error: '暂时无法重新查询，请稍后在飞书发送问题。' }, { status: 409, headers }); }
}
