import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import { getUserSummary } from "../../../db/performanceFoundation";
import { listOfferDeliveryReminders } from "../../../db/recruitment/offerDeliveryNotifications";
import { errorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse();
    const db = (env as { DB?: D1Database }).DB;
    const [summary, offerReminders] = await Promise.all([
      getUserSummary(session.username, session.role, session.accountGroup),
      db && session.accountGroup ? listOfferDeliveryReminders(db, session.accountGroup) : Promise.resolve([]),
    ]);
    return NextResponse.json({ summary, offerReminders });
  } catch (error) {
    return errorResponse({ request, route: "/api/summary", error, fallbackCode: "SUMMARY_UNAVAILABLE", fallbackMessage: "工作摘要暂时不可用。" });
  }
}
