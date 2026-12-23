import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE_MAX_AGE, AUTH_COOKIE_NAME, createSingleUserSessionToken, getActiveUserAccount } from "../../../../auth/singleUserAuth";
import {
  accountSelectCookie, accountSelectCookieOptions, activeAccountSelectChoices, verifyAccountSelectToken,
} from "../../../../../db/feishuAccountSelectSession";
import { feishuConfig } from "../../../../../lib/server/feishuClient";

export const runtime = "edge";

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

function sameOrigin(request: NextRequest) {
  if (request.headers.get("Sec-Fetch-Site") === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (origin !== null) return origin === request.nextUrl.origin;
  const referer = URL.parse(request.headers.get("Referer") ?? "");
  return referer?.origin === request.nextUrl.origin;
}

async function selection(request: NextRequest) {
  const config = feishuConfig();
  const value = request.cookies.get(accountSelectCookie)?.value;
  if (!config || !value) return null;
  const ticket = await verifyAccountSelectToken(value);
  return ticket?.groupId === config.groupId ? { config, ticket } : null;
}

export async function GET(request: NextRequest) {
  const current = await selection(request);
  if (!current) return reply({ error: "expired" }, 401);
  const accounts = await activeAccountSelectChoices(env.DB, current.config, current.ticket);
  if (!accounts.length) return reply({ error: "expired" }, 401);
  return reply({ accounts, returnTo: current.ticket.returnTo });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "forbidden" }, 403);
  const current = await selection(request);
  if (!current) return reply({ error: "expired" }, 401);
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return reply({ error: "invalid_account" }, 403);
  const body = await request.json().catch(() => null) as { userId?: unknown } | null;
  if (typeof body?.userId !== "string" || !current.ticket.allowedUserIds.includes(body.userId))
    return reply({ error: "invalid_account" }, 403);
  const accounts = await activeAccountSelectChoices(env.DB, current.config, current.ticket);
  const selected = accounts.find(account => account.userId === body.userId);
  if (!selected) return reply({ error: "expired" }, 401);
  const account = await getActiveUserAccount(selected.username);
  if (account?.userId !== selected.userId) return reply({ error: "expired" }, 401);
  const token = await createSingleUserSessionToken(selected.username, account, current.ticket.groupId);
  if (Date.now() >= current.ticket.exp || !(await activeAccountSelectChoices(env.DB, current.config, current.ticket))
    .some(option => option.userId === selected.userId)) return reply({ error: "expired" }, 401);
  const response = reply({ ok: true, redirectTo: current.ticket.returnTo });
  const options = accountSelectCookieOptions(request.nextUrl);
  response.cookies.set(AUTH_COOKIE_NAME, token, { ...options, path: "/", maxAge: AUTH_COOKIE_MAX_AGE });
  response.cookies.set(accountSelectCookie, "", { ...options, maxAge: 0 });
  return response;
}
