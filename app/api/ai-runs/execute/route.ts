import { env } from "cloudflare:workers";

import { resolveAccessManifest } from "../../../auth/accessManifest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { runAiRunNow } from "../../../../features/ai/executionContext";
import { getUnifiedRun, type AiRunActor } from "../../../../features/ai/runRepository";
import { decodeAiRunKey, type AiRunView } from "../../../../features/ai/runTypes";
import { DomainError, errorResponse } from "../../../../lib/server/httpErrors";

const ROUTE = "/api/ai-runs/execute";
const MAX_BODY_LENGTH = 4_096;

function domainError(kind: "access" | "invalid" | "not-found") {
  const definitions = {
    access: { code: "AI_RUN_ACCESS_DENIED", status: 403, publicMessage: "当前账号没有启动 AI 运行的权限。", reasonCode: "ai_run_access_denied" },
    invalid: { code: "AI_RUN_REQUEST_INVALID", status: 400, publicMessage: "AI 运行请求内容无效。", reasonCode: "ai_run_request_invalid" },
    "not-found": { code: "AI_RUN_NOT_FOUND", status: 404, publicMessage: "AI 运行不存在或无权访问。", reasonCode: "ai_run_not_found" },
  } as const;
  return new DomainError(definitions[kind]);
}

function publicRun(run: AiRunView): AiRunView {
  return { ...run, inputSnapshot: null };
}

function fail(request: Request, error: unknown) {
  return errorResponse({
    request,
    route: ROUTE,
    error,
    fallbackCode: "AI_RUN_EXECUTION_FAILED",
    fallbackMessage: "AI 运行未能完成。",
  });
}

export async function POST(request: Request) {
  try {
    const session = await getAuthenticatedUserFromRequest(request as never);
    if (!session) return unauthorizedResponse(request);
    const access = (await resolveAccessManifest(session)).capabilities["ai.runs"];
    if (!access.canView || !access.canEdit) throw domainError("access");
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_LENGTH) throw domainError("invalid");
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw domainError("invalid");
    const runKey = (body as Record<string, unknown>).runKey;
    if (typeof runKey !== "string" || !runKey.trim() || runKey.length > 2_048) throw domainError("invalid");
    let ref;
    try { ref = decodeAiRunKey(runKey.trim()); }
    catch { throw domainError("invalid"); }
    const database = (env as { DB?: D1Database }).DB;
    if (!database) throw new Error("AI_RUN_DATABASE_UNAVAILABLE");
    const actor: AiRunActor = { accountGroup: session.accountGroup, role: session.role, userId: session.userId, username: session.username };
    const visible = await getUnifiedRun(database, actor, ref);
    if (!visible) throw domainError("not-found");
    if (visible.surface === 'project-stakeholder-strategy') throw domainError("access");
    if (visible.status === "queued" || visible.status === "running") {
      await runAiRunNow(visible.ref, { database });
    }
    const completed = await getUnifiedRun(database, actor, ref);
    if (!completed) throw domainError("not-found");
    return Response.json({ run: publicRun(completed) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return fail(request, error);
  }
}
