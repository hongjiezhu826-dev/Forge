import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { assertAccountGroupRequest } from "../../../../auth/accountGroupRequest";
import { requireTenantScope } from "../../../../auth/accountGroupContext";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";
import { hireOutcomeAnalytics } from "../../../../../db/recruitment/hireOutcomes";
import { errorResponse } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    const data = await hireOutcomeAnalytics(env.DB, scope, new URL(request.url).searchParams);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, error, route: "/api/recruitment-os/analytics/hire-outcomes",
      fallbackCode: "RECRUITMENT_HIRE_OUTCOMES_FAILED", fallbackMessage: "入职质量统计暂时无法读取。" });
  }
}
