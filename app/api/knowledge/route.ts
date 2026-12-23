import { errorResponse } from "../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import {
  listKnowledgeItemsForRole,
  deleteKnowledgeItem,
  setKnowledgeItemStatus,
} from "../../../db/knowledgeLibrary";
import { hasOwnerPermissions } from "../../auth/roles";

export const runtime = "edge";

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  const items = await listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
    includePaused: hasOwnerPermissions(session.role),
    username: session.username,
  });
  return NextResponse.json({ items, role: session.role });
}

async function handlePATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "无法读取知识状态。" },
      { status: 400 },
    );
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", error: "知识状态格式不正确。" },
      { status: 400 },
    );
  }

  const { id, status } = payload as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !id.trim() ||
    (status !== "approved" && status !== "paused")
  ) {
    return NextResponse.json(
      { code: "INVALID_STATUS", error: "请选择启用或暂停。" },
      { status: 400 },
    );
  }

  const updated = await setKnowledgeItemStatus(id.trim(), status, {
    accountGroup: session.accountGroup,
    username: session.username,
    role: session.role,
  });
  if (!updated) {
    return NextResponse.json(
      { code: "KNOWLEDGE_NOT_FOUND", error: "这条知识不存在或你无权维护。" },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, id: id.trim(), status });
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      { code: "INVALID_ID", error: "没有找到要删除的个人知识。" },
      { status: 400 },
    );
  }
  const deleted = await deleteKnowledgeItem(id, {
    accountGroup: session.accountGroup,
    username: session.username,
    role: session.role,
  });
  if (!deleted) {
    return NextResponse.json(
      { code: "FORBIDDEN", error: "你无权删除这条知识。" },
      { status: 403 },
    );
  }
  return NextResponse.json({ ok: true, id });
}


export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}
