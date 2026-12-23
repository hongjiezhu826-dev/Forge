import type { NextRequest } from 'next/server';
import { listRoleStandards, upsertRoleStandard } from '../../../db/roleStandards';
import { roleLibraryBody, withRoleLibrary } from './http';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return withRoleLibrary(request, (db, scope) => listRoleStandards(db, scope, {
    orgPositionId: query.get('orgPositionId') ?? undefined, status: query.get('status') ?? undefined,
  }));
}

export function POST(request: NextRequest) {
  return withRoleLibrary(request, async (db, scope) => upsertRoleStandard(db, scope, await roleLibraryBody(request)));
}

