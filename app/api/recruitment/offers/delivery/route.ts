import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { executeOfferDelivery, listOfferDeliveries } from '../../../../../db/recruitment/offerDelivery';
import type { OfferDeliveryInput } from '../../../../../lib/recruitmentOffer/delivery';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime = 'edge';
const route = '/api/recruitment/offers/delivery';
const noStore = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request); if (!session) return unauthorizedResponse();
  try {
    const items = await listOfferDeliveries(env.DB, requireTenantScope(session), request.nextUrl.searchParams.get('applicationId') ?? '');
    return NextResponse.json({ ok: true, data: { items } }, { headers: noStore });
  } catch (error) { return errorResponse({ request, route, error, fallbackCode: 'OFFER_DELIVERY_READ_FAILED', fallbackMessage: '暂时无法读取 Offer，请稍后重试。' }); }
}
export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request); if (!session) return unauthorizedResponse();
  try {
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw expectedHttpError('invalid_request');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some(key => !['action', 'applicationId', 'offerId', 'expectedVersion', 'templateKind', 'instanceCode', 'manualValues', 'replyExpiresAt', 'comment', 'handoverReason', 'probationMonths', 'probationMonthly', 'regularMonthly', 'reportAt', 'offlineEvidenceDocId', 'status'].includes(key)) ||
      !['record_offline', 'prepare', 'submit', 'approve', 'reject', 'send', 'revoke'].includes(String(input.action))) throw expectedHttpError('invalid_request');
    const data = await executeOfferDelivery(env.DB, requireTenantScope(session), input as OfferDeliveryInput);
    return NextResponse.json({ ok: true, data }, { headers: noStore });
  } catch (error) { return errorResponse({ request, route, error, fallbackCode: 'OFFER_DELIVERY_FAILED', fallbackMessage: 'Offer 操作未完成，请核对当前状态后重试。' }); }
}
