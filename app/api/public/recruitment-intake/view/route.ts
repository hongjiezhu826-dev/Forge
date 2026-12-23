import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { viewIntakeInvite } from '../../../../../db/recruitment/intake';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime = 'edge';
export async function POST(request: NextRequest) {
  try {
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'token')) throw expectedHttpError('invalid_request');
    const data = await viewIntakeInvite(env.DB, (input as Record<string, unknown>).token);
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/public/recruitment-intake/view', error, fallbackCode: 'INTAKE_VIEW_FAILED', fallbackMessage: '登记邀请暂不可用，请联系招聘人员。' });
  }
}
