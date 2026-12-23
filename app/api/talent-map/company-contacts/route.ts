import type { NextRequest } from "next/server";
import { text } from "../../../../db/talentMap/commands";
import { companyContacts, saveCompanyContact } from "../../../../db/talentMap/companyContacts";
import { readMapBody, withTalentApi } from "../http";

export const runtime = "edge";
export const dynamic = "force-dynamic";
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return withTalentApi(request, (db, scope) => companyContacts(db, scope, text(query.get("roleId")), text(query.get("companyId"))));
}
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => saveCompanyContact(db, scope, await readMapBody(request)));
}
