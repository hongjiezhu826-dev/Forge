import type { NextRequest } from "next/server";
import {
  actHandoff,
  handoffView,
  myMapTasks,
} from "../../../../db/talentMap/handoffs";
import { readMapBody, withTalentApi } from "../http";
export const runtime = "edge";
export const dynamic = "force-dynamic";
export function GET(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => {
    const p = request.nextUrl.searchParams;
    if (p.get("personal") === "1") return myMapTasks(db, scope);
    return handoffView(
      db,
      scope,
      p.get("roleId") ?? "",
      p.get("side") ?? "internal",
    );
  });
}
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) =>
    actHandoff(db, scope, await readMapBody(request)),
  );
}
