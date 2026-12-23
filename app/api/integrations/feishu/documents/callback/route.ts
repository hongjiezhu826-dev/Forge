import { finishDocumentGrant } from '../../../../../../db/feishuDocumentGrants';
import { documentActor, documentRoute } from '../documentRoute';
export const runtime = 'edge';
export async function GET(request: Request) { return documentRoute(request, async (db, session) => {
  const { actor, config } = await documentActor(db, session), query = new URL(request.url).searchParams;
  const cookie = request.headers.get('Cookie')?.split(';').map(value => value.trim()).find(value => value.startsWith('forge_document_oauth='))?.slice('forge_document_oauth='.length) ?? '';
  await finishDocumentGrant(db, config, actor, { state: query.get('state') ?? '', code: query.get('code') ?? '', cookieValue: decodeURIComponent(cookie) });
  return new Response('只读文档授权已完成。可以关闭此窗口，回到项目纪要继续导入。', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Set-Cookie': 'forge_document_oauth=; Path=/api/integrations/feishu/documents/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0' } });
}); }
