import { resolveFeishuActorScope } from '../../db/feishuActorScope';
import { handleFeishuAnyCallback, type AnyCallbackOutcome } from '../../db/feishuCallbacks';
import type { FeishuActorContext } from '../feishu/contracts';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import type { FeishuConfig } from './feishuClient';

type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {};
const string = (value: unknown): string => typeof value === 'string' ? value : '';
const hex = (bytes: Uint8Array): string => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

export type FeishuIngressDispatch = (input: Readonly<{
  db: D1Database;
  config: FeishuConfig;
  payload: ObjectValue;
  actor: FeishuActorContext | null;
  openId: string;
}>) => Promise<AnyCallbackOutcome | null>;

export type FeishuIngressRejection = 'configuration_missing' | 'invalid_body' | 'invalid_signature'
  | 'encryption_required' | 'decryption_failed' | 'encryption_unconfigured'
  | 'verification_failed' | 'app_mismatch' | 'tenant_mismatch';

async function sha256(input: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
}

async function decrypt(ciphertext: string, encryptKey: string): Promise<ObjectValue | null> {
  try {
    const bytes = Uint8Array.from(atob(ciphertext), c => c.charCodeAt(0));
    if (bytes.length <= 32) return null;
    const key = await crypto.subtle.importKey('raw', await sha256(encryptKey), { name: 'AES-CBC' }, false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: bytes.slice(0, 16) }, key, bytes.slice(16));
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
    return Object.keys(object(parsed)).length ? object(parsed) : null;
  } catch { return null; }
}

function senderOpenId(payload: ObjectValue): string {
  const event = object(payload.event);
  const operator = object(payload.operator ?? event.operator);
  return string(object(object(event.sender).sender_id).open_id)
    || string(operator.open_id) || string(object(operator.operator_id).open_id);
}

/** Uses the exact raw request body for Feishu's SHA-256 callback signature. */
export async function handleFeishuIngress(
  db: D1Database, expectedToken: string | null, config: FeishuConfig | null,
  rawBody: string, headers: Headers,
  options: { encryptKey?: string | null; dispatch?: FeishuIngressDispatch;
    onRejected?: (reason: FeishuIngressRejection) => void } = {},
): Promise<AnyCallbackOutcome> {
  const reject = (reason: FeishuIngressRejection): AnyCallbackOutcome => {
    options.onRejected?.(reason);
    return { kind: 'ignored' };
  };
  if (!config) return reject('configuration_missing');
  if (!rawBody || rawBody.length > 1024 * 1024) return reject('invalid_body');
  const encryptKey = options.encryptKey === undefined ? getRuntimeEnv('FEISHU_NOTIFY_ENCRYPT_KEY')?.trim() : options.encryptKey?.trim();
  if (encryptKey) {
    const timestamp = headers.get('x-lark-request-timestamp');
    const nonce = headers.get('x-lark-request-nonce');
    const signature = headers.get('x-lark-signature');
    if (!timestamp || !nonce || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return reject('invalid_signature');
    const digest = hex(new Uint8Array(await sha256(timestamp + nonce + encryptKey + rawBody)));
    if (digest !== signature.toLowerCase()) return reject('invalid_signature');
  }
  // Feishu can include signature headers on plaintext events. Without an Encrypt Key,
  // authenticate the payload with the configured verification token below; a header alone
  // neither authenticates nor invalidates it. Encrypted bodies still require the key.
  let envelope: ObjectValue;
  try { envelope = object(JSON.parse(rawBody)); } catch { return reject('invalid_body'); }
  let payload = envelope;
  if (encryptKey) {
    const ciphertext = string(envelope.encrypt);
    if (!ciphertext) return reject('encryption_required');
    const decoded = await decrypt(ciphertext, encryptKey);
    if (!decoded) return reject('decryption_failed');
    payload = decoded;
  } else if (envelope.encrypt) {
    return reject('encryption_unconfigured');
  }
  if (payload.type === 'url_verification') {
    const challenge = string(payload.challenge);
    return challenge ? { kind: 'challenge', challenge } : { kind: 'ignored' };
  }
  const header = object(payload.header);
  const event = object(payload.event);
  const token = string(header.token) || string(payload.token) || string(object(event.header).token);
  if (!expectedToken || token !== expectedToken) return reject('verification_failed');
  const appId = string(header.app_id) || string(payload.app_id) || string(event.app_id);
  const tenantKey = string(header.tenant_key) || string(payload.tenant_key) || string(event.tenant_key);
  if (appId && appId !== config.appId) return reject('app_mismatch');
  if (tenantKey && tenantKey !== config.tenantKey) return reject('tenant_mismatch');
  const openId = senderOpenId(payload);
  const actor = openId ? await resolveFeishuActorScope(db, config, openId) : null;
  if (options.dispatch) {
    const outcome = await options.dispatch({ db, config, payload, actor, openId });
    if (outcome) return outcome;
  }
  return handleFeishuAnyCallback(db, expectedToken, config, payload);
}
