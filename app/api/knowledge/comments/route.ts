import { errorResponse } from "../../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import { hasOwnerPermissions } from "../../../auth/roles";
import { listKnowledgeItemsForRole, type KnowledgeItem } from "../../../../db/knowledgeLibrary";
import {
  createKnowledgeComment,
  deleteKnowledgeComment,
  listKnowledgeComments,
} from "../../../../db/knowledgeComments";

export const runtime = "edge";

async function context(request: NextRequest, knowledgeId: string): Promise<
  { response: Response } | { session: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>; item: KnowledgeItem }
> {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return { response: unauthorizedResponse() };
  if (session.role === "visitor" || session.role === "recruitment_specialist") {
    return {
      response: NextResponse.json(
        { error: "当前账号无权参与共享案例评论。" },
        { status: 403 },
      ),
    };
  }
  const items = await listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
    username: session.username,
    scope: "shared",
    includePaused: hasOwnerPermissions(session.role),
  });
  const item = items.find(
    (candidate) => candidate.id === knowledgeId && candidate.kind === "case",
  );
  if (!item) {
    return {
      response: NextResponse.json(
        { error: "没有找到可评论的共享案例。" },
        { status: 404 },
      ),
    };
  }
  return { session, item };
}

async function handleGET(request: NextRequest) {
  const knowledgeId = request.nextUrl.searchParams.get("knowledgeId") ?? "";
  const auth = await context(request, knowledgeId);
  if ("response" in auth) return auth.response;
  return NextResponse.json({
    comments: await listKnowledgeComments(knowledgeId, auth.session),
    currentUsername: auth.session.username,
    isOwner: hasOwnerPermissions(auth.session.role),
  });
}

async function handlePOST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "无法读取评论。" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "评论格式不正确。" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const knowledgeId =
    typeof record.knowledgeId === "string" ? record.knowledgeId : "";
  const content = typeof record.content === "string" ? record.content.trim() : "";
  const auth = await context(request, knowledgeId);
  if ("response" in auth) return auth.response;
  if (!content || content.length > 1_000) {
    return NextResponse.json(
      { error: "评论需为1–1000字。" },
      { status: 400 },
    );
  }
  const comment = await createKnowledgeComment({
    accountGroup: auth.session.accountGroup,
    knowledgeId,
    username: auth.session.username,
    displayName: auth.session.displayName,
    content,
  });
  return NextResponse.json({ comment }, { status: 201 });
}

async function handleDELETE(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "无法读取删除操作。" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "删除操作格式不正确。" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const knowledgeId =
    typeof record.knowledgeId === "string" ? record.knowledgeId : "";
  const id = typeof record.id === "string" ? record.id : "";
  const auth = await context(request, knowledgeId);
  if ("response" in auth) return auth.response;
  const ok = await deleteKnowledgeComment({
    accountGroup: auth.session.accountGroup,
    knowledgeId,
    id,
    username: auth.session.username,
    isOwner: hasOwnerPermissions(auth.session.role),
  });
  return ok
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "没有权限删除该评论。" }, { status: 403 });
}


export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/comments", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/comments", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/comments", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}
