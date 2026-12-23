import { errorResponse } from "../../../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../../auth/singleUserAuth";
import {
  createKnowledgeCandidates,
  getActiveSharedCandidateBySourceAnchor,
  getKnowledgeCandidateById,
} from "../../../../../db/knowledgeFlywheel";
import {
  listKnowledgeItemsForRole,
  type KnowledgeItem,
} from "../../../../../db/knowledgeLibrary";

export const runtime = "edge";

function forbidden(error: string) {
  return NextResponse.json(
    { code: "FORBIDDEN", error },
    { status: 403 },
  );
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor" || session.role === "recruitment_specialist") {
    return forbidden("访客不能申请把个人知识转入共享库。");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "无法读取需要共享的个人知识。" },
      { status: 400 },
    );
  }
  const itemId =
    typeof body === "object" &&
    body !== null &&
    typeof (body as Record<string, unknown>).itemId === "string"
      ? String((body as Record<string, unknown>).itemId).trim()
      : "";
  if (!itemId) {
    return NextResponse.json(
      { code: "MISSING_ITEM", error: "缺少个人知识ID。" },
      { status: 400 },
    );
  }

  const personalItems = await listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
    includePaused: true,
    username: session.username,
    scope: "personal",
  });
  const item = personalItems.find(
    (candidate: KnowledgeItem) =>
      candidate.id === itemId &&
      (candidate.kind === "case" || candidate.kind === "background") &&
      candidate.ownerUsername.toLowerCase() === session.username.toLowerCase(),
  );
  if (!item) {
    return NextResponse.json(
      {
        code: "PERSONAL_CASE_NOT_FOUND",
        error: "没有找到属于当前账号的这条个人背景或案例。",
      },
      { status: 404 },
    );
  }

  const sourceAnchor = `personal-knowledge:${item.id}`;
  const existing = await getActiveSharedCandidateBySourceAnchor({ accountGroup: session.accountGroup,
    sourceAnchor,
    submittedBy: session.username,
  });
  if (existing) {
    return NextResponse.json(
      {
        code: "ALREADY_SUBMITTED",
        error:
          existing.status === "approved"
            ? "这条知识已经进入共享库。"
            : "这条知识已经提交，正在等待Owner审核。",
        candidate: existing,
      },
      { status: 409 },
    );
  }

  const originalCandidateId = item.sourceRef.startsWith("candidate:")
    ? item.sourceRef.slice("candidate:".length)
    : "";
  const originalCandidate = originalCandidateId
    ? await getKnowledgeCandidateById(originalCandidateId, session)
    : null;
  const [candidate] = await createKnowledgeCandidates({ accountGroup: session.accountGroup,
    sourceName: originalCandidate?.sourceName || item.title,
    sourceObjectKey: originalCandidate?.sourceObjectKey || "",
    sourceType: originalCandidate?.sourceType || "application/x-forge-knowledge",
    sourceSize: originalCandidate?.sourceSize || 0,
    sourceLocations:
      originalCandidate?.sourceLocations.length
        ? originalCandidate.sourceLocations
        : [item.sourceRef],
    submittedBy: session.username,
    libraryScope: "shared",
    extractionMode: originalCandidate?.extractionMode || "fallback",
    proposals: [{
      kind: item.kind,
      title: item.title,
      domain: item.domain,
      summary: item.summary,
      reuse: item.reuse,
      boundary: item.boundary,
      evidenceGrade: item.evidenceGrade === "E3" ? "E3" : "E4",
      visibility: "members",
      reviewDue: item.reviewDue,
      sourceAnchor,
      tags: item.tags,
    }],
  });

  return NextResponse.json(
    {
      candidate,
      message:
        `已提交共享申请。个人${item.kind === "background" ? "背景" : "案例"}继续保留；只有Owner批准后，共享库才会出现副本。`,
    },
    { status: 201 },
  );
}


export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/candidates/promote", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}
