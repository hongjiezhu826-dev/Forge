import type { NextRequest } from 'next/server';
import { listRoleJds, upsertRoleJd } from '../../../db/roleJds';
import { roleLibraryBody, withRoleLibrary } from '../role-standards/http';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return withRoleLibrary(request, (db, scope) => listRoleJds(db, scope, {
    orgPositionId: query.get('orgPositionId') ?? undefined, recruitmentPositionId: query.get('recruitmentPositionId') ?? undefined,
    status: query.get('status') ?? undefined, id: query.get('id') ?? undefined,
  }));
}

export function POST(request: NextRequest) {
  return withRoleLibrary(request, async (db, scope) => upsertRoleJd(db, scope, await roleLibraryBody(request)));
}

