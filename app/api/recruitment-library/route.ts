import { NextRequest, NextResponse } from "next/server";

import { hasOwnerPermissions } from "../../auth/roles";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import type { RecruitmentLibraryKind } from "../../specialists/specialistTypes";
import {
  createRecruitmentLibraryRecord,
  deleteRecruitmentLibraryRecord,
  listRecruitmentLibrary,
  updateRecruitmentLibraryRecord,
} from "../../../db/recruitmentLibrary";
import { errorResponse, expectedErrorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function expected(request: NextRequest, kind: "invalid_request" | "access_denied" | "resource_not_found") {
  return expectedErrorResponse({ request, route: "/api/recruitment-library", kind });
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return NextResponse.json({ records: [], role: session.role });
  try {
    return NextResponse.json({ records: await listRecruitmentLibrary(session.username, hasOwnerPermissions(session.role), session.accountGroup), role: session.role });
  } catch (error) {
    return errorResponse({ request, route: "/api/recruitment-library", error, fallbackCode: "RECRUITMENT_LIBRARY_UNAVAILABLE", fallbackMessage: "招聘资料库暂时不可用。" });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return expected(request, "access_denied");
  const body = record(await request.json().catch(() => null));
  const kind = body.kind === "talent" ? "talent" : body.kind === "job" ? "job" : "";
  if (!kind) return expected(request, "invalid_request");
  try {
    const item = await createRecruitmentLibraryRecord({ username: session.username, accountGroup: session.accountGroup, kind: kind as RecruitmentLibraryKind, value: record(body.value) });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    return errorResponse({ request, route: "/api/recruitment-library", error, fallbackCode: "RECRUITMENT_LIBRARY_SAVE_FAILED", fallbackMessage: "资料保存失败。" });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return expected(request, "access_denied");
  const body = record(await request.json().catch(() => null));
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return expected(request, "invalid_request");
  try {
    const item = await updateRecruitmentLibraryRecord({ username: session.username, accountGroup: session.accountGroup, canManageAll: hasOwnerPermissions(session.role), id, value: record(body.value) });
    return item ? NextResponse.json({ item }) : expected(request, "resource_not_found");
  } catch (error) {
    return errorResponse({ request, route: "/api/recruitment-library", error, fallbackCode: "RECRUITMENT_LIBRARY_UPDATE_FAILED", fallbackMessage: "资料更新失败。" });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return expected(request, "access_denied");
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!id) return expected(request, "invalid_request");
  try {
    const deleted = await deleteRecruitmentLibraryRecord(session.username, hasOwnerPermissions(session.role), id, session.accountGroup);
    return deleted ? NextResponse.json({ deleted: true }) : expected(request, "resource_not_found");
  } catch (error) {
    return errorResponse({ request, route: "/api/recruitment-library", error, fallbackCode: "RECRUITMENT_LIBRARY_DELETE_FAILED", fallbackMessage: "资料删除失败。" });
  }
}
