import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { searchTalentWithDb } from "../../../../db/talentSearch";
import { errorResponse } from "../../../../lib/server/httpErrors";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import { requireTenantScope, revalidateTenantScope } from "../../../auth/accountGroupContext";
import { resolveAccessManifest } from "../../../auth/accessManifest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = await revalidateTenantScope(env.DB, requireTenantScope(session));
    assertAccountGroupRequest(request, scope);
    const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 100) ?? "";
    const results = q ? await searchTalentWithDb(env.DB, scope, (await resolveAccessManifest(session)).capabilities, q) : [];
    return Response.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/talent-development/search", error,
      fallbackCode: "TALENT_SEARCH_FAILED", fallbackMessage: "暂时无法搜索岗位与人员。" });
  }
}
