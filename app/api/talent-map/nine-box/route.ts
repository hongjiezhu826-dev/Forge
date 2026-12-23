import type { NextRequest } from "next/server";
import { nineBoxEmployees, saveNineBoxAssessment } from "../../../../db/talentMap/nineBox";
import { readMapBody, withTalentApi } from "../http";

export function GET(request: NextRequest) {
  return withTalentApi(request,nineBoxEmployees);
}

export function POST(request: NextRequest) {
  return withTalentApi(request,async(db,scope)=>saveNineBoxAssessment(db,scope,await readMapBody(request)));
}
