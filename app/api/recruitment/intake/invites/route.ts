import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { requireTenantScope } from '../../../../auth/accountGroupContext';
import { createIntakeInvite, type IntakeInvitation } from '../../../../../db/recruitment/intake';
import { FIRST_APPLICATION_VERSION } from '../../../../../lib/recruitmentIntake/schema';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
export const runtime = 'edge';
export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const input = await request.json().catch(() => { throw expectedHttpError('invalid_request'); }) as IntakeInvitation;
    const invite = await createIntakeInvite(env.DB, requireTenantScope(session), input);
    const url = new URL(input.templateVersion === FIRST_APPLICATION_VERSION ? '/candidate/apply' : '/candidate/register', request.url); url.hash = invite.token;
    return NextResponse.json({ ok: true, data: { url: url.toString(), expiresAt: invite.expiresAt } }, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/recruitment/intake/invites', error, fallbackCode: 'INTAKE_INVITE_FAILED', fallbackMessage: '登记邀请未创建，请稍后重试。' });
  }
}
