import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../auth/accountGroupContext';
import { assertAccountGroupRequest } from '../../auth/accountGroupRequest';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../auth/singleUserAuth';
import type { TenantScope } from '../../../db/accountGroupTypes';
import { errorResponse, expectedHttpError } from '../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../lib/server/readBoundedJson';

export async function roleLibraryBody(request: Request): Promise<Record<string, unknown>> {
  const body = await readBoundedJson(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw expectedHttpError('invalid_request');
  return body as Record<string, unknown>;
}

export async function withRoleLibrary(request: NextRequest, work: (db: D1Database, scope: TenantScope) => Promise<unknown>) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    return Response.json({ ok: true, data: await work(env.DB, scope) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse({ request, route: request.nextUrl.pathname === '/api/role-jds' ? '/api/role-jds' : '/api/role-standards', error, fallbackCode: 'ROLE_LIBRARY_FAILED', fallbackMessage: '岗位资料库请求失败。' });
  }
}

