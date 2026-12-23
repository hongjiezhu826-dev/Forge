import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope, revalidateTenantScope } from '../../../../auth/accountGroupContext';
import { assertAccountGroupRequest } from '../../../../auth/accountGroupRequest';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../../auth/singleUserAuth';
import { getDirectoryFreshness } from '../../../../../db/core/feishuDirectory';
import { errorResponse } from '../../../../../lib/server/httpErrors';

export const runtime = 'edge';
export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    await revalidateTenantScope(env.DB, scope);
    const status = await getDirectoryFreshness(env.DB, scope.accountGroupId);
    return Response.json(status, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/core/directory/status', error, fallbackCode: 'DIRECTORY_STATUS_FAILED',
      fallbackMessage: '暂时无法读取飞书通讯录同步状态。' });
  }
}
