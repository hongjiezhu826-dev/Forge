import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { assertAccountGroupRequest } from "../../auth/accountGroupRequest";
import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import {
  listProbationRoster,
  prepareProbationRosterEmployee,
  rosterDirectory,
} from "../../../db/probationRosterIntake";
import {
  errorResponse,
  expectedHttpError,
} from "../../../lib/server/httpErrors";
import { readBoundedJson } from "../../../lib/server/readBoundedJson";

export const runtime = "edge";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
function id(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 128 ||
    /[\u0000-\u001f]/u.test(value)
  )
    throw expectedHttpError("invalid_request");
  return value.trim();
}
async function handle(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    const db = env.DB;
    if (request.method === "GET") {
      const value = new URL(request.url).searchParams.get("employeeId");
      return Response.json(
        await listProbationRoster(db, scope, value === null ? "" : id(value)),
        { headers },
      );
    }
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw expectedHttpError("invalid_request");
    const fields = body as Record<string, unknown>;
    const employeeId =
      fields.employeeId === undefined ? undefined : id(fields.employeeId);
    const { apps, verify } = rosterDirectory(scope);
    const result = await prepareProbationRosterEmployee(
      db,
      scope,
      {
        sourceId: id(fields.sourceId),
        departmentId: id(fields.departmentId),
        employeeId,
        ...(fields.caseId !== undefined && {caseId:id(fields.caseId)}),
        distinct: fields.distinct === true,
      },
      apps,
      verify,
    );
    return Response.json(result, { headers });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/probation-roster",
      error,
      fallbackCode: "PROBATION_ROSTER_FAILED",
      fallbackMessage: "花名册暂时无法读取或保存，请重试。",
    });
  }
}
export const GET = handle;
export const POST = handle;
