import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { registerUserApplication } from "../../../auth/singleUserAuth";
import {
  clientIpAddress,
  consumeAuthRateLimit,
  normalizeAccountIdentifier,
} from "../../../../lib/server/authRateLimit";
import { DomainError, errorResponse, requestCorrelationId } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

/**
 * This deployment serves one company, so public self-service registration is closed. Accounts are
 * created by tenant-verified Feishu onboarding (db/feishuLogin.ts) or by the site owner in 账号治理.
 * The switch is explicit and reversible: flip it to true to reopen the application queue, and the
 * rest of this handler (rate limit, validation, application record) starts working again unchanged.
 */
const PUBLIC_REGISTRATION_OPEN = false;

const WINDOW_SECONDS = 30 * 60;
const MAX_ATTEMPTS = 5;

export async function POST(request: NextRequest) {
  const requestId = requestCorrelationId(request);
  try {
    if (!PUBLIC_REGISTRATION_OPEN) {
      return NextResponse.json(
        {
          code: "REGISTRATION_CLOSED",
          error: "本站不开放公开注册：请使用飞书扫码登录，或联系站点负责人开通账号。",
          requestId,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { code: "REGISTRATION_INVALID", error: "无法读取申请信息。", requestId },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { code: "REGISTRATION_INVALID", error: "申请信息格式不正确。", requestId },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const record = body as Record<string, unknown>;
    const username = normalizeAccountIdentifier(
      typeof record.username === "string" ? record.username : "",
    );
    const displayName = typeof record.displayName === "string" ? record.displayName : "";
    const password = typeof record.password === "string" ? record.password : "";
    if (!/^[A-Za-z0-9_.-]{3,32}$/u.test(username)) {
      return NextResponse.json(
        {
          code: "REGISTRATION_INVALID",
          error: "用户名需为3–32位英文、数字、点、短横线或下划线。",
          requestId,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { code: "REGISTRATION_INVALID", error: "密码需为8–128位。", requestId },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const database = (env as { DB?: D1Database }).DB;
    if (!database) {
      throw new DomainError({
        code: "REGISTRATION_UNAVAILABLE",
        status: 503,
        publicMessage: "账号申请暂时无法提交。",
        reasonCode: "registration_database_unavailable",
      });
    }
    const limit = await consumeAuthRateLimit({
      database,
      scope: "register",
      ip: clientIpAddress(request),
      account: username,
      windowSeconds: WINDOW_SECONDS,
      maxAttempts: MAX_ATTEMPTS,
    });
    if (!limit.allowed) {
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

    const result = await registerUserApplication({ username, displayName, password });
    if (result.ok) {
      return NextResponse.json(
        { ok: true, message: "申请已提交。Owner审核通过后即可登录。" },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (result.reason === "username" || result.reason === "password") {
      return NextResponse.json(
        {
          code: "REGISTRATION_INVALID",
          error: result.reason === "username"
            ? "用户名需为3–32位英文、数字、点、短横线或下划线。"
            : "密码需为8–128位。",
          requestId,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { code: "REGISTRATION_UNAVAILABLE", error: "账号申请暂时无法提交。", requestId },
      {
        status: result.reason === "storage" ? 503 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/auth/register",
      error: error instanceof DomainError
        ? error
        : new DomainError({
            code: "REGISTRATION_UNAVAILABLE",
            status: 503,
            publicMessage: "账号申请暂时无法提交。",
            reasonCode: "registration_operation_failed",
          }),
      fallbackCode: "REGISTRATION_UNAVAILABLE",
      fallbackMessage: "账号申请暂时无法提交。",
    });
  }
}
