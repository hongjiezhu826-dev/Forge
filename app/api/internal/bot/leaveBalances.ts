import { env } from "cloudflare:workers";
import { getRuntimeEnv } from "../../../runtimeEnv";
import { currentLeaveSnapshot, readLeaveBalances } from "../../../../db/hrBotLeaveBalances";
import { DomainError, errorResponse } from "../../../../lib/server/httpErrors";
import { authenticateInternalBot, internalBotAuthFailure } from "../../../../lib/server/internalBotAuth";

export async function getLeaveBalances(request: Request, capability: "leaveBalances" | "legacyLeaveBalances") {
  try {
    const bot = await authenticateInternalBot(request, capability);
    if ('status' in bot) return internalBotAuthFailure(bot.status);
    const appId = getRuntimeEnv("HR_BOT_PROBATION_APP_ID")?.trim();
    if (!appId || !/^cli_[A-Za-z0-9_-]{1,120}$/u.test(appId)) {
      throw new DomainError({ code: "LEAVE_BALANCE_BOT_UNCONFIGURED", status: 503,
        publicMessage: "假期余额机器人尚未配置。", reasonCode: "leave_balance_bot_unconfigured" });
    }
    const snapshot = await currentLeaveSnapshot(env.DB, bot.accountGroupId);
    const etag = `"lb-v${snapshot.version}-${snapshot.id}-${appId}"`;
    const headers = { ETag: etag, "Cache-Control": "private, no-cache", Vary: "Authorization", "X-Content-Type-Options": "nosniff" };
    const validators = request.headers.get("if-none-match")?.split(",").map(value => value.trim());
    if (validators?.some(value => value === etag || value === "W/" + etag || value === "*")) {
      return new Response(null, { status: 304, headers });
    }
    return Response.json({
      version: 1, source: "飞书假勤余额导出表", app_id: appId,
      exported_at: snapshot.exportedAt, imported_at: snapshot.uploadedAt, source_sha256: snapshot.sourceSha256,
      rows: await readLeaveBalances(env.DB, bot.accountGroupId, snapshot.id),
    }, { headers });
  } catch (error) {
    return errorResponse({ request, error, route: new URL(request.url).pathname,
      fallbackCode: "LEAVE_BALANCE_SYNC_FAILED", fallbackMessage: "暂时无法读取假期余额。" });
  }
}
