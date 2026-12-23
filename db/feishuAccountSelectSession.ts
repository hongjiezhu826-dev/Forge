import { safeBusinessReturnPath } from "../app/login/returnTo";
import { getRuntimeEnv } from "../app/runtimeEnv";
import type { FeishuConfig, FeishuIdentity } from "../lib/server/feishuClient";
import { feishuAccountChoices, feishuLoginBinding, feishuOrgLoginActors, type FeishuLoginActor, type FeishuLoginBinding } from "./feishuAccess";
import { hasOrgReservations, orgLoginReservations } from "./feishuLoginOrg";

export const accountSelectCookie = "forge_feishu_account_select";
export const accountSelectPath = "/api/integrations/feishu/select-account";
export const accountSelectSeconds = 180;

type OAuthProof = Pick<FeishuIdentity, "tenantKey" | "openId" | "unionId" | "userId"> & { appId: string };
type AccountSelectTicket = {
  groupId: string; nonce: string; exp: number; returnTo: string; allowedUserIds: string[]; proof: OAuthProof;
};
const encoder = new TextEncoder();

async function signingKey() {
  const secret = getRuntimeEnv("FORGE_AUTH_SESSION_SECRET")?.trim();
  if (!secret || secret.length < 32) throw new Error("Feishu account selection signing is not configured");
  return crypto.subtle.importKey("raw", encoder.encode("forge/feishu-account-select/v1/" + secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export function accountSelectCookieOptions(url: URL, maxAge = accountSelectSeconds) {
  return { httpOnly: true, sameSite: "lax" as const, path: accountSelectPath, maxAge,
    secure: url.protocol === "https:" || getRuntimeEnv("NODE_ENV") === "production" };
}

export async function createAccountSelectToken(
  groupId: string, returnTo: string, allowedUserIds: string[], proof: OAuthProof, now = Date.now(),
) {
  const ticket: AccountSelectTicket = { groupId, nonce: crypto.randomUUID(), exp: now + accountSelectSeconds * 1000,
    returnTo: safeBusinessReturnPath(returnTo), allowedUserIds, proof };
  const payload = btoa(String.fromCharCode(...encoder.encode(JSON.stringify(ticket))))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), encoder.encode(payload)));
  const signature = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return payload + "." + signature;
}

export async function verifyAccountSelectToken(token: string, now = Date.now()): Promise<AccountSelectTicket | null> {
  const match = /^([\w-]+)\.([a-f0-9]{64})$/.exec(token);
  if (!match) return null;
  const [, payload, signature] = match;
  const bytes = Uint8Array.from(signature.match(/../g)!, value => Number.parseInt(value, 16));
  if (!await crypto.subtle.verify("HMAC", await signingKey(), bytes, encoder.encode(payload))) return null;
  const decoded = Uint8Array.from(atob(payload.replaceAll("-", "+").replaceAll("_", "/")), value => value.charCodeAt(0));
  const ticket: AccountSelectTicket = JSON.parse(new TextDecoder().decode(decoded));
  return ticket.exp > now ? ticket : null;
}

export async function activeAccountSelectChoices(db: D1Database, config: FeishuConfig, ticket: AccountSelectTicket) {
  const { proof } = ticket;
  if (ticket.groupId !== config.groupId || proof.appId !== config.appId || proof.tenantKey !== config.tenantKey) return [];
  const reservations = await hasOrgReservations(db) ? await orgLoginReservations(db, config, proof) : [];
  if (!reservations) return [];
  const allowed = new Set(ticket.allowedUserIds);
  const reserved = new Set(reservations.map(row => row.user_id));
  const web = await feishuLoginBinding(db, config, proof.openId, proof).all<FeishuLoginBinding>();
  if (web.results.some(row => row.eligible && !row.compatible)) return [];
  const accounts = web.results.filter(row => row.eligible && allowed.has(row.id) && !reserved.has(row.id));
  const orgReservations = reservations.filter(row => allowed.has(row.user_id));
  const org = orgReservations.length
    ? (await feishuOrgLoginActors(db, config, orgReservations).all<FeishuLoginActor>()).results : [];
  return feishuAccountChoices([...accounts, ...org]);
}
