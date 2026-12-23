import { getRuntimeEnv } from '../app/runtimeEnv';
import type { FeishuActorContext } from '../lib/feishu/contracts';
import { meetingDigest } from '../lib/feishu/meetingContracts';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { documentApi, DOCUMENT_SCOPES } from '../lib/server/feishuDocumentsClient';
import { decryptDocumentToken, encryptDocumentToken } from '../lib/server/feishuDocumentTokenVault';
import { expectedHttpError } from '../lib/server/httpErrors';
import { revalidateFeishuActorScope } from './feishuActorScope';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export type DocumentGrantRow = { account_group_id: string; user_id: string; binding_id: string; binding_updated_at: string;
  app_id: string; tenant_key: string; open_id: string; access_cipher: string; refresh_cipher: string; expires_at: string;
  refresh_expires_at: string; scopes: string; version: number; revoked_at: string; refresh_lease: string; refresh_lease_until: string };
const configFor = (actor: FeishuActorContext): FeishuConfig => ({ groupId: actor.scope.accountGroupId, appId: actor.appId, tenantKey: actor.tenantKey, appSecret: '', origin: '' });
const identity = (actor: FeishuActorContext) => JSON.stringify([actor.scope.accountGroupId, actor.scope.actorUserId, actor.bindingId, actor.appId]);
const encryptionKey = () => { const key = getRuntimeEnv('FEISHU_DOCUMENT_TOKEN_ENCRYPTION_KEY'); if (!key) throw expectedHttpError('access_denied'); return key; };
function requireConfigured() { if (getRuntimeEnv('FEISHU_DOCUMENT_SCOPES_APPROVED') !== 'true') throw expectedHttpError('access_denied'); encryptionKey(); }
export function documentGrantGuard(actor: FeishuActorContext, version: number) {
  return { sql: `EXISTS(SELECT 1 FROM feishu_document_grants g JOIN feishu_bindings b ON b.account_group_id=g.account_group_id AND b.user_id=g.user_id
    WHERE g.account_group_id=? AND g.user_id=? AND g.version=? AND g.revoked_at='' AND g.access_cipher<>''
    AND g.binding_id=? AND g.binding_updated_at=? AND b.id=g.binding_id AND b.updated_at=g.binding_updated_at AND b.enabled=1
    AND b.app_id=g.app_id AND b.tenant_key=g.tenant_key AND b.open_id=g.open_id)`,
  bindings: [actor.scope.accountGroupId, actor.scope.actorUserId, version, actor.bindingId, actor.bindingUpdatedAt] };
}
export async function currentDocumentGrant(db: D1Database, actor: FeishuActorContext): Promise<DocumentGrantRow> {
  if (!await revalidateFeishuActorScope(db, configFor(actor), actor)) throw expectedHttpError('access_denied');
  const grant = await db.prepare('SELECT * FROM feishu_document_grants WHERE account_group_id=? AND user_id=?').bind(actor.scope.accountGroupId, actor.scope.actorUserId).first<DocumentGrantRow>();
  if (!grant || grant.revoked_at || !grant.access_cipher || grant.binding_id !== actor.bindingId || grant.binding_updated_at !== actor.bindingUpdatedAt
    || grant.app_id !== actor.appId || grant.tenant_key !== actor.tenantKey || grant.open_id !== actor.openId) throw expectedHttpError('access_denied');
  return grant;
}
export async function startDocumentGrant(db: D1Database, config: FeishuConfig, actor: FeishuActorContext) {
  requireConfigured();
  if (!await revalidateFeishuActorScope(db, config, actor)) throw expectedHttpError('access_denied');
  const state = crypto.randomUUID(), cookieValue = crypto.randomUUID(), now = new Date().toISOString();
  const version = await db.prepare('SELECT version FROM feishu_document_grants WHERE account_group_id=? AND user_id=?').bind(actor.scope.accountGroupId, actor.scope.actorUserId).first<number>('version') ?? 0;
  await runTenantTransaction(db, actor.scope, [db.prepare(`INSERT INTO feishu_document_oauth_states
    (account_group_id,id,user_id,state_hash,cookie_hash,binding_id,binding_updated_at,app_id,grant_version,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(actor.scope.accountGroupId, crypto.randomUUID(), actor.scope.actorUserId, await meetingDigest(state), await meetingDigest(cookieValue), actor.bindingId, actor.bindingUpdatedAt,
      actor.appId, version, new Date(Date.now() + 600_000).toISOString(), now)]);
  const url = new URL('https://accounts.feishu.cn/open-apis/authen/v1/authorize');
  url.search = new URLSearchParams({ client_id: config.appId, response_type: 'code', redirect_uri: `${config.origin}/api/integrations/feishu/documents/callback`, scope: DOCUMENT_SCOPES, state }).toString();
  return { authorizeUrl: url.toString(), cookieValue };
}
async function exchange(config: FeishuConfig, body: Record<string, string>, fetcher: typeof fetch) {
  const response = await fetcher('https://open.feishu.cn/open-apis/authen/v2/oauth/token', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12_000),
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: config.appId, client_secret: config.appSecret, ...body }) });
  if (!response.ok) throw expectedHttpError('access_denied');
  const data = await response.json() as { code?: number; access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string };
  if (data.code && data.code !== 0 || !data.access_token || !data.refresh_token || !Number.isFinite(data.expires_in) || !Number.isFinite(data.refresh_token_expires_in)
    || !DOCUMENT_SCOPES.split(' ').every(scope => data.scope?.split(' ').includes(scope))) throw expectedHttpError('access_denied');
  return { access: data.access_token, refresh: data.refresh_token, scopes: data.scope!, expiresAt: new Date(Date.now() + data.expires_in! * 1000).toISOString(), refreshExpiresAt: new Date(Date.now() + data.refresh_token_expires_in! * 1000).toISOString() };
}
export async function finishDocumentGrant(db: D1Database, config: FeishuConfig, actor: FeishuActorContext, input: { state: string; cookieValue: string; code: string }, fetcher: typeof fetch = fetch) {
  requireConfigured();
  if (!input.state || !input.cookieValue || !input.code || !await revalidateFeishuActorScope(db, config, actor)) throw expectedHttpError('access_denied');
  const now = new Date().toISOString();
  const state = await db.prepare(`UPDATE feishu_document_oauth_states SET consumed_at=? WHERE account_group_id=? AND user_id=? AND state_hash=? AND cookie_hash=?
    AND binding_id=? AND binding_updated_at=? AND app_id=? AND consumed_at='' AND expires_at>? RETURNING id,grant_version`)
    .bind(now, actor.scope.accountGroupId, actor.scope.actorUserId, await meetingDigest(input.state), await meetingDigest(input.cookieValue), actor.bindingId, actor.bindingUpdatedAt, actor.appId, now).first<{ id: string; grant_version: number }>();
  if (!state) throw expectedHttpError('access_denied');
  const tokens = await exchange(config, { grant_type: 'authorization_code', code: input.code, redirect_uri: `${config.origin}/api/integrations/feishu/documents/callback` }, fetcher);
  const user = await documentApi('authen/v1/user_info', tokens.access, AbortSignal.timeout(12_000), fetcher);
  if (user.open_id !== actor.openId || user.tenant_key !== actor.tenantKey || !await revalidateFeishuActorScope(db, config, actor)) throw expectedHttpError('access_denied');
  await runTenantTransaction(db, actor.scope, [db.prepare(`INSERT INTO feishu_document_grants
    (account_group_id,user_id,binding_id,binding_updated_at,app_id,tenant_key,open_id,access_cipher,refresh_cipher,expires_at,refresh_expires_at,scopes,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,user_id) DO UPDATE SET binding_id=excluded.binding_id,binding_updated_at=excluded.binding_updated_at,
    app_id=excluded.app_id,tenant_key=excluded.tenant_key,open_id=excluded.open_id,access_cipher=excluded.access_cipher,refresh_cipher=excluded.refresh_cipher,
    expires_at=excluded.expires_at,refresh_expires_at=excluded.refresh_expires_at,scopes=excluded.scopes,revoked_at='',version=version+1,refresh_lease='',refresh_lease_until='',updated_at=excluded.updated_at`)
    .bind(actor.scope.accountGroupId, actor.scope.actorUserId, actor.bindingId, actor.bindingUpdatedAt, actor.appId, actor.tenantKey, actor.openId,
      await encryptDocumentToken(tokens.access, identity(actor), encryptionKey()), await encryptDocumentToken(tokens.refresh, identity(actor), encryptionKey()), tokens.expiresAt, tokens.refreshExpiresAt, tokens.scopes, now)],
  { checks: [tenantTransactionCheck(db, 'COALESCE((SELECT version FROM feishu_document_grants WHERE account_group_id=? AND user_id=?),0)=?', actor.scope.accountGroupId, actor.scope.actorUserId, state.grant_version),
    tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND id=? AND updated_at=? AND enabled=1)", actor.scope.accountGroupId, actor.scope.actorUserId, actor.bindingId, actor.bindingUpdatedAt)] });
  return { connected: true as const };
}
export async function getDocumentAccessToken(db: D1Database, config: FeishuConfig, actor: FeishuActorContext, fetcher: typeof fetch = fetch) {
  requireConfigured(); let grant = await currentDocumentGrant(db, actor);
  if (grant.expires_at <= new Date(Date.now() + 60_000).toISOString()) {
    if (grant.refresh_expires_at <= new Date().toISOString()) throw expectedHttpError('access_denied');
    const lease = crypto.randomUUID(), now = new Date().toISOString();
    const claimed = await db.prepare(`UPDATE feishu_document_grants SET refresh_lease=?,refresh_lease_until=? WHERE account_group_id=? AND user_id=? AND version=? AND revoked_at=''
      AND (refresh_lease='' OR refresh_lease_until<=?) RETURNING user_id`).bind(lease, new Date(Date.now() + 30_000).toISOString(), actor.scope.accountGroupId, actor.scope.actorUserId, grant.version, now).first();
    if (!claimed) throw expectedHttpError('state_conflict');
    try {
      const tokens = await exchange(config, { grant_type: 'refresh_token', refresh_token: await decryptDocumentToken(grant.refresh_cipher, identity(actor), encryptionKey()) }, fetcher);
      const guard = documentGrantGuard(actor, grant.version);
      await runTenantTransaction(db, actor.scope, [db.prepare(`UPDATE feishu_document_grants SET access_cipher=?,refresh_cipher=?,expires_at=?,refresh_expires_at=?,refresh_lease='',refresh_lease_until='',updated_at=?
        WHERE account_group_id=? AND user_id=? AND version=? AND refresh_lease=?`).bind(await encryptDocumentToken(tokens.access, identity(actor), encryptionKey()), await encryptDocumentToken(tokens.refresh, identity(actor), encryptionKey()), tokens.expiresAt, tokens.refreshExpiresAt, new Date().toISOString(), actor.scope.accountGroupId, actor.scope.actorUserId, grant.version, lease)],
      { checks: [tenantTransactionCheck(db, guard.sql, ...guard.bindings), tenantTransactionCheck(db, 'EXISTS(SELECT 1 FROM feishu_document_grants WHERE account_group_id=? AND user_id=? AND refresh_lease=?)', actor.scope.accountGroupId, actor.scope.actorUserId, lease)], requiredChanges: [0] });
    } finally { await db.prepare("UPDATE feishu_document_grants SET refresh_lease='',refresh_lease_until='' WHERE account_group_id=? AND user_id=? AND refresh_lease=?").bind(actor.scope.accountGroupId, actor.scope.actorUserId, lease).run(); }
    grant = await currentDocumentGrant(db, actor);
  }
  return { accessToken: await decryptDocumentToken(grant.access_cipher, identity(actor), encryptionKey()), grantVersion: grant.version };
}
export async function revokeDocumentGrant(db: D1Database, actor: FeishuActorContext) {
  const now = new Date().toISOString();
  await runTenantTransaction(db, actor.scope, [
    db.prepare("UPDATE feishu_document_grants SET access_cipher='',refresh_cipher='',revoked_at=?,version=version+1,refresh_lease='',refresh_lease_until='',updated_at=? WHERE account_group_id=? AND user_id=?").bind(now, now, actor.scope.accountGroupId, actor.scope.actorUserId),
    db.prepare("UPDATE feishu_document_oauth_states SET consumed_at=? WHERE account_group_id=? AND user_id=? AND consumed_at=''").bind(now, actor.scope.accountGroupId, actor.scope.actorUserId),
    db.prepare("UPDATE project_meeting_extractions SET status='canceled',revision=revision+1,error_code='DOCUMENT_GRANT_REVOKED',updated_at=? WHERE account_group_id=? AND actor_user_id=? AND status IN('queued','running')").bind(now, actor.scope.accountGroupId, actor.scope.actorUserId),
    db.prepare("UPDATE forge_ai_runs SET status='canceled',lease_token='',lease_expires_at='',completed_at=?,updated_at=? WHERE account_group_id=? AND surface='feishu-meeting-actions' AND username=? AND status IN('queued','running','canceling')").bind(now, now, actor.scope.accountGroupId, actor.scope.actorUsername),
  ]);
}
