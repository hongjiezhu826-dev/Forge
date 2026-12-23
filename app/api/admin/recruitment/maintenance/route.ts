import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { requireTenantScope } from "../../../../auth/accountGroupContext";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";
import { runRecruitmentMaintenance } from "../../../../../db/recruitment/maintenance";
import { errorResponse } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse();
    const result = await runRecruitmentMaintenance(env.DB, requireTenantScope(session));
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({
      request, error, route: "/api/admin/recruitment/maintenance",
      fallbackCode: "RECRUITMENT_MAINTENANCE_FAILED", fallbackMessage: "招聘维护暂时无法完成。",
    });
  }
}
