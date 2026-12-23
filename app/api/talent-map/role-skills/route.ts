import type { NextRequest } from "next/server";
import { getRoleSkills, saveRoleSkills } from "../../../../db/talentMap/roleSkills";
import { readMapBody, withTalentApi } from "../http";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export function GET(request:NextRequest) {
  const roleId=request.nextUrl.searchParams.get("roleId") || "";
  return withTalentApi(request,(db,scope)=>getRoleSkills(db,scope,roleId));
}

export function POST(request:NextRequest) {
  return withTalentApi(request,async(db,scope)=>saveRoleSkills(db,scope,await readMapBody(request)));
}
