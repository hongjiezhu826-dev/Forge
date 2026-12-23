import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import { clearContinuity, getContinuity, saveContinuity } from "../../../db/operatingMemory";
import { errorResponse, expectedErrorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function surface(request: NextRequest, body?: Record<string, unknown> | null) {
  const value = (typeof body?.surface === "string" ? body.surface : request.nextUrl.searchParams.get("surface")) ?? "";
  return value === "quickstart" || value === "rookie" ? value : null;
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  const target = surface(request);
  if (!target) return expectedErrorResponse({ request, route: "/api/continuity", kind: "invalid_request" });
  try {
    return NextResponse.json({ session: await getContinuity(session.username, target, session.accountGroup) });
  } catch (error) {
    return errorResponse({ request, route: "/api/continuity", error, fallbackCode: "CONTINUITY_READ_FAILED", fallbackMessage: "连续性数据读取失败。" });
  }
}

export async function PUT(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const target = surface(request, body);
  if (!target) return expectedErrorResponse({ request, route: "/api/continuity", kind: "invalid_request" });
  try {
    const updatedAt = await saveContinuity(session.username, target, body?.payload ?? {}, typeof body?.summary === "string" ? body.summary : "", session.accountGroup);
    return NextResponse.json({ updatedAt });
  } catch (error) {
    return errorResponse({ request, route: "/api/continuity", error, fallbackCode: "CONTINUITY_SAVE_FAILED", fallbackMessage: "连续性数据保存失败。" });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  const target = surface(request);
  if (!target) return expectedErrorResponse({ request, route: "/api/continuity", kind: "invalid_request" });
  try {
    await clearContinuity(session.username, target, session.accountGroup);
    return NextResponse.json({ cleared: true });
  } catch (error) {
    return errorResponse({ request, route: "/api/continuity", error, fallbackCode: "CONTINUITY_DELETE_FAILED", fallbackMessage: "连续性数据删除失败。" });
  }
}
