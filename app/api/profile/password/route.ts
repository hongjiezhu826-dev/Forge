import { NextRequest, NextResponse } from "next/server";

import {
  AUTH_COOKIE_MAX_AGE,
  AUTH_COOKIE_NAME,
  changeUserPassword,
  createSingleUserSessionToken,
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";

export const runtime = "edge";

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "无法读取密码修改请求。" },
      { status: 400 },
    );
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", error: "密码修改请求格式不正确。" },
      { status: 400 },
    );
  }
  const currentPassword =
    typeof (body as Record<string, unknown>).currentPassword === "string"
      ? String((body as Record<string, unknown>).currentPassword)
      : "";
  const newPassword =
    typeof (body as Record<string, unknown>).newPassword === "string"
      ? String((body as Record<string, unknown>).newPassword)
      : "";
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json(
      { code: "WEAK_PASSWORD", error: "新密码应为8—128个字符。" },
      { status: 400 },
    );
  }
  if (newPassword === currentPassword) {
    return NextResponse.json(
      { code: "PASSWORD_UNCHANGED", error: "新密码不能与当前密码相同。" },
      { status: 400 },
    );
  }
  const result = await changeUserPassword({
    username: session.username,
    currentPassword,
    newPassword,
  });
  if (!result.ok) {
    return NextResponse.json(
      {
        code:
          result.reason === "current_password"
            ? "CURRENT_PASSWORD_INVALID"
            : "PASSWORD_STORAGE_UNAVAILABLE",
        error:
          result.reason === "current_password"
            ? "当前密码不正确。"
            : "密码暂时无法保存，请稍后重试。",
      },
      { status: result.reason === "current_password" ? 401 : 503 },
    );
  }
  const response = NextResponse.json({
    ok: true,
    message: "密码已更新，其他登录会话已失效。",
  });
  response.cookies.set(
    AUTH_COOKIE_NAME,
    await createSingleUserSessionToken(result.account.username, result.account),
    {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: AUTH_COOKIE_MAX_AGE,
      path: "/",
    },
  );
  return response;
}
