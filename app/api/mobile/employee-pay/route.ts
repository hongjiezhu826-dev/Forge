import type { NextRequest } from "next/server";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { readEmployeePayroll } from "../../../m/analytics/payrollData";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    assertAccountGroupRequest(request, requireTenantScope(session));
    const detail = await readEmployeePayroll(session, request.nextUrl.searchParams.get("employeeId"));
    return Response.json(detail, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, error, route: "/api/mobile/employee-pay", fallbackCode: "EMPLOYEE_PAY_READ_FAILED", fallbackMessage: "暂时无法读取薪资档案。" });
  }
}
