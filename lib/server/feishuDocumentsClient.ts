import { expectedHttpError } from './httpErrors';
import { meetingDigest, type DocumentRef, type DocumentBlock, type DocumentSnapshot } from '../feishu/meetingContracts';
export const DOCUMENT_SCOPES = 'docx:document:readonly wiki:wiki:readonly offline_access';
export function parseMeetingDocumentUrl(value: string, allowedHosts: ReadonlySet<string>): DocumentRef {
  let url: URL;
  try { url = new URL(value); } catch { throw expectedHttpError('invalid_request'); }
  const match = /^\/(docx|wiki)\/([A-Za-z0-9_-]{1,200})\/?$/.exec(url.pathname);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowedHosts.has(url.hostname)
    || !/^[a-z0-9-]+\.feishu\.cn$/.test(url.hostname) || !match || url.hash || url.search) throw expectedHttpError('invalid_request');
  return { kind: match[1] as DocumentRef['kind'], token: match[2] };
}
export async function documentApi(path: string, token: string, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const response = await fetcher(`https://open.feishu.cn/open-apis/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal, redirect: 'manual' });
  if (response.status === 401) throw expectedHttpError('access_denied');
  if (!response.ok) throw expectedHttpError('resource_not_found');
  const body = await response.json() as { code?: number; data?: Record<string, unknown> };
  if (body.code !== 0 || !body.data) throw expectedHttpError('resource_not_found');
  return body.data;
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const textFields: Record<number, string> = { 1: 'page', 2: 'text', 3: 'heading1', 4: 'heading2', 5: 'heading3', 6: 'heading4', 7: 'heading5', 8: 'heading6', 9: 'heading7', 10: 'heading8', 11: 'heading9', 12: 'bullet', 13: 'ordered', 14: 'code', 15: 'quote', 17: 'todo' };
export async function readDocumentSnapshot(ref: DocumentRef, sourceUrl: string, token: string, callerSignal: AbortSignal, fetcher: typeof fetch = fetch): Promise<DocumentSnapshot> {
  const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(30_000)]);
  let documentToken = ref.token;
  if (ref.kind === 'wiki') {
    const node = object((await documentApi(`wiki/v2/spaces/get_node?token=${encodeURIComponent(ref.token)}`, token, signal, fetcher)).node);
    if (node.obj_type !== 'docx' || typeof node.obj_token !== 'string') throw expectedHttpError('invalid_request');
    documentToken = node.obj_token;
  }
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(documentToken)) throw expectedHttpError('invalid_request');
  const path = `docx/v1/documents/${encodeURIComponent(documentToken)}`;
  const info = object((await documentApi(path, token, signal, fetcher)).document);
  if (!Number.isSafeInteger(info.revision_id) || Number(info.revision_id) < 0) throw expectedHttpError('state_conflict');
  const revision = String(info.revision_id), blocks: DocumentBlock[] = [], seen = new Set<string>(), cursors = new Set<string>(), children = new Set<string>();
  let cursor = '', count = 0, offset = 0;
  do {
    const page = await documentApi(`${path}/blocks?page_size=500&document_revision_id=${revision}${cursor ? `&page_token=${encodeURIComponent(cursor)}` : ''}`, token, signal, fetcher);
    if (!Array.isArray(page.items) || typeof page.has_more !== 'boolean') throw expectedHttpError('invalid_request');
    for (const raw of page.items) {
      const block = object(raw), id = String(block.block_id ?? ''), type = Number(block.block_type);
      if (!id || seen.has(id) || ++count > 2000) throw expectedHttpError('payload_too_large');
      seen.add(id);
      if (Array.isArray(block.children)) for (const child of block.children) { if (typeof child !== 'string') throw expectedHttpError('invalid_request'); children.add(child); }
      if ([22, 31, 32].includes(type)) continue; // Divider, table, and table cell; table text is returned in separate child blocks.
      const field = textFields[type];
      if (!field) throw expectedHttpError('invalid_request');
      const elements = object(block[field]).elements;
      if (!Array.isArray(elements)) throw expectedHttpError('invalid_request');
      let text = '';
      for (const rawElement of elements) {
        const element = object(rawElement), run = object(element.text_run);
        if (typeof run.content !== 'string') throw expectedHttpError('invalid_request');
        text += run.content;
      }
      if (offset + text.length > 100000) throw expectedHttpError('payload_too_large');
      blocks.push({ blockId: id, text, start: offset, end: offset + text.length }); offset += text.length;
    }
    if (!page.has_more) break;
    if (typeof page.page_token !== 'string' || !page.page_token || cursors.has(page.page_token)) throw expectedHttpError('state_conflict');
    cursor = page.page_token; cursors.add(cursor);
  } while (true);
  const after = object((await documentApi(path, token, signal, fetcher)).document);
  if ([...children].some(id => !seen.has(id))) throw expectedHttpError('invalid_request');
  if (String(after.revision_id) !== revision) throw expectedHttpError('state_conflict');
  return { id: crypto.randomUUID(), sourceUrl, documentToken, wikiToken: ref.kind === 'wiki' ? ref.token : '', title: String(info.title ?? ''), revision,
    sourceHash: await meetingDigest(blocks), blocks, importedAt: new Date().toISOString() };
}
