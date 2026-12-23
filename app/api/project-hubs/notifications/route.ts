import { errorResponse } from "../../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import { getProjectHubForUser, getReadableProjectHub } from "../../../../db/projectHubs";
import {
  listProjectNotifications,
  markAllProjectNotificationsRead,
  markProjectNotificationRead,
} from "../../../../db/projectNotifications";

export const runtime = "edge";

function invalid(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function access(request: NextRequest, projectId: string, readOnly = false) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return { response: unauthorizedResponse() };
  if (session.role === "visitor") return { response: invalid("Visitor 无权访问项目通知。", 403) };
  const project = projectId
    ? readOnly
      ? await getReadableProjectHub(session.username, session.role, projectId, session.accountGroup)
      : await getProjectHubForUser(session.username, projectId, session.accountGroup)
    : null;
  if (!project) {
    return { response: invalid("项目不存在或你无权访问。", 404) };
  }
  return { session, project };
}

async function handleGET(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  if (!projectId) return invalid("缺少项目编号。");
  const auth = await access(request, projectId, true);
  if ("response" in auth) return auth.response;
  const notifications = await listProjectNotifications({
    accountGroup: auth.session.accountGroup,
    recipientRole: auth.session.role,
    projectId,
    recipientUsername: auth.session.username,
  });
  return NextResponse.json({
    notifications,
    unreadCount: notifications.filter((item) => !item.readAt).length,
  });
}

async function handlePATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const projectId =
    typeof body?.projectId === "string" ? body.projectId.trim() : "";
  if (!projectId) return invalid("缺少项目编号。");
  const auth = await access(request, projectId);
  if ("response" in auth) return auth.response;
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (id) {
    const ok = await markProjectNotificationRead({
    accountGroup: auth.session.accountGroup,
    recipientRole: auth.session.role,
      id,
      projectId,
      recipientUsername: auth.session.username,
    });
    return ok
      ? NextResponse.json({ ok: true })
      : invalid("通知不存在或已经处理。", 404);
  }
  const updated = await markAllProjectNotificationsRead({
    accountGroup: auth.session.accountGroup,
    recipientRole: auth.session.role,
    projectId,
    recipientUsername: auth.session.username,
  });
  return NextResponse.json({ ok: true, updated });
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/notifications", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/notifications", error,
    fallbackCode: "PROJECT_REQUEST_FAILED", fallbackMessage: "项目请求未完成，请稍后重试。" }); }
}
