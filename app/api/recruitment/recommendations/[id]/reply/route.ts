import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../../auth/accountGroupContext';
import { submitRecommendationReply } from '../../../../../../db/recruitment/recommendations';
import { errorResponse } from '../../../../../../lib/server/httpErrors';

export const runtime = 'edge';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const data = await submitRecommendationReply(env.DB, requireTenantScope(session), (await context.params).id, await request.json().catch(() => null));
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/recruitment/recommendations/reply', error, fallbackCode: 'RECOMMENDATION_REPLY_FAILED', fallbackMessage: '回执未提交，请稍后重试。' });
  }
}
