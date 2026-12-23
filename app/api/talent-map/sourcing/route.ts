import type { NextRequest } from "next/server";
import { readMapBody, withTalentApi } from "../http";
import {
  searchCandidates,
  sourceAction,
  sourceWorkspace,
} from "../../../../db/talentMap/sourcing";
import { text } from "../../../../db/talentMap/commands";
export const runtime = "edge";
export const dynamic = "force-dynamic";
export function GET(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => {
    const params = request.nextUrl.searchParams,
      role = text(params.get("roleId"));
    if (params.has("q"))
      return searchCandidates(db, scope, role, params.get("q") ?? "");
    return sourceWorkspace(db, scope, role);
  });
}
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) =>
    sourceAction(db, scope, await readMapBody(request)),
  );
}
