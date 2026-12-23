import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { getMyQualification } from "../../../../db/qualification";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  try {
    const data = await getMyQualification(session);
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/qualification/me", error, fallbackCode: "QUALIFICATION_SELF_READ_FAILED",
      fallbackMessage: "暂时无法读取本人的任职资格资料。" });
  }
}
