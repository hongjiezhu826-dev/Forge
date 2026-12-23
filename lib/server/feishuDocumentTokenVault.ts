const bytes = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
const base64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
async function key(value: string) {
  const raw = bytes(value);
  if (raw.length !== 32) throw new Error('FEISHU_DOCUMENT_KEY_UNAVAILABLE');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptDocumentToken(value: string, identity: string, configuredKey: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(identity) }, await key(configuredKey), new TextEncoder().encode(value));
  return `v1.${base64(iv)}.${base64(new Uint8Array(ciphertext))}`;
}
export async function decryptDocumentToken(value: string, identity: string, configuredKey: string) {
  const [version, iv, ciphertext] = value.split('.');
  if (version !== 'v1' || !iv || !ciphertext) throw new Error('FEISHU_DOCUMENT_TOKEN_INVALID');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData: new TextEncoder().encode(identity) }, await key(configuredKey), bytes(ciphertext)));
}
