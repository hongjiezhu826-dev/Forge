import { NextRequest, NextResponse } from "next/server";

import { hasOwnerPermissions } from "../../../../auth/roles";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";
import { createFeishuOauthState } from "../../../../../db/recruitmentMail";
import { DomainError } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";

const SCOPES = [
  "offline_access",
  "mail:user_mailbox.message:readonly",
  "mail:user_mailbox.message.address:read",
  "mail:user_mailbox.message.subject:read",
  "mail:user_mailbox.message.body:read",
];

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasOwnerPermissions(session.role)) return NextResponse.json({ error: "只有 Owner 或管理员可以连接招聘邮箱。" }, { status: 403 });
  try {
    const { state, appId } = await createFeishuOauthState(session.username, session.accountGroup);
    const redirectUri = new URL("/api/recruitment-mail/feishu/callback", request.url).toString();
    const authorize = new URL("https://accounts.feishu.cn/open-apis/authen/v1/authorize");
    authorize.searchParams.set("app_id", appId);
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("scope", SCOPES.join(" "));
    authorize.searchParams.set("state", state);
    return NextResponse.redirect(authorize);
  } catch {
    const target = new URL("/recruitment", request.url);
    target.hash = "resume-inbox";
    const safeError = new DomainError({ code: "FEISHU_AUTH_START_FAILED", status: 500, publicMessage: "无法发起飞书授权。", reasonCode: "feishu_auth_start_failed" });
    target.searchParams.set("mail_error", safeError.publicMessage);
    return NextResponse.redirect(target);
  }
}
