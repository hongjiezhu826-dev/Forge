import type { NextRequest } from "next/server";
import { resolveAccessManifest } from "../../../auth/accessManifest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { getDueAssignments } from "../../../../db/todaySummary";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const items = await getDueAssignments(await resolveAccessManifest(session), { session, now: new Date() });
    return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/summary/due", error,
      fallbackCode: "DUE_TASKS_UNAVAILABLE", fallbackMessage: "到期事项暂时不可用。" });
  }
}
