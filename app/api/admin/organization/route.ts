import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { hasOwnerPermissions } from "../../../auth/roles";
import { createOrganizationOption, deleteOrganizationOption, listOrganizationDirectory, updateOrganizationOption, type OrganizationOptionKind } from "../../../../db/organizationDirectory";
import { errorResponse, expectedErrorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

async function access(request: NextRequest): Promise<{ response: Response } | { session: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>> }> {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return { response: unauthorizedResponse() };
  if (!hasOwnerPermissions(session.role)) {
    return { response: expectedErrorResponse({ request, route: "/api/admin/organization", kind: "access_denied" }) };
  }
  return { session };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function kind(value: unknown): OrganizationOptionKind | null {
  return value === "center" || value === "department" || value === "position" ? value : null;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await access(request);
    if ("response" in auth) return auth.response;
    return NextResponse.json(await listOrganizationDirectory(requireTenantScope(auth.session), { includeDisabled: true }), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/admin/organization", error, fallbackCode: "ORGANIZATION_LIST_FAILED", fallbackMessage: "内部信息暂时不可用。" });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await access(request);
    if ("response" in auth) return auth.response;
    const body = record(await request.json().catch(() => null));
    if (!body) return expectedErrorResponse({ request, route: "/api/admin/organization", kind: "invalid_request" });
    const optionKind = kind(body.kind);
    if (!optionKind) return expectedErrorResponse({ request, route: "/api/admin/organization", kind: "invalid_request" });
    return NextResponse.json(await createOrganizationOption(requireTenantScope(auth.session), { kind: optionKind, label: body.label, centerId: body.centerId, departmentId: body.departmentId }), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/admin/organization", error, fallbackCode: "ORGANIZATION_CREATE_FAILED", fallbackMessage: "新增内部信息失败。" });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await access(request);
    if ("response" in auth) return auth.response;
    const body = record(await request.json().catch(() => null));
    if (!body) return expectedErrorResponse({ request, route: "/api/admin/organization", kind: "invalid_request" });
    return NextResponse.json(await updateOrganizationOption(requireTenantScope(auth.session), { id: body.id, label: body.label, centerId: body.centerId, departmentId: body.departmentId, status: body.status }), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/admin/organization", error, fallbackCode: "ORGANIZATION_UPDATE_FAILED", fallbackMessage: "更新内部信息失败。" });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await access(request);
    if ("response" in auth) return auth.response;
    const body = record(await request.json().catch(() => null));
    if (!body) return expectedErrorResponse({ request, route: "/api/admin/organization", kind: "invalid_request" });
    return NextResponse.json(await deleteOrganizationOption(requireTenantScope(auth.session), body.id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse({ request, route: "/api/admin/organization", error, fallbackCode: "ORGANIZATION_DELETE_FAILED", fallbackMessage: "删除内部信息失败。" });
  }
}
