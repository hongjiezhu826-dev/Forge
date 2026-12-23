import type { NextRequest } from 'next/server';
import { getRoleStandard, upsertRoleStandard } from '../../../../db/roleStandards';
import { roleLibraryBody, withRoleLibrary } from '../http';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export function GET(request: NextRequest, context: Context) {
  return withRoleLibrary(request, async (db, scope) => getRoleStandard(db, scope, (await context.params).id));
}

export function PATCH(request: NextRequest, context: Context) {
  return withRoleLibrary(request, async (db, scope) => upsertRoleStandard(db, scope, { ...await roleLibraryBody(request), id: (await context.params).id }));
}

