import type { TenantScope } from "../../accountGroupTypes";
import { requireTenantScope } from "../../../app/auth/accountGroupContext";
import { tenantTransactionCheck } from "../../tenantTransactions";
import {
  mailAccess,
  mailConnectionCheck,
  commitMailChange,
  validateInteractiveMailAuthorization,
} from "../mailTenancy";
import { getRuntimeEnv } from "../../../app/runtimeEnv";
import { getD1, initialize, clip, fromBase64Url } from "./shared";
import type { ConnectionRow } from "./types";

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function encryptionKey() {
  const secret = getRuntimeEnv("FEISHU_TOKEN_ENCRYPTION_KEY") || getRuntimeEnv("FORGE_AUTH_SESSION_SECRET");
  if (!secret || secret.length < 24) throw new Error("请先在站点运行环境配置 FEISHU_TOKEN_ENCRYPTION_KEY，至少 24 个字符。");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(value: string) {
  if (!value) return "";
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(), new TextEncoder().encode(value));
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(value: string) {
  if (!value) return "";
  const [version, iv, payload] = value.split(".");
  if (version !== "v1" || !iv || !payload) throw new Error("飞书邮箱密钥格式无效，请重新配置连接。");
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64Url(iv) }, await encryptionKey(), fromBase64Url(payload));
  return new TextDecoder().decode(decrypted);
}

function maskEmail(value: string) {
  const [name, domain] = value.split("@");
  if (!domain) return value ? `${value.slice(0, 3)}••••` : "未填写";
  return `${name.slice(0, Math.min(3, name.length))}${name.length > 3 ? "••••" : "•"}@${domain}`;
}

export function publicConnection(row: ConnectionRow | null) {
  if (!row) return null;
  const imap = row.provider === "feishu_imap";
  return {
    id: row.id,
    provider: row.provider,
    authMethod: imap ? "imap_password" as const : "legacy_oauth" as const,
    ownerUsername: row.owner_username,
    appIdMasked: row.app_id ? `${row.app_id.slice(0, 6)}••••${row.app_id.slice(-4)}` : "由运行环境提供",
    accountMasked: imap ? maskEmail(row.app_id) : "旧版飞书应用连接",
    mailboxId: row.mailbox_id,
    folderId: row.folder_id,
    status: row.status,
    connected: row.status === "connected" && (imap ? Boolean(row.app_secret_cipher) : Boolean(row.refresh_token_cipher || row.access_token_cipher)),
    syncing: row.sync_lease_until > new Date().toISOString(),
    lastSyncAt: row.last_sync_at,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  };
}

export function ownConnection(db:D1Database,scope:TenantScope) {
  return db.prepare("SELECT * FROM recruitment_mail_connections WHERE account_group_id=? AND lower(owner_username)=lower(?)")
    .bind(scope.accountGroupId,scope.actorUsername).first<ConnectionRow>();
}

