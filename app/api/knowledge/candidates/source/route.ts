import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../../auth/singleUserAuth";
import { hasOwnerPermissions } from "../../../../auth/roles";
import { getKnowledgeCandidateById } from "../../../../../db/knowledgeFlywheel";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../../lib/server/filePolicy";
import { errorResponse } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { code: "MISSING_ID", error: "缺少候选知识ID。" },
      { status: 400 },
    );
  }
  const candidate = await getKnowledgeCandidateById(id, session);
  if (!candidate) {
    return NextResponse.json(
      { code: "NOT_FOUND", error: "没有找到对应原件。" },
      { status: 404 },
    );
  }
  const ownsCandidate =
    candidate.submittedBy.toLowerCase() === session.username.toLowerCase();
  const canGovernShared =
    hasOwnerPermissions(session.role) && candidate.libraryScope === "shared";
  if (!ownsCandidate && !canGovernShared && session.platformRole !== "platform_owner") {
    return NextResponse.json(
      { code: "FORBIDDEN", error: "你无权读取这份原件。" },
      { status: 403 },
    );
  }
  if (!candidate.sourceObjectKey) {
    return NextResponse.json(
      { code: "SOURCE_UNAVAILABLE", error: "这条记录没有保存原始文件。" },
      { status: 404 },
    );
  }
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) {
    return NextResponse.json(
      { code: "SOURCE_UNAVAILABLE", error: "原始文件暂时不可用。" },
      { status: 404 },
    );
  }
  const filename = normalizeFilename(candidate.sourceName);
  const prefixObject = await bucket.get(candidate.sourceObjectKey, {
    range: { offset: 0, length: 4096 },
  });
  if (!prefixObject) {
    return NextResponse.json(
      { code: "SOURCE_UNAVAILABLE", error: "原始文件暂时不可用。" },
      { status: 404 },
    );
  }
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "knowledge",
      size: prefixObject.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/knowledge/candidates/source",
      error,
      fallbackCode: "KNOWLEDGE_SOURCE_INSPECTION_FAILED",
      fallbackMessage: "原始文件校验失败。",
    });
  }
  const current = await getKnowledgeCandidateById(id, session);
  if (!current || current.sourceObjectKey !== candidate.sourceObjectKey) return NextResponse.json({ error: "原件已不可访问。" }, { status: 404 });
  const object = await bucket.get(candidate.sourceObjectKey);
  if (!object) {
    return NextResponse.json(
      { code: "SOURCE_UNAVAILABLE", error: "原始文件暂时不可用。" },
      { status: 404 },
    );
  }
  return new Response(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: false,
      contentLength: object.size,
    }),
  });
}


export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/candidates/source", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}
