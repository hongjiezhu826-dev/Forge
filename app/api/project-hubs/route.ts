import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import type { ProjectHub } from "../../projects/projectHubTypes";
import { canAdminEditProject } from "../../auth/roles";
import {
  createProjectHub,
  deleteProjectHub,
  getProjectDeletionImpact,
  getProjectHubForUser,
  listReadableProjectHubs,
  ProjectConflictError,
  updateProjectHub,
} from "../../../db/projectHubs";
import { materializeAutomationCandidates } from "../../../db/automations";
import { errorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function forbidden() {
  return NextResponse.json(
    {
      code: "PROJECT_HUB_DISABLED",
      error: "访客不会建立长期项目，请使用 Member 或 Owner 账号。",
    },
    { status: 403 },
  );
}

async function payload(request: NextRequest) {
  try {
    return (await request.json()) as unknown;
  } catch {
    return null;
  }
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  if (session.role === "visitor") return NextResponse.json({ projects: [] });
  const impactId = request.nextUrl.searchParams.get("impact")?.trim();
  if (impactId) {
    const impact = await getProjectDeletionImpact(session.username, session.role, impactId, session.accountGroup);
    return impact ? NextResponse.json({ impact }) : NextResponse.json({ error: "项目不存在或无权归档。" }, { status: 404 });
  }
  const projects = await listReadableProjectHubs(session.username, session.role, session.accountGroup);
  return NextResponse.json({ projects });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  if (session.role === "visitor") return forbidden();
  const body = await payload(request);
  const item =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  if (item.action !== undefined) return NextResponse.json({ code: "UNSUPPORTED_PROJECT_ACTION", error: "不支持此项目操作。" }, { status: 400 });
  const source = ["blank", "workbench", "quickstart", "rookie", "forge"].includes(
    String(item.source ?? ""),
  )
    ? (String(item.source) as ProjectHub["source"])
    : "blank";
  const templateId = typeof item.templateId === "string" ? item.templateId.trim() : "";
  const project = await createProjectHub({
    accountGroup: session.accountGroup,
    username: session.username,
    source,
    snapshot: item.snapshot,
    templateId,
  });
  return NextResponse.json({ project }, { status: 201 });
}

async function handlePATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  if (session.role === "visitor") return forbidden();
  const body = await payload(request);
  const item =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const id = typeof item.id === "string" ? item.id.trim() : "";
  if (!id) {
    return NextResponse.json(
      { code: "MISSING_PROJECT", error: "缺少项目ID。" },
      { status: 400 },
    );
  }
  if (session.role === "admin") {
    const existing = await getProjectHubForUser(session.username, id, session.accountGroup);
    if (!existing || !canAdminEditProject(session.role, existing.accessRole)) {
      return NextResponse.json(
        { code: "PROJECT_PM_REQUIRED", error: "管理员只有担任项目PM时才能修改已有项目和排期。" },
        { status: 403 },
      );
    }
  }
  let project: ProjectHub | null;
  try {
    project = await updateProjectHub({
      accountGroup: session.accountGroup,
      username: session.username,
      role: session.role,
      id,
      value: item.project,
      expectedVersion: Number(item.expectedVersion) || undefined,
    });
  } catch (cause) {
    if (cause instanceof ProjectConflictError) {
      return NextResponse.json({ code: "PROJECT_VERSION_CONFLICT", error: cause.message, current: cause.current }, { status: 409 });
    }
    return errorResponse({
      request,
      route: "/api/project-hubs",
      error: cause,
      fallbackCode: "PROJECT_UPDATE_FAILED",
      fallbackMessage: "项目更新未完成。",
    });
  }
  if (!project) {
    return NextResponse.json(
      { code: "PROJECT_NOT_FOUND", error: "没有找到你的这个项目。" },
      { status: 404 },
    );
  }
  await materializeAutomationCandidates(session.username, session.role, session.accountGroup);
  return NextResponse.json({ project });
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  if (session.role === "visitor") return forbidden();
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      { code: "MISSING_PROJECT", error: "缺少项目ID。" },
      { status: 400 },
    );
  }
  const impact = await getProjectDeletionImpact(session.username, session.role, id, session.accountGroup);
  const deleted = await deleteProjectHub(session.username, session.role, id, session.accountGroup);
  if (!deleted) {
    return NextResponse.json(
      { code: "PROJECT_NOT_FOUND", error: "没有找到你的这个项目。" },
      { status: 404 },
    );
  }
  return NextResponse.json({ deleted: true, impact });
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}
