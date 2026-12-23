import { env } from "cloudflare:workers";

import { resolveAccessManifest } from "../../auth/accessManifest";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import {
  clearAuthorizedTerminalRuns,
  aiRunListCursor,
  deleteAuthorizedTerminalRun,
  getUnifiedRun,
  listUnifiedRuns,
  purgeExpiredAiRuns,
  recordApplyReceipt,
  requestRunCancel,
  retryRun,
  reviewRun,
  type AiRunActor,
  type CreateApplyReceiptInput,
} from "../../../features/ai/runRepository";
import { applyPendingAiReceipt, correctPendingAiReceipt } from "../../../features/ai/executionContext";
import {
  AI_REVIEW_DECISIONS,
  AI_RUN_STATUSES,
  decodeAiRunKey,
  type AiReviewDecision,
  type AiRunStatus,
  type AiRunView,
} from "../../../features/ai/runTypes";
import { DomainError, errorResponse, requestCorrelationId } from "../../../lib/server/httpErrors";

const ROUTE = "/api/ai-runs";
const MAX_BODY_LENGTH = 750_000;
const ACTIONS = ["apply", "cancel", "correct", "retry", "review"] as const;
type Action = typeof ACTIONS[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value: unknown, max = 512) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max
    ? value.trim()
    : null;
}

function aiError(kind: "access" | "conflict" | "deferred" | "invalid" | "not-found") {
  const definitions = {
    access: { code: "AI_RUN_ACCESS_DENIED", status: 403, publicMessage: "当前账号没有 AI 运行中心的访问权限。", reasonCode: "ai_run_access_denied" },
    conflict: { code: "AI_RUN_CONFLICT", status: 409, publicMessage: "AI 运行状态已变化，请刷新后重试。", reasonCode: "ai_run_conflict" },
    deferred: { code: "AI_APPLY_DEFERRED", status: 503, publicMessage: "写入回执已保留，系统将在安全恢复后继续处理。", reasonCode: "ai_apply_deferred" },
    invalid: { code: "AI_RUN_REQUEST_INVALID", status: 400, publicMessage: "AI 运行请求内容无效。", reasonCode: "ai_run_request_invalid" },
    "not-found": { code: "AI_RUN_NOT_FOUND", status: 404, publicMessage: "AI 运行不存在或无权访问。", reasonCode: "ai_run_not_found" },
  } as const;
  return new DomainError(definitions[kind]);
}

function success(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function publicRun(run: AiRunView): AiRunView {
  return { ...run, inputSnapshot: null };
}

function fail(request: Request, error: unknown) {
  if (error instanceof DomainError) {
    return errorResponse({ request, route: ROUTE, error, fallbackCode: "AI_RUN_REQUEST_FAILED", fallbackMessage: "AI 运行请求无法完成。" });
  }
  const code = isRecord(error) ? error.code : undefined;
  const name = error instanceof Error ? error.name : "";
  // A denied deletion used to be reported as "not found", which hid the real reason from the user.
  const mapped = code === "AI_RUN_NOT_FOUND"
    ? aiError("not-found")
    : code === "AI_RUN_ACCESS_DENIED"
      ? aiError("access")
      : code === "AI_RUN_INVALID"
        ? aiError("invalid")
        : code === "AI_RUN_CONFLICT" || name === "AiApplyVersionConflictError"
          ? aiError("conflict")
          : null;
  return errorResponse({
    request,
    route: ROUTE,
    error: mapped ?? error,
    fallbackCode: "AI_RUN_REQUEST_FAILED",
    fallbackMessage: "AI 运行请求无法完成。",
  });
}

function actorFrom(session: Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>): AiRunActor {
  if (!session) throw aiError("not-found");
  return { accountGroup: session.accountGroup, role: session.role, userId: session.userId, username: session.username };
}

async function requireAiRunAccess(
  session: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>,
  mode: "delete" | "read" | "write",
) {
  const access = (await resolveAccessManifest(session)).capabilities["ai.runs"];
  if (!access.canView
    || (mode === "write" && !access.canEdit)
    || (mode === "delete" && !access.canDelete)) throw aiError("access");
}

function refFromRunKey(value: unknown) {
  const runKey = nonEmpty(value, 2_048);
  if (!runKey) throw aiError("invalid");
  try {
    return decodeAiRunKey(runKey);
  } catch {
    throw aiError("invalid");
  }
}

async function parsePatchBody(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_LENGTH) throw aiError("invalid");
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || JSON.stringify(body).length > MAX_BODY_LENGTH) throw aiError("invalid");
  const action = body.action;
  const expectedStatus = body.expectedStatus;
  if (!ACTIONS.includes(action as Action) || !AI_RUN_STATUSES.includes(expectedStatus as AiRunStatus)) {
    throw aiError("invalid");
  }
  return { action: action as Action, body, expectedStatus: expectedStatus as AiRunStatus, ref: refFromRunKey(body.runKey) };
}

