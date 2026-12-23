import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";

import { completeFeishuOauth, getFeishuConnectionForOauthState } from "../../../../../db/recruitmentMail";
import { DomainError } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

function redirectToInbox(request: NextRequest, key: string, value: string) {
  const target = new URL("/recruitment", request.url);
  target.searchParams.set(key, value.slice(0, 800));
  target.hash = "resume-inbox";
  return NextResponse.redirect(target);
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const code = request.nextUrl.searchParams.get("code")?.trim() || "";
  const state = request.nextUrl.searchParams.get("state")?.trim() || "";
  const oauthError = request.nextUrl.searchParams.get("error")?.trim() || "";
  if (oauthError) return redirectToInbox(request, "mail_error", oauthError);
  if (!code || !state) return redirectToInbox(request, "mail_error", "飞书没有返回完整的授权信息，请重试。");
  try {
    const found = await getFeishuConnectionForOauthState(state, session.accountGroup);
    if (!found) return redirectToInbox(request, "mail_error", "飞书授权已过期或状态无效，请重新连接。");
    const redirectUri = new URL("/api/recruitment-mail/feishu/callback", request.url).toString();
    const response = await fetch("https://open.feishu.cn/open-apis/authen/v2/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        client_id: found.credentials.appId,
        client_secret: found.credentials.appSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    const data = payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : payload;
    const accessToken = typeof data.access_token === "string" ? data.access_token : "";
    const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token : "";
    if (!response.ok || !accessToken || !refreshToken) {
      throw new Error(typeof payload.error_description === "string" ? payload.error_description : typeof payload.msg === "string" ? payload.msg : "飞书令牌交换失败。");
    }
    await completeFeishuOauth(found.row, { accessToken, refreshToken, expiresIn: Number(data.expires_in) || 7_200 }, session.accountGroup);
    return redirectToInbox(request, "mail_connected", "1");
  } catch {
    const safeError = new DomainError({ code: "FEISHU_AUTH_FAILED", status: 500, publicMessage: "飞书授权失败。", reasonCode: "feishu_auth_failed" });
    return redirectToInbox(request, "mail_error", safeError.publicMessage);
  }
}
