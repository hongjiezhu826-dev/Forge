import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import {
  createEmployee,
  getEmployeeGovernanceAccess,
  grantEmployeeManagerScope,
  importEmployees,
  listEmployeeGovernance,
  listEmployeeArchiveDirectory,
  moveEmployeeToTrash,
  purgeEmployee,
  restoreEmployee,
  reviewEmployeeChange,
  revokeEmployeeHrbpScope,
  revokeEmployeeManagerScope,
  updateEmployee,
} from "../../../../db/employeeGovernance";
import { errorResponse, expectedErrorResponse, expectedHttpError, type ExpectedHttpErrorKind } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const MAX_BODY_LENGTH = 500_000;

function response(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: PRIVATE_HEADERS });
}

function failure(request: NextRequest, cause: unknown) {
  return errorResponse({
    request,
    route: "/api/admin/employees",
    error: cause,
    fallbackCode: "EMPLOYEE_GOVERNANCE_UNAVAILABLE",
    fallbackMessage: "员工档案治理服务暂时不可用。",
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function authenticated(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  return session ? { session, denial: null } : { session: null, denial: unauthorizedResponse() };
}

async function bodyFrom(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body)) throw expectedHttpError("invalid_request");
  if (JSON.stringify(body).length > MAX_BODY_LENGTH) throw expectedHttpError("payload_too_large");
  return body;
}

function expected(request: NextRequest, kind: ExpectedHttpErrorKind) {
  return expectedErrorResponse({ request, route: "/api/admin/employees", kind });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticated(request);
    if (auth.denial || !auth.session) return auth.denial!;
    if (request.nextUrl.searchParams.get("access") === "1") return response({ access: await getEmployeeGovernanceAccess(auth.session) });
    if (request.nextUrl.searchParams.get("directory") === "1") {
      const workspace = await listEmployeeGovernance(auth.session);
      if (!workspace.access.canView) return expected(request, "access_denied");
      return response({
        employees: workspace.employees.map((employee) => ({
          id: employee.id,
          employeeNo: employee.employeeNo,
          ...(employee.rosterNumber && { rosterNumber: employee.rosterNumber }),
          name: employee.name,
          centerName: employee.centerName,
          departmentName: employee.departmentName,
          position: employee.position,
          jobLevel: employee.jobLevel,
          currentJobGrade: employee.currentJobGrade,
          qualificationLevel: employee.qualificationLevel,
        })),
      });
    }
    const directory = await listEmployeeArchiveDirectory(auth.session);
    return directory.access.canView ? response(directory) : expected(request, "access_denied");
  } catch (cause) {
    return failure(request, cause);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticated(request);
    if (auth.denial || !auth.session) return auth.denial!;
    const body = await bodyFrom(request);
    if (body.action === "create") {
      return response({ employee: await createEmployee(auth.session, body.employee) }, 201);
    }
    if (body.action === "bulk_import") {
      return response({ summary: await importEmployees(auth.session, body.rows) }, 201);
    }
    if (body.action === "grant_scope") {
      return response({ error: 'HRBP 角色已停用。', code: 'ROLE_RETIRED' }, 410);
    }
    if (body.action === "grant_manager_scope") {
      return response({ scope: await grantEmployeeManagerScope(auth.session, body) }, 201);
    }
    return expected(request, "invalid_request");
  } catch (cause) {
    return failure(request, cause);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await authenticated(request);
    if (auth.denial || !auth.session) return auth.denial!;
    const body = await bodyFrom(request);
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return expected(request, "invalid_request");
    if (body.action === "update") {
      if (!Number.isInteger(body.expectedVersion) || Number(body.expectedVersion) < 1) return expected(request, "invalid_request");
      return response(await updateEmployee(auth.session, id, body.patch, body.reason, body.expectedVersion));
    }
    if (body.action === "review") {
      if (body.decision !== "approved" && body.decision !== "rejected") {
        return expected(request, "invalid_request");
      }
      await reviewEmployeeChange(auth.session, id, body.decision, body.note);
      return response({ ok: true });
    }
    if (body.action === "restore") {
      await restoreEmployee(auth.session, id);
      return response({ ok: true });
    }
    if (body.action === "purge") {
      await purgeEmployee(auth.session, id);
      return response({ ok: true });
    }
    if (body.action === "revoke_scope") {
      await revokeEmployeeHrbpScope(auth.session, id);
      return response({ ok: true });
    }
    if (body.action === "revoke_manager_scope") {
      await revokeEmployeeManagerScope(auth.session, id);
      return response({ ok: true });
    }
    return expected(request, "invalid_request");
  } catch (cause) {
    return failure(request, cause);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await authenticated(request);
    if (auth.denial || !auth.session) return auth.denial!;
    const id = request.nextUrl.searchParams.get("id") ?? "";
    if (!id) return expected(request, "invalid_request");
    await moveEmployeeToTrash(auth.session, id);
    return response({ ok: true });
  } catch (cause) {
    return failure(request, cause);
  }
}
