import { errorResponse } from "../../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import {
  answerProjectInvitation,
  getProjectPermission,
  inviteProjectMember,
  listProjectMembers,
  removeProjectMember,
  updateProjectMemberRole,
} from "../../../../db/projectMembers";
import { getProjectHubForManagement, getReadableProjectHub } from "../../../../db/projectHubs";
import { sendPrivateMessage } from "../../../../db/messages";
import type { ProjectRole } from "../../../projects/projectHubTypes";
import { canAdminEditProject } from "../../../auth/roles";

export const runtime = "edge";

const ROLES = new Set<ProjectRole>([
  "sponsor",
  "pm",
  "pmo",
  "sup",
  "lead",
  "contributor",
  "viewer",
]);
const MANAGERS = new Set<ProjectRole>(["sponsor", "pm", "pmo"]);

function invalid(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid("Visitor 无权查看项目成员。", 403);
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  if (!projectId) return invalid("缺少项目编号。");
  const project = await getReadableProjectHub(session.username, session.role, projectId, session.accountGroup);
  if (!project) return invalid("你没有查看该项目成员的权限。", 403);
  return NextResponse.json({ members: await listProjectMembers(projectId, session) });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid("Visitor 无权管理项目成员。", 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const projectRole =
    typeof body?.projectRole === "string" && ROLES.has(body.projectRole as ProjectRole)
      ? (body.projectRole as ProjectRole)
      : null;
  if (!projectId || !username || !projectRole) return invalid("请填写账号并选择项目角色。");
  const permission = await getProjectPermission(session.username, projectId, session.accountGroup);
  const currentProjectRole = permission?.owner ? "pm" : permission?.role;
  const managedProject = await getProjectHubForManagement(session.username, session.role, projectId, session.accountGroup);
  if (!managedProject || (session.role !== "owner" && (!permission || !canAdminEditProject(session.role, currentProjectRole) || (!permission.owner && !MANAGERS.has(permission.role))))) {
    return invalid("只有项目 Owner、Sponsor、PM 或 PMO 可以分发项目。", 403);
  }
  if (username.toLowerCase() === session.username.toLowerCase()) {
    return invalid("当前账号已经在项目中。");
  }
  const project = managedProject;
  const member = await inviteProjectMember({
    accountGroup: session.accountGroup,
    projectId,
    username,
    projectRole,
    invitedBy: session.username,
  });
  await sendPrivateMessage({ accountGroup: session.accountGroup,
    senderUsername: session.username,
    recipientUsername: member.username,
    content: `邀请你以 ${projectRole.toUpperCase()} 身份加入项目“${project.name}”。`,
    messageType: "project_card",
    referenceId: project.id,
    metadata: {
      projectName: project.name,
      projectRole,
      invitationStatus: "invited",
    },
  });
  return NextResponse.json({ member }, { status: 201 });
}

async function handlePATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid("Visitor 无权处理项目邀请。", 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  if (body?.action === "role") {
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const projectRole = body.projectRole as ProjectRole;
    const expectedRole = body.expectedRole as ProjectRole;
    if (!projectId || !username || !["sponsor", "pm", "pmo", "contributor"].includes(projectRole) || !ROLES.has(expectedRole)) return invalid("请选择成员和项目角色。");
    const managed = await getProjectHubForManagement(session.username, session.role, projectId, session.accountGroup);
    if (!managed || !canAdminEditProject(session.role, managed.accessRole) || !MANAGERS.has(managed.accessRole)) return invalid("你没有修改项目角色的权限。", 403);
    return NextResponse.json({ member: await updateProjectMemberRole({ actor: session, projectId, username, projectRole, expectedRole }) });
  }
  if (body?.action !== undefined || typeof body?.accept !== "boolean") return invalid("请选择邀请处理方式。");
  const accept = body?.accept === true;
  if (!projectId) return invalid("缺少项目编号。");
  const ok = await answerProjectInvitation({
    accountGroup: session.accountGroup,
    projectId,
    username: session.username,
    accept,
  });
  return ok
    ? NextResponse.json({ ok: true })
    : invalid("邀请已处理或不存在。", 404);
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid("Visitor 无权管理项目成员。", 403);
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  const username = request.nextUrl.searchParams.get("username")?.trim() ?? "";
  const permission = await getProjectPermission(session.username, projectId, session.accountGroup);
  const currentProjectRole = permission?.owner ? "pm" : permission?.role;
  const managedProject = await getProjectHubForManagement(session.username, session.role, projectId, session.accountGroup);
  if (!managedProject || (session.role !== "owner" && (!permission || !canAdminEditProject(session.role, currentProjectRole) || (!permission.owner && !MANAGERS.has(permission.role))))) {
    return invalid("你没有移除项目成员的权限。", 403);
  }
  const ok = await removeProjectMember({ actor: session, projectId, username });
  return ok ? NextResponse.json({ ok: true }) : invalid("没有找到该项目成员。", 404);
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/members", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/members", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/members", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/members", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}
