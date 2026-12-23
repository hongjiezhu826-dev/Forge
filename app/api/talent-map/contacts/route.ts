import type { NextRequest } from "next/server";
import { text } from "../../../../db/talentMap/commands";
import { listReferralContacts, saveReferralContact } from "../../../../db/talentMap/referralContacts";
import { readMapBody, withTalentApi } from "../http";

export const runtime = "edge";
export const dynamic = "force-dynamic";
export function GET(request: NextRequest) {
  return withTalentApi(request, (db, scope) =>
    listReferralContacts(db, scope, text(request.nextUrl.searchParams.get("positionId")), request.nextUrl.searchParams.get("removed")==="1"));
}
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => saveReferralContact(db, scope, await readMapBody(request)));
}
