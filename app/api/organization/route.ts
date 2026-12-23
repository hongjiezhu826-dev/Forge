import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { errorResponse } from "../../../lib/server/httpErrors";
import { listOrganizationDirectory } from "../../../db/organizationDirectory";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse();
    return NextResponse.json(await listOrganizationDirectory(requireTenantScope(session)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/organization", error, fallbackCode: "ORGANIZATION_LIST_FAILED", fallbackMessage: "内部信息暂时不可用。" });
  }
}
