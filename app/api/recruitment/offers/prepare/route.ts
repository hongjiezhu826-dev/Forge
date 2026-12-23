import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { prepareOffer } from '../../../../../db/recruitment/offerPreparation';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';

export const runtime = 'edge';
export async function POST(request: NextRequest): Promise<Response> {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const scope = requireTenantScope(session);
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw expectedHttpError('invalid_request');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some(key => key !== 'applicationId' && key !== 'templateKind') ||
      typeof input.applicationId !== 'string' || !input.applicationId.trim() || input.applicationId.length > 100 ||
      input.templateKind !== 'social' && input.templateKind !== 'campus') throw expectedHttpError('invalid_request');
    const data = await prepareOffer(env.DB, scope, { applicationId: input.applicationId.trim(), templateKind: input.templateKind });
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/recruitment/offers/prepare', error,
      fallbackCode: 'OFFER_PREPARATION_FAILED', fallbackMessage: 'Offer 准备检查未完成，请稍后重试。' });
  }
}
