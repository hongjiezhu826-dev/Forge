import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { respondPublicOffer } from '../../../../../db/recruitment/offerDelivery';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime = 'edge';
export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['token', 'decision', 'confirm'].includes(key))) throw expectedHttpError('invalid_request');
    const data = await respondPublicOffer(env.DB, body as { token: string; decision: 'accepted' | 'declined'; confirm: boolean });
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) { return errorResponse({ request, route: '/api/public/offers/respond', error, fallbackCode: 'OFFER_RESPONSE_FAILED', fallbackMessage: '暂时无法记录回复，请刷新后核对。' }); }
}
