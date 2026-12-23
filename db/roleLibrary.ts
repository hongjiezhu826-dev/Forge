import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import { hasQualificationOwnerAuthority } from '../app/qualification/accessPolicy';
import { expectedHttpError } from '../lib/server/httpErrors';
import type { TenantScope } from './accountGroupTypes';

export async function requireRoleLibraryAccess(db: D1Database, scope: TenantScope) {
  await revalidateTenantScope(db, scope);
  if (!hasQualificationOwnerAuthority(scope.effectiveRole)) throw expectedHttpError('access_denied');
}

type LibraryAction = 'save' | 'publish' | 'createVersion' | 'archive';

export function libraryCommand(input: Record<string, unknown>) {
  const action = input.action ?? 'save';
  const revision = input.expectedRevision;
  if (typeof action !== 'string' || !['save', 'publish', 'createVersion', 'archive'].includes(action)
    || !Number.isSafeInteger(revision) || Number(revision) < 0
    || (input.id !== undefined && (typeof input.id !== 'string' || !input.id.trim()))) {
    throw expectedHttpError('invalid_request');
  }
  return { action: action as LibraryAction, revision: Number(revision), id: input.id as string | undefined };
}

export function checkLibraryTransition(action: LibraryAction, currentStatus?: string) {
  const allowed = {
    save: currentStatus === undefined || currentStatus === 'draft',
    publish: currentStatus === 'draft',
    createVersion: currentStatus === 'published',
    archive: currentStatus === 'draft' || currentStatus === 'published',
  };
  if (!allowed[action]) throw expectedHttpError('state_conflict');
}

