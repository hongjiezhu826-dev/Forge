import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import { canAdminEditProject, hasOwnerPermissions } from "../../auth/roles";
import { getProjectHubForManagement, getReadableProjectHub } from "../../../db/projectHubs";
import { errorResponse } from "../../../lib/server/httpErrors";
import type { AccountGroupContext } from "../../../db/accountGroupTypes";
import {
  createProjectRelation,
  deleteProjectActivity,
  deleteProjectRelation,
  listProjectMemory,
  listProjectRelationTargets,
  recordProjectActivity,
} from "../../../db/operatingMemory";

export const runtime = "edge";

async function accessible(username: string, role: Parameters<typeof getProjectHubForManagement>[1], projectId: string, accountGroup?: AccountGroupContext) {
  return getProjectHubForManagement(username, role, projectId, accountGroup);
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  const project = projectId ? await getReadableProjectHub(session.username, session.role, projectId, session.accountGroup) : null;
  if (!projectId || !project) {
    return NextResponse.json({ error: "项目不存在或无权访问。" }, { status: 404 });
  }
  const [memory, relationTargets] = await Promise.all([
    listProjectMemory(projectId, session),
    listProjectRelationTargets(projectId, session),
  ]);
  return NextResponse.json({ ...memory, relationTargets });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return NextResponse.json({ error: "访客不能写入项目记忆。" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  const project = projectId ? await accessible(session.username, session.role, projectId, session.accountGroup) : null;
  if (!projectId || !project) {
    return NextResponse.json({ error: "项目不存在或无权访问。" }, { status: 404 });
  }
  if (!canAdminEditProject(session.role, project.accessRole)) {
    return NextResponse.json({ error: "管理员只有担任项目PM时才能修改已有项目。" }, { status: 403 });
  }
  if (body?.mode === "activity") {
    const summary = typeof body.summary === "string" ? body.summary.trim() : "";
    if (summary.length < 2) return NextResponse.json({ error: "请写下有效的进展说明。" }, { status: 400 });
    await recordProjectActivity({
      accountGroup: session.accountGroup,
      projectId,
      username: session.username,
      entityType: "project",
      entityId: projectId,
      action: "note",
      summary,
      detail: typeof body.detail === "string" ? body.detail : "",
    });
    return NextResponse.json(await listProjectMemory(projectId, session), { status: 201 });
  }
  const allowedTypes = new Set(["project", "knowledge", "deliverable", "decision", "metric", "task", "approval", "cycle", "template", "ai-run"]);
  const allowedRelations = new Set(["relates", "supports", "blocks", "produced_from", "supersedes", "blocked_by", "duplicates", "parent_of"]);
  const toType = typeof body?.toType === "string" ? body.toType : "";
  const toId = typeof body?.toId === "string" ? body.toId.trim() : "";
  const relationType = typeof body?.relationType === "string" ? body.relationType : "";
  if (!allowedTypes.has(toType) || !allowedRelations.has(relationType) || !toId) {
    return NextResponse.json({ error: "请完整选择关系和目标。" }, { status: 400 });
  }
  let targetTitle = toId;
  if (toType === "task") {
    const target = project.actions.find((item: { id: string; task: string }) => item.id === toId);
    if (!target) return NextResponse.json({ error: "该任务不存在或已经从项目移除。" }, { status: 404 });
    targetTitle = target.task;
  } else if (["deliverable", "approval", "cycle", "template", "ai-run"].includes(toType)) {
    const targets = await listProjectRelationTargets(projectId, session);
    const target = targets.find((item) => item.type === toType && item.id === toId);
    if (!target) return NextResponse.json({ error: "该对象不存在或不属于当前项目。" }, { status: 404 });
    targetTitle = target.title;
  }
  const relation = await createProjectRelation({
    accountGroup: session.accountGroup,
    targetTitle,
    projectId,
    fromType: "project",
    fromId: projectId,
    relationType,
    toType,
    toId: toId.slice(0, 160),
    label: typeof body?.label === "string" ? body.label : "",
    createdBy: session.username,
  });
  return NextResponse.json({ relation }, { status: 201 });
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return NextResponse.json({ error: "访客不能删除项目关系。" }, { status: 403 });
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const project = projectId ? await accessible(session.username, session.role, projectId, session.accountGroup) : null;
  if (!projectId || !id || !project) {
    return NextResponse.json({ error: "项目不存在或无权访问。" }, { status: 404 });
  }
  if (!canAdminEditProject(session.role, project.accessRole)) {
    return NextResponse.json({ error: "管理员只有担任项目PM时才能修改已有项目。" }, { status: 403 });
  }
  if (request.nextUrl.searchParams.get("kind") === "activity") {
    const deleted = await deleteProjectActivity(
      projectId,
      id,
      session.username,
      hasOwnerPermissions(session.role) || ["sponsor", "pm", "pmo"].includes(project.accessRole),
      session.accountGroup,
    );
    if (!deleted) {
      return NextResponse.json(
        { error: "只有记录人或项目管理角色可以删除这条活动。" },
        { status: 403 },
      );
    }
    return NextResponse.json({ deleted: true });
  }
  return NextResponse.json({ deleted: await deleteProjectRelation(projectId, id, session) });
}


export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/operating-memory", error,
    fallbackCode: "PROJECT_MEMORY_REQUEST_FAILED", fallbackMessage: "项目记录请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/operating-memory", error,
    fallbackCode: "PROJECT_MEMORY_REQUEST_FAILED", fallbackMessage: "项目记录请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/operating-memory", error,
    fallbackCode: "PROJECT_MEMORY_REQUEST_FAILED", fallbackMessage: "项目记录请求未完成，请稍后重试。" }); }
}