function receiptInput(body: Record<string, unknown>, actor: AiRunActor, correction = false): CreateApplyReceiptInput {
  const idempotencyKey = nonEmpty(body.idempotencyKey, 240);
  const targetType = nonEmpty(body.targetType, 120);
  const targetId = nonEmpty(body.targetId, 512);
  const targetVersionBefore = body.targetVersionBefore;
  const correctionOfReceiptId = correction ? nonEmpty(body.correctionOfReceiptId, 512) : undefined;
  if (!idempotencyKey || !targetType || !targetId
    || typeof targetVersionBefore !== "number" || !Number.isInteger(targetVersionBefore) || targetVersionBefore < 0
    || (correction && !correctionOfReceiptId)) {
    throw aiError("invalid");
  }
  return {
    beforeSnapshot: body.beforeSnapshot ?? {},
    ...(correctionOfReceiptId ? { correctionOfReceiptId } : {}),
    idempotencyKey,
    plannedSnapshot: correction ? body.correction ?? {} : body.plannedSnapshot ?? {},
    reviewerUsername: actor.username,
    targetId,
    targetType,
    targetVersionBefore,
  };
}

export async function GET(request: Request) {
  try {
    const session = await getAuthenticatedUserFromRequest(request as never);
    if (!session) return unauthorizedResponse(request);
    await requireAiRunAccess(session, "read");
    const actor = actorFrom(session);
    const database = (env as { DB?: D1Database }).DB;
    if (!database) throw new Error("AI_RUN_DATABASE_UNAVAILABLE");
    await purgeExpiredAiRuns(database, actor);
    const url = new URL(request.url);
    if (url.searchParams.has("runKey")) {
      const run = await getUnifiedRun(database, actor, refFromRunKey(url.searchParams.get("runKey")));
      if (!run) throw aiError("not-found");
      return success({ run: publicRun(run) });
    }
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit === null ? 100 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw aiError("invalid");
    const cursor = url.searchParams.get("cursor") ?? "";
    if (cursor.length > 2048) throw aiError("invalid");
    const runs = await listUnifiedRuns(database, actor, limit, cursor);
    return success({ runs: runs.map(publicRun), page: { hasMore: runs.length === limit, nextCursor: runs.length === limit ? aiRunListCursor(runs[runs.length - 1]) : "", limit } });
  } catch (error) {
    return fail(request, error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getAuthenticatedUserFromRequest(request as never);
    if (!session) return unauthorizedResponse(request);
    await requireAiRunAccess(session, "delete");
    const database = (env as { DB?: D1Database }).DB;
    if (!database) throw new Error("AI_RUN_DATABASE_UNAVAILABLE");
    const actor = actorFrom(session);
    const url = new URL(request.url);
    if (url.searchParams.has("runKey")) {
      const deleted = await deleteAuthorizedTerminalRun(database, actor, refFromRunKey(url.searchParams.get("runKey")));
      return success({ deleted });
    }
    const cleared = await clearAuthorizedTerminalRuns(database, actor);
    return success({ cleared });
  } catch (error) {
    return fail(request, error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getAuthenticatedUserFromRequest(request as never);
    if (!session) return unauthorizedResponse(request);
    await requireAiRunAccess(session, "write");
    const actor = actorFrom(session);
    const database = (env as { DB?: D1Database }).DB;
    if (!database) throw new Error("AI_RUN_DATABASE_UNAVAILABLE");
    const { action, body, expectedStatus, ref } = await parsePatchBody(request);
    const run = await getUnifiedRun(database, actor, ref);
    if(!run&&action==='apply'&&expectedStatus==='reviewed'&&ref.store==='generic'){
      // Adoption advances the human draft, intentionally making the old AI snapshot
      // unreadable. Only exact, live-authorized receipt replay may cross that boundary.
      const applied=await database.prepare("SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=? AND surface='talent-development' AND status='applied'").bind(actor.accountGroup?.accountGroupId,ref.id).first();
      if(applied){const replay=await recordApplyReceipt(database,actor,ref,receiptInput(body,actor));if(replay.status==='applied')return success({receipt:replay});}
    }
    if (!run) throw aiError("not-found");
    if (run.status !== expectedStatus) {
      if (action === "apply" && expectedStatus === "reviewed" && run.status === "applied") {
        const replay = await recordApplyReceipt(database, actor, ref, receiptInput(body, actor));
        if (replay.status === "applied") return success({ receipt: replay });
      }
      throw aiError("conflict");
    }

    if (action === "cancel") {
      if (run.status !== "queued" && run.status !== "running") throw aiError("conflict");
      return success({ run: publicRun(await requestRunCancel(database, actor, ref)) });
    }

    if (action === "review") {
      const decision = body.decision;
      if (run.status !== "succeeded") throw aiError("conflict");
      if (!AI_REVIEW_DECISIONS.includes(decision as AiReviewDecision)) throw aiError("invalid");
      const note = typeof body.note === "string" ? body.note.slice(0, 4_000) : "";
      return success({ run: publicRun(await reviewRun(database, actor, ref, decision as AiReviewDecision, note)) });
    }

    if (action === "retry") {
      if (!["canceled", "failed", "rejected"].includes(run.status)) throw aiError("conflict");
      const retried = await retryRun(database, actor, ref);
      return success({ run: publicRun(retried) }, 202);
    }

    const correction = action === "correct";
    if ((!correction && run.status !== "reviewed") || (correction && run.status !== "applied")) throw aiError("conflict");
    if (correction && !Object.hasOwn(body, "correction")) throw aiError("invalid");
    const receipt = await recordApplyReceipt(database, actor, ref, receiptInput(body, actor, correction));
    if (receipt.status === "applied") return success({ receipt });
    if (receipt.status === "failed") {
      return Response.json(
        { code: "AI_APPLY_CONFLICT", error: "目标记录已发生变化，写入未执行。", receipt, requestId: requestCorrelationId(request) },
        { status: 409, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    try {
      const completed = correction
        ? await correctPendingAiReceipt(receipt, body.correction, { database })
        : await applyPendingAiReceipt(receipt, { database });
      if (completed.status === "failed") {
        return Response.json(
          { code: "AI_APPLY_CONFLICT", error: "目标记录已发生变化，写入未执行。", receipt: completed, requestId: requestCorrelationId(request) },
          { status: 409, headers: { "Cache-Control": "private, no-store" } },
        );
      }
      return success({ receipt: completed });
    } catch (error) {
      if (error instanceof Error && error.name === "AiApplyVersionConflictError") {
        const latest = await getUnifiedRun(database, actor, ref).catch(() => null);
        const failedReceipt = latest?.receipt ?? {
          ...receipt,
          errorCode: "AI_APPLY_VERSION_CONFLICT",
          status: "failed" as const,
        };
        return Response.json(
          { code: "AI_APPLY_CONFLICT", error: "目标记录已发生变化，写入未执行。", receipt: failedReceipt, requestId: requestCorrelationId(request) },
          { status: 409, headers: { "Cache-Control": "private, no-store" } },
        );
      }
      throw aiError("deferred");
    }
  } catch (error) {
    return fail(request, error);
  }
}
