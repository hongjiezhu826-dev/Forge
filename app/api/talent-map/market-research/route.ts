import type { NextRequest } from "next/server";
import { readMapBody, withTalentApi } from "../http";
import { lookupSourcingMarket } from "../../../../db/talentMap/marketResearch";

export const runtime = "edge";
export const dynamic = "force-dynamic";
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => lookupSourcingMarket(db, scope, await readMapBody(request)));
}
