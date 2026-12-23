import { NextResponse, type NextRequest } from "next/server";
import { AI_REQUEST_BYTES } from "../../../../lib/ai/longContext.mjs";
import { parseQualificationProviderOutput as parseProviderOutput } from "../../../../lib/qualification/generation/parser";
import { registerQualificationGeneration } from "../../../../lib/qualification/generation/service";
import { record, text } from "../../../../lib/qualification/generation/shared";
import { isGenerateAction } from "../../../../lib/qualification/generation/types";
import { errorResponse } from "../../../../lib/server/httpErrors";
import { resolveAccessManifest } from "../../../auth/accessManifest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { hasQualificationOwnerAuthority } from "../../../qualification/accessPolicy";

export { buildQualificationProviderBody } from "../../../../lib/qualification/generation/prompts";
export { generateQualificationRulesFallback } from "../../../../lib/qualification/generation/service";

export const runtime = "edge";

// AI 运行注册时读取此函数，沿用原入口的函数声明以保留模块初始化顺序。
export function parseQualificationProviderOutput(...args: Parameters<typeof parseProviderOutput>) {
  return parseProviderOutput(...args);
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasQualificationOwnerAuthority(session.role)) {
    return NextResponse.json({ error: "当前账号无权使用任职资格生成服务。" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = record(await request.json());
  } catch {
    return NextResponse.json({ error: "生成类型无效。" }, { status: 400 });
  }
  if (new TextEncoder().encode(JSON.stringify(body)).length > AI_REQUEST_BYTES) {
    return NextResponse.json({ error: "本次输入超过可处理容量，请减少选入的材料后重试。原文没有截断。" }, { status: 413 });
  }
  const action = text(body.action, "", 40);
  if (!isGenerateAction(action)) {
    return NextResponse.json({ error: "生成类型无效。" }, { status: 400 });
  }
  const qualificationAccess = (await resolveAccessManifest(session)).capabilities.qualification;
  if (!qualificationAccess.canEdit) {
    return NextResponse.json({ error: "当前账号无权生成任职资格候选结果。" }, { status: 403 });
  }

  const source = text(body.source, "provider", 40);
  if (source !== "provider" && source !== "rules-fallback") {
    return NextResponse.json({ error: "生成来源无效。" }, { status: 400 });
  }
  const nestedInput = record(body.input);
  const legacyPayload = record(body.payload);
  const input = Object.keys(nestedInput).length ? nestedInput : Object.keys(legacyPayload).length ? legacyPayload : body;
  const workspaceVersion = Math.max(0, Math.trunc(Number(body.workspaceVersion ?? input.workspaceVersion ?? 0) || 0));

  try {
    const result = await registerQualificationGeneration(session, { action, input, source, workspaceVersion });
    return NextResponse.json(result, {
      status: result.source === "provider" ? 202 : 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/qualification/generate",
      error,
      fallbackCode: "QUALIFICATION_GENERATION_REGISTRATION_FAILED",
      fallbackMessage: "任职资格候选结果暂时无法登记。",
    });
  }
}
