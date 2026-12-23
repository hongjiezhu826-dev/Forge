import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import {
  requireTenantScope,
  revalidateTenantScope,
} from "../../auth/accountGroupContext";
import { assertAccountGroupRequest } from "../../auth/accountGroupRequest";
import type { TenantScope } from "../../../db/accountGroupTypes";
import {
  errorResponse,
  expectedHttpError,
} from "../../../lib/server/httpErrors";
import { readBoundedJson } from "../../../lib/server/readBoundedJson";

export async function readMapBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const body = await readBoundedJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw expectedHttpError("invalid_request");
  return body as Record<string, unknown>;
}
export async function withTalentApi(
  request: NextRequest,
  work: (db: D1Database, scope: TenantScope) => Promise<unknown>,
): Promise<Response> {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = await revalidateTenantScope(
      env.DB,
      requireTenantScope(session),
    );
    assertAccountGroupRequest(request, scope);
    if (scope.effectiveRole === "visitor")
      throw expectedHttpError("access_denied");
    return Response.json(
      { ok: true, data: await work(env.DB, scope) },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/talent-map",
      error,
      fallbackCode: "TALENT_MAP_FAILED",
      fallbackMessage: "人才地图暂时无法处理本次请求。",
    });
  }
}
