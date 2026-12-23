import type { NextRequest } from "next/server";
import { saveSuccessionRoster, searchSuccessionPeople, successionRosterForRole } from "../../../../db/talentMap/successionRoster";
import { readMapBody, withTalentApi } from "../http";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const roleId = request.nextUrl.searchParams.get("roleId") || "";
  const term = request.nextUrl.searchParams.get("employee");
  return withTalentApi(request, (db, scope) => term === null
    ? successionRosterForRole(db, scope, roleId) : searchSuccessionPeople(db, scope, roleId, term));
}

export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => saveSuccessionRoster(db, scope, await readMapBody(request)));
}
