import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { updateHrEvidence } from "../../../../db/hrEvidenceLinks";
import { errorResponse } from "../../../../lib/server/httpErrors";
import { readBoundedJson } from "../../../../lib/server/readBoundedJson";

export const runtime = "edge";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    const { id } = await context.params;
    const evidence = await updateHrEvidence(env.DB, scope, id, await readBoundedJson(request, 32_000));
    return Response.json(evidence, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, error, route: "/api/hr-evidence-links",
      fallbackCode: "HR_EVIDENCE_UPDATE_FAILED", fallbackMessage: "招聘摘要暂时无法更新。" });
  }
}
