import type { NextRequest } from "next/server";
import { roleHistory } from "../../../../db/talentMap/history";
import { withTalentApi } from "../http";
export function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams;
  return withTalentApi(request, (db, scope) => roleHistory(db, scope, params.get("roleId") ?? "", params.get("periodId") ?? ""));
}
