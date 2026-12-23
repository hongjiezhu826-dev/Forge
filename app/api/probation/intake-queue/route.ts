import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import { requireTenantScope, revalidateTenantScope } from "../../../auth/accountGroupContext";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { listProbationIntake } from "../../../../db/probation/intakeQueue";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    await revalidateTenantScope(env.DB, scope);
    return Response.json(await listProbationIntake(env.DB, scope), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, error, route: "/api/probation/intake-queue",
      fallbackCode: "PROBATION_INTAKE_FAILED", fallbackMessage: "待建档名单暂时无法读取。" });
  }
}
