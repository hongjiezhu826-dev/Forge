import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import { hasCapability } from '../app/auth/capabilities';
import { expectedHttpError } from '../lib/server/httpErrors';
import { tenantMutationGuard, type TenantScope } from './tenantScope';

export async function requireAssessmentOwner(db: D1Database, scope: TenantScope) {
  const current = await revalidateTenantScope(db, scope);
  if (!hasCapability(current.effectiveRole, 'assessment.governance')) throw expectedHttpError('access_denied');
  return tenantMutationGuard(current);
}