export async function configureFeishuImapRecruitmentMail(input: {
  username: string; email: string; appPassword: string; folderId?: string;
}, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, input.username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current=await ownConnection(db,scope);
  if (current?.execution_scope) await validateInteractiveMailAuthorization(db,scope,current);
  const id=current?.id || `${group}:feishu:${scope.actorUsername.toLowerCase()}`;
  const email = clip(input.email, 320) || (current?.provider === "feishu_imap" ? current.app_id : "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("请填写完整的飞书邮箱地址，例如 name@company.com。");
  const typedPassword = clip(input.appPassword, 500);
  const canReuse = current?.provider === "feishu_imap" && Boolean(current.app_secret_cipher);
  if (!typedPassword && !canReuse) throw new Error("请填写飞书生成的第三方客户端专用密码。");
  const appPassword = typedPassword || await decryptSecret(current!.app_secret_cipher);
  const folderId = clip(input.folderId, 240) || "INBOX";

  await (await import("../../feishuImap")).testFeishuImapConnection({ email, appPassword, folder: folderId });
  const secretCipher = typedPassword ? await encryptSecret(typedPassword) : current!.app_secret_cipher;
  const now = new Date().toISOString();
  await commitMailChange(db, scope, "configure_imap", id, [db.prepare(`INSERT INTO recruitment_mail_connections (execution_scope,account_group_id,
    id, provider, owner_username, app_id, app_secret_cipher, access_token_cipher, refresh_token_cipher, token_expires_at,
    mailbox_id, folder_id, status, oauth_state, oauth_state_expires_at, last_sync_at, last_error, created_at, updated_at
  ) VALUES (?10,?1,?2, 'feishu_imap', ?3, ?4, ?5, '', '', '', ?6, ?7, 'connected', '', '', '', '', ?8, ?9)
  ON CONFLICT(account_group_id,id) DO UPDATE SET execution_scope=excluded.execution_scope, provider='feishu_imap', app_id=excluded.app_id,
    app_secret_cipher=excluded.app_secret_cipher, access_token_cipher='', refresh_token_cipher='', token_expires_at='',
    mailbox_id=excluded.mailbox_id, folder_id=excluded.folder_id, status='connected', oauth_state='', oauth_state_expires_at='',
    imap_cursor=CASE WHEN recruitment_mail_connections.app_id=excluded.app_id AND recruitment_mail_connections.folder_id=excluded.folder_id THEN recruitment_mail_connections.imap_cursor ELSE '' END,
    imap_validity=CASE WHEN recruitment_mail_connections.app_id=excluded.app_id AND recruitment_mail_connections.folder_id=excluded.folder_id THEN recruitment_mail_connections.imap_validity ELSE '' END,
    sync_lease_token='',sync_lease_until='',last_error='', updated_at=excluded.updated_at
    WHERE lower(recruitment_mail_connections.owner_username)=lower(excluded.owner_username)`).bind(group,id, input.username, email, secretCipher, email, folderId, now, now, JSON.stringify(scope))],
    current ? [mailConnectionCheck(db, scope, current)] : []);
  const saved=await ownConnection(db,scope);
  return publicConnection(saved ?? null);
}

export async function configureFeishuRecruitmentMail(input: {
  username: string; appId: string; appSecret: string; mailboxId?: string; folderId?: string;
}, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, input.username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current=await ownConnection(db,scope);
  if (current?.execution_scope) await validateInteractiveMailAuthorization(db,scope,current);
  const id=current?.id || `${group}:feishu:${scope.actorUsername.toLowerCase()}`;
  const runtimeAppId = getRuntimeEnv("FEISHU_APP_ID") || "";
  const runtimeAppSecret = getRuntimeEnv("FEISHU_APP_SECRET") || "";
  const appId = clip(input.appId, 120) || runtimeAppId || current?.app_id || "";
  const appSecret = clip(input.appSecret, 500) || runtimeAppSecret;
  if (!appId) throw new Error("请填写飞书自建应用的 App ID。");
  if (!appSecret && !current?.app_secret_cipher) throw new Error("请填写飞书自建应用的 App Secret。");
  const secretCipher = appSecret ? await encryptSecret(appSecret) : current!.app_secret_cipher;
  const now = new Date().toISOString();
  await commitMailChange(db, scope, "configure_oauth", id, [db.prepare(`INSERT INTO recruitment_mail_connections (execution_scope,account_group_id,
    id, provider, owner_username, app_id, app_secret_cipher, access_token_cipher, refresh_token_cipher, token_expires_at,
    mailbox_id, folder_id, status, oauth_state, oauth_state_expires_at, last_sync_at, last_error, created_at, updated_at
  ) VALUES (?10,?1,?2, 'feishu', ?3, ?4, ?5, '', '', '', ?6, ?7, 'configured', '', '', '', '', ?8, ?9)
  ON CONFLICT(account_group_id,id) DO UPDATE SET execution_scope=excluded.execution_scope, app_id=excluded.app_id, app_secret_cipher=excluded.app_secret_cipher,
    mailbox_id=excluded.mailbox_id, folder_id=excluded.folder_id,
    status=CASE WHEN recruitment_mail_connections.refresh_token_cipher <> '' THEN recruitment_mail_connections.status ELSE 'configured' END,
    last_error='', updated_at=excluded.updated_at WHERE lower(recruitment_mail_connections.owner_username)=lower(excluded.owner_username)`).bind(group,id, input.username, appId, secretCipher, clip(input.mailboxId, 240) || "me", clip(input.folderId, 240) || "INBOX", now, now, JSON.stringify(scope))],
    current ? [mailConnectionCheck(db, scope, current)] : []);
  const saved=await ownConnection(db,scope);
  return publicConnection(saved ?? null);
}

export async function createFeishuOauthState(username: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const current=await ownConnection(db,scope);
  if (!current) throw new Error("请先保存飞书应用配置。");
  const id=current.id;
  if (current.provider === "feishu_imap") throw new Error("当前已使用飞书专用密码连接，无需再进行应用授权。");
  if (current.execution_scope) await validateInteractiveMailAuthorization(db,scope,current);
  const state = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await commitMailChange(db, scope, "createFeishuOauthState", id, [db.prepare("UPDATE recruitment_mail_connections SET oauth_state=?2, oauth_state_expires_at=?3, updated_at=?4, execution_scope=?6 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?5) ").bind(group,state, expiresAt, new Date().toISOString(), id, JSON.stringify(scope))], [mailConnectionCheck(db, scope, current)]);
  return { state, appId: getRuntimeEnv("FEISHU_APP_ID") || current.app_id };
}

async function connectionCredentials(row: ConnectionRow) {
  return {
    appId: getRuntimeEnv("FEISHU_APP_ID") || row.app_id,
    appSecret: getRuntimeEnv("FEISHU_APP_SECRET") || await decryptSecret(row.app_secret_cipher),
  };
}

export async function getFeishuConnectionForOauthState(state: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return null;

  const scope = await mailAccess(db, requireTenantScope({ accountGroup: context }).actorUsername, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const row = await db.prepare("SELECT * FROM recruitment_mail_connections WHERE recruitment_mail_connections.account_group_id=?1 AND lower(owner_username)=lower(?3) AND ( oauth_state = ?2) ").bind(group,state,scope.actorUsername).first<ConnectionRow>();
  if (!row || !row.oauth_state_expires_at || Date.parse(row.oauth_state_expires_at) < Date.now()) return null;
  await validateInteractiveMailAuthorization(db,scope,row);
  return { row, credentials: await connectionCredentials(row) };
}

export async function completeFeishuOauth(connection: ConnectionRow, tokens: { accessToken: string; refreshToken: string; expiresIn: number }, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, connection.owner_username, context);
  await validateInteractiveMailAuthorization(db,scope,connection);
  const group = scope.accountGroupId;
  await initialize(db);
  const now = new Date().toISOString();
  await (await commitMailChange(db, scope, "completeFeishuOauth", connection.id, [db.prepare(`UPDATE recruitment_mail_connections SET access_token_cipher=?2, refresh_token_cipher=?3, token_expires_at=?4,
    status='connected', oauth_state='', oauth_state_expires_at='', last_error='', updated_at=?5 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?6) `).bind(group,await encryptSecret(tokens.accessToken), await encryptSecret(tokens.refreshToken), new Date(Date.now() + Math.max(300, tokens.expiresIn) * 1000).toISOString(), now, connection.id)], [mailConnectionCheck(db, scope, connection), tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM recruitment_mail_connections WHERE account_group_id=? AND id=? AND oauth_state=? AND oauth_state<>'' AND oauth_state_expires_at>?)", group, connection.id, connection.oauth_state, new Date().toISOString())]))[0];
}

export async function refreshAccessToken(row: ConnectionRow, context?: TenantScope | null) {
  const db = getD1();
  if (!db) throw new Error("招聘邮箱存储暂不可用。");

  const scope = await mailAccess(db, row.owner_username, context);
  const group = scope.accountGroupId;
  if (row.access_token_cipher && Date.parse(row.token_expires_at) > Date.now() + 5 * 60_000) {
    return decryptSecret(row.access_token_cipher);
  }
  if (!row.refresh_token_cipher) throw new Error("飞书授权已失效，请重新连接邮箱。");
  const { appId, appSecret } = await connectionCredentials(row);
  const response = await fetch("https://open.feishu.cn/open-apis/authen/v2/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ grant_type: "refresh_token", client_id: appId, client_secret: appSecret, refresh_token: await decryptSecret(row.refresh_token_cipher) }),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  const accessToken = clip(payload.access_token, 8_000);
  const refreshToken = clip(payload.refresh_token, 8_000) || await decryptSecret(row.refresh_token_cipher);
  if (!response.ok || !accessToken) throw new Error(clip(payload.error_description, 800) || clip(payload.msg, 800) || "飞书访问令牌刷新失败，请重新授权。");
  const expiresIn = Number(payload.expires_in) || 7_200;
  await (await commitMailChange(db, scope, "refreshAccessToken", row.id, [db.prepare("UPDATE recruitment_mail_connections SET access_token_cipher=?2, refresh_token_cipher=?3, token_expires_at=?4, updated_at=?5 WHERE recruitment_mail_connections.account_group_id=?1 AND ( id=?6) ").bind(group,await encryptSecret(accessToken), await encryptSecret(refreshToken), new Date(Date.now() + expiresIn * 1000).toISOString(), new Date().toISOString(), row.id)], [mailConnectionCheck(db, scope, row)]))[0];
  return accessToken;
}

export async function disconnectFeishuRecruitmentMail(username: string, context?: TenantScope | null) {
  const db = getD1();
  if (!db) return false;

  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  await initialize(db);
  const own=await ownConnection(db,scope);
  if (!own) return false;
  if (own.execution_scope) await validateInteractiveMailAuthorization(db,scope,own);
  const result = await (await commitMailChange(db, scope, "disconnectFeishuRecruitmentMail", scope.actorUsername, [db.prepare("UPDATE recruitment_mail_connections SET app_secret_cipher=CASE WHEN provider='feishu_imap' THEN '' ELSE app_secret_cipher END, access_token_cipher='', refresh_token_cipher='', token_expires_at='', status='disconnected', oauth_state='', oauth_state_expires_at='', updated_at=?2 WHERE recruitment_mail_connections.account_group_id=?1 AND id=?3 AND lower(owner_username)=lower(?4)").bind(group,new Date().toISOString(),own.id,scope.actorUsername)], [mailConnectionCheck(db,scope,own)]))[0];
  return (result.meta.changes ?? 0) > 0;
}

export type FeishuOauthConnection = ConnectionRow;
