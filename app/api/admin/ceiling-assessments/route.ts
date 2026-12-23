import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import {
  deleteCeilingForOwner,
  getCeilingResultForOwner,
  listCeilingSummariesForOwner,
  listCrossDiagnosisForOwner,
} from '../../../../db/ceilingAssessment';
import { errorResponse, expectedHttpError } from '../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    const params = request.nextUrl.searchParams;

    if (params.size === 1 && params.get('cross') === '1') {
      return Response.json({ items: await listCrossDiagnosisForOwner(env.DB, scope) }, { headers });
    }
    const id = params.get('id');
    if (id !== null) {
      if (params.size !== 1) throw expectedHttpError('invalid_request');
      return Response.json(await getCeilingResultForOwner(env.DB, scope, id), { headers });
    }
    const offset = params.get('offset') ?? '0';
    if (
      [...params.keys()].some(k => !['offset', 'q'].includes(k) || params.getAll(k).length > 1) ||
      !/^\d+$/.test(offset) ||
      !Number.isSafeInteger(Number(offset))
    ) {
      throw expectedHttpError('invalid_request');
    }
    return Response.json(
      await listCeilingSummariesForOwner(env.DB, scope, Number(offset), params.get('q')?.trim() ?? ''),
      { headers },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/admin/ceiling-assessments',
      error,
      fallbackCode: 'CEILING_RESULTS_UNAVAILABLE',
      fallbackMessage: '潜能上限测评记录暂时无法读取，请稍后重试。',
    });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const input = await readBoundedJson(request, 2048);
    if (!input || typeof input !== 'object' || request.nextUrl.searchParams.size) {
      throw expectedHttpError('invalid_request');
    }
    const body = input as Record<string, unknown>;
    if (
      Object.keys(body).length !== 3 ||
      body.confirm !== true ||
      typeof body.id !== 'string' ||
      typeof body.completedAt !== 'string' ||
      !body.completedAt
    ) {
      throw expectedHttpError('invalid_request');
    }
    await deleteCeilingForOwner(env.DB, requireTenantScope(session), body.id, body.completedAt);
    return Response.json({ deleted: true }, { headers });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/admin/ceiling-assessments',
      error,
      fallbackCode: 'CEILING_DELETE_FAILED',
      fallbackMessage: '测评删除未完成，请刷新后核对。',
    });
  }
}
