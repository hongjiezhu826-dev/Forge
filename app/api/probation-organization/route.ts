import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { assertAccountGroupRequest } from "../../auth/accountGroupRequest";
import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import { listProbationOrganization } from "../../../db/probationOrganization";
import {
  errorResponse,
  expectedHttpError,
} from "../../../lib/server/httpErrors";

export const runtime = "edge";
export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    const id = new URL(request.url).searchParams.get("employeeId") ?? "";
    if (id.length > 128 || /[\u0000-\u001f]/u.test(id))
      throw expectedHttpError("invalid_request");
    return Response.json(await listProbationOrganization(env.DB, scope, id), {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/probation-organization",
      error,
      fallbackCode: "PROBATION_ORGANIZATION_FAILED",
      fallbackMessage: "飞书组织架构暂时无法读取，请重试。",
    });
  }
}
