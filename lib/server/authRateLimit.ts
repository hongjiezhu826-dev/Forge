export type AuthRateLimitScope = "login" | "register";

export type AuthRateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export const AUTH_RATE_LIMIT_UPSERT_SQL = `INSERT INTO auth_rate_limit_buckets
  (scope,key_hash,bucket_start,expires_at,attempts,updated_at)
  VALUES (?,?,?,?,1,?)
  ON CONFLICT(scope,key_hash,bucket_start)
  DO UPDATE SET attempts=auth_rate_limit_buckets.attempts+1,updated_at=excluded.updated_at
  RETURNING attempts`;

const MAX_NETWORK_IDENTIFIER_LENGTH = 256;

function normalizeClientAddress(value: string | null): string {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized.slice(0, MAX_NETWORK_IDENTIFIER_LENGTH) || "anonymous";
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizeAccountIdentifier(value: string): string {
  return value.trim().toLowerCase();
}

export function clientIpAddress(request: Request): string {
  const cloudflareAddress = normalizeClientAddress(request.headers.get("cf-connecting-ip"));
  if (cloudflareAddress !== "anonymous") {
    return cloudflareAddress;
  }

  const forwardedAddress = request.headers.get("x-forwarded-for")?.split(",", 1)[0] ?? null;
  return normalizeClientAddress(forwardedAddress);
}

export async function hashAuthRateLimitKey(input: {
  scope: AuthRateLimitScope;
  ip: string;
  account: string;
}): Promise<string> {
  const payload = JSON.stringify([
    input.scope,
    normalizeClientAddress(input.ip),
    normalizeAccountIdentifier(input.account),
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return toHex(new Uint8Array(digest));
}

export function fixedWindow(nowMs: number, windowSeconds: number): {
  bucketStart: number;
  expiresAt: number;
  retryAfterSeconds: number;
} {
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new RangeError("nowMs must be a non-negative finite number");
  }
  if (!Number.isSafeInteger(windowSeconds) || windowSeconds <= 0) {
    throw new RangeError("windowSeconds must be a positive integer");
  }

  const nowSeconds = Math.floor(nowMs / 1_000);
  const bucketStart = Math.floor(nowSeconds / windowSeconds) * windowSeconds;
  const expiresAt = bucketStart + windowSeconds;
  return {
    bucketStart,
    expiresAt,
    retryAfterSeconds: Math.max(1, expiresAt - nowSeconds),
  };
}

export async function consumeAuthRateLimit(input: {
  database: D1Database;
  scope: AuthRateLimitScope;
  ip: string;
  account: string;
  nowMs?: number;
  windowSeconds: number;
  maxAttempts: number;
}): Promise<AuthRateLimitResult> {
  if (!Number.isSafeInteger(input.maxAttempts) || input.maxAttempts <= 0) {
    throw new RangeError("maxAttempts must be a positive integer");
  }

  const nowMs = input.nowMs ?? Date.now();
  const window = fixedWindow(nowMs, input.windowSeconds);
  const keyHash = await hashAuthRateLimitKey(input);
  const results = await input.database.batch([
    input.database.prepare(
      "DELETE FROM auth_rate_limit_buckets WHERE expires_at <= ?",
    ).bind(Math.floor(nowMs / 1_000)),
    input.database.prepare(AUTH_RATE_LIMIT_UPSERT_SQL).bind(
      input.scope,
      keyHash,
      window.bucketStart,
      window.expiresAt,
      new Date(nowMs).toISOString(),
    ),
  ]);
  const row = results[1]?.results?.[0] as { attempts?: unknown } | undefined;
  const attempts = Number(row?.attempts);
  if (!Number.isSafeInteger(attempts) || attempts < 1) {
    throw new Error("Authentication rate limit update did not return an attempt count");
  }

  return {
    allowed: attempts <= input.maxAttempts,
    remaining: Math.max(0, input.maxAttempts - attempts),
    retryAfterSeconds: window.retryAfterSeconds,
  };
}
