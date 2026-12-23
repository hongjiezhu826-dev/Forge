import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import {
  AUTH_COOKIE_MAX_AGE,
  AUTH_COOKIE_NAME,
  createSingleUserSessionToken,
  singleUserAuthConfigured,
  verifySingleUserCredentialState,
} from "../../../auth/singleUserAuth";
import { publicAuthenticationFailure } from "../../../../lib/server/authErrors";
import {
  clientIpAddress,
  consumeAuthRateLimit,
  normalizeAccountIdentifier,
} from "../../../../lib/server/authRateLimit";
import { DomainError, errorResponse, requestCorrelationId } from "../../../../lib/server/httpErrors";
import { hashLogSubject, logServerEvent } from "../../../../lib/server/safeLogger";

export const runtime = "edge";

const WINDOW_SECONDS = 10 * 60;
const MAX_ATTEMPTS = 8;

export async function GET() {
  return NextResponse.json(
    { configured: singleUserAuthConfigured() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const requestId = requestCorrelationId(request);
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { code: "AUTH_INVALID_REQUEST", error: "登录信息无法读取。", requestId },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      typeof (body as Record<string, unknown>).username !== "string" ||
      typeof (body as Record<string, unknown>).password !== "string"
    ) {
      return NextResponse.json(
        { code: "AUTH_INVALID_REQUEST", error: "请输入用户名和密码。", requestId },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const username = normalizeAccountIdentifier(
      (body as { username: string }).username.slice(0, 120),
    );
    const password = (body as { password: string }).password.slice(0, 300);

    if (!singleUserAuthConfigured()) {
      throw new DomainError({
        code: "AUTH_UNAVAILABLE",
        status: 503,
        publicMessage: "登录服务暂时不可用，请稍后重试。",
        reasonCode: "auth_not_configured",
      });
    }
    const database = (env as { DB?: D1Database }).DB;
    if (!database) {
      throw new DomainError({
        code: "AUTH_UNAVAILABLE",
        status: 503,
        publicMessage: "登录服务暂时不可用，请稍后重试。",
        reasonCode: "auth_database_unavailable",
      });
    }
    const limit = await consumeAuthRateLimit({
      database,
      scope: "login",
      ip: clientIpAddress(request),
      account: username,
      windowSeconds: WINDOW_SECONDS,
      maxAttempts: MAX_ATTEMPTS,
    });
    if (!limit.allowed) {
      logServerEvent("warn", {
        event: "auth.login.rate_limited",
        requestId,
        route: "/api/auth/login",
        status: 429,
        outcome: "denied",
        reasonCode: "rate_limited",
        subjectHash: await hashLogSubject(username),
        errorName: "CredentialError",
      });
      return Response.json(
        { code: "AUTH_RATE_LIMITED", error: "尝试次数过多，请稍后再试。", requestId },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(limit.retryAfterSeconds),
          },
        },
      );
    }

    const result = await verifySingleUserCredentialState(username, password);
    if (!result.ok) {
      const failure = publicAuthenticationFailure(result.reason);
      logServerEvent(result.reason === "storage" ? "error" : "warn", {
        event: "auth.login.failed",
        requestId,
        route: "/api/auth/login",
        status: failure.status,
        outcome: result.reason === "storage" ? "failed" : "denied",
        reasonCode: result.reason,
        subjectHash: await hashLogSubject(username),
        errorName: "CredentialError",
      });
      return Response.json(
        { code: failure.code, error: failure.error, requestId },
        { status: failure.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    const response = NextResponse.json(
      { authenticated: true, username: result.account.username },
      { headers: { "Cache-Control": "no-store" } },
    );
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
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/auth/login",
      error: error instanceof DomainError
        ? error
        : new DomainError({
            code: "AUTH_UNAVAILABLE",
            status: 503,
            publicMessage: "登录服务暂时不可用，请稍后重试。",
            reasonCode: "auth_operation_failed",
          }),
      fallbackCode: "AUTH_UNAVAILABLE",
      fallbackMessage: "登录服务暂时不可用，请稍后重试。",
    });
  }
}
