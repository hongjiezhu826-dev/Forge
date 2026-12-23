import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import { listPerformanceSummary, recordPerformanceMetric } from "../../../db/performanceFoundation";
import { hasOwnerPermissions } from "../../auth/roles";
import { errorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (body) await recordPerformanceMetric(session.username, body, session.accountGroup);
  return NextResponse.json({ recorded: true }, { status: 202 });
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasOwnerPermissions(session.role)) return NextResponse.json({ error: "无权查看性能汇总。" }, { status: 403 });
  return NextResponse.json({ metrics: await listPerformanceSummary(session) });
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/performance", error, fallbackCode: "METRIC_RECORD_FAILED", fallbackMessage: "性能记录未完成。" }); }
}
export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/performance", error, fallbackCode: "METRIC_READ_FAILED", fallbackMessage: "性能汇总未完成。" }); }
}
