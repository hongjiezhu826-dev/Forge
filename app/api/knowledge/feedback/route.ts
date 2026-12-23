import { errorResponse } from "../../../../lib/server/httpErrors";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import { hasOwnerPermissions } from "../../../auth/roles";
import {
  createProjectFeedback,
  getKnowledgeMetrics,
  listProjectFeedback,
  type FeedbackAdoption,
} from "../../../../db/knowledgeFlywheel";

export const runtime = "edge";

const VALID_ADOPTION = new Set<FeedbackAdoption>([
  "adopted",
  "modified",
  "rejected",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasOwnerPermissions(session.role)) {
    return NextResponse.json(
      { code: "FORBIDDEN", error: "只有Owner或管理员可以查看知识效果总览。" },
      { status: 403 },
    );
  }
  const [metrics, feedback] = await Promise.all([
    getKnowledgeMetrics(session),
    listProjectFeedback(30, session),
  ]);
  return NextResponse.json({ metrics, feedback });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "无法读取项目反馈。" },
      { status: 400 },
    );
  }
  if (!isRecord(payload)) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", error: "项目反馈格式不正确。" },
      { status: 400 },
    );
  }
  const projectName =
    typeof payload.projectName === "string"
      ? payload.projectName.trim().slice(0, 160)
      : "";
  const projectId =
    typeof payload.projectId === "string" && payload.projectId.trim()
      ? payload.projectId.trim().slice(0, 160)
      : `manual-${crypto.randomUUID()}`;
  const adoption = VALID_ADOPTION.has(payload.adoption as FeedbackAdoption)
    ? (payload.adoption as FeedbackAdoption)
    : null;
  const changeSummary =
    typeof payload.changeSummary === "string"
      ? payload.changeSummary.trim().slice(0, 2_000)
      : "";
  const outcome =
    typeof payload.outcome === "string"
      ? payload.outcome.trim().slice(0, 3_000)
      : "";
  const outcomeSignal =
    typeof payload.outcomeSignal === "string"
      ? payload.outcomeSignal.trim().slice(0, 2_000)
      : "";
  const knowledgeIds = Array.isArray(payload.knowledgeIds)
    ? payload.knowledgeIds
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  if (!projectName || !adoption) {
    return NextResponse.json(
      { code: "MISSING_FIELDS", error: "请填写项目名称并选择采用情况。" },
      { status: 400 },
    );
  }
  const feedback = await createProjectFeedback({ accountGroup: session.accountGroup,
    projectId,
    projectName,
    username: session.username,
    adoption,
    changeSummary,
    outcome,
    outcomeSignal,
    knowledgeIds,
  });
  return NextResponse.json({ feedback }, { status: 201 });
}


export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/feedback", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/knowledge/feedback", error,
    fallbackCode: "KNOWLEDGE_REQUEST_FAILED", fallbackMessage: "知识请求未完成，请稍后重试。" }); }
}
