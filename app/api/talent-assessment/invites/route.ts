import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import { ownerAssessmentRecipients, ownerInviteAssessments } from '../../../../db/talentAssessmentInvites';
import { errorResponse, expectedHttpError } from '../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    const items = await ownerAssessmentRecipients(env.DB, scope);
    return Response.json({ items }, { headers });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/talent-assessment/invites',
      error,
      fallbackCode: 'ASSESSMENT_INVITE_LIST_UNAVAILABLE',
      fallbackMessage: '测评人员名单暂时无法读取，请稍后重试。',
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const body = await readBoundedJson(request, 262_144);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw expectedHttpError('invalid_request');
    }
    const scope = requireTenantScope(session);
    const items = await ownerInviteAssessments(env.DB, scope, body as Record<string, unknown>);
    return Response.json({ items }, { headers });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/talent-assessment/invites',
      error,
      fallbackCode: 'ASSESSMENT_INVITE_SEND_FAILED',
      fallbackMessage: '测评分发暂未完成，请核对名单后重试。',
    });
  }
}
