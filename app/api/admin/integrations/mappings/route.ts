import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope, revalidateTenantScope } from '../../../../auth/accountGroupContext';
import { assertAccountGroupRequest } from '../../../../auth/accountGroupRequest';
import { hasCapability } from '../../../../auth/capabilities';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { getIntegrationMapping, saveIntegrationMapping } from '../../../../../db/core/integrationMappings';
import { errorResponse, expectedHttpError } from '../../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../../lib/server/readBoundedJson';

export const runtime = 'edge';
async function handle(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    if (!hasCapability(scope.effectiveRole, 'tenant.integrations.configure')) throw expectedHttpError('access_denied');
    await revalidateTenantScope(env.DB, scope);
    const headers = { 'Cache-Control': 'private, no-store' };
    if (request.method === 'GET') {
      const mappings = await Promise.all((['feishu_offer_approval', 'feishu_directory_sync'] as const)
        .map(key => getIntegrationMapping(env.DB, scope.accountGroupId, key)));
      return Response.json({ mappings }, { headers });
    }
    const body = await readBoundedJson(request);
    if (!body || typeof body !== 'object' || !('key' in body) || !('mapping' in body)) throw expectedHttpError('invalid_request');
    return Response.json(await saveIntegrationMapping(env.DB, scope, body.key, body.mapping), { headers });
  } catch (error) {
    return errorResponse({ request, route: '/api/admin/integrations/mappings', error, fallbackCode: 'INTEGRATION_MAPPING_FAILED',
      fallbackMessage: '暂时无法读取或保存集成配置。' });
  }
}
export { handle as GET, handle as PUT };
