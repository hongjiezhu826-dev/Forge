import { getRuntimeEnv } from '../../../../runtimeEnv';
import { readFeishuCapabilities } from '../../../../../lib/feishu/features';
import { currentDocumentGrant, revokeDocumentGrant, startDocumentGrant } from '../../../../../db/feishuDocumentGrants';
import { resolveMeetingDocumentActor } from '../../../../../db/feishuMeetingSources';
import { documentActor, documentRoute } from './documentRoute';
export const runtime = 'edge';
export async function GET(request: Request) { return documentRoute(request, async (db, session) => {
  const projectId = new URL(request.url).searchParams.get('projectId') ?? '';
  if (!readFeishuCapabilities(getRuntimeEnv)['meeting-actions'] || getRuntimeEnv('FEISHU_DOCUMENT_SCOPES_APPROVED') !== 'true') return { available: false, connected: false };
  try {
    const context = await resolveMeetingDocumentActor(db, session, projectId);
    const connected = await currentDocumentGrant(db, context.actor).then(() => true, () => false);
    return { available: true, connected };
  } catch { return { available: false, connected: false }; }
}); }
export async function POST(request: Request) { return documentRoute(request, async (db, session) => {
  const projectId = new URL(request.url).searchParams.get('projectId') ?? '';
  const { actor, config } = await resolveMeetingDocumentActor(db, session, projectId);
  const start = await startDocumentGrant(db, config, actor);
  return Response.json({ authorizeUrl: start.authorizeUrl }, { headers: { 'Cache-Control': 'private, no-store',
    'Set-Cookie': `forge_document_oauth=${encodeURIComponent(start.cookieValue)}; Path=/api/integrations/feishu/documents/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } });
}); }
export async function DELETE(request: Request) { return documentRoute(request, async (db, session) => {
  const { actor } = await documentActor(db, session); await revokeDocumentGrant(db, actor); return { connected: false };
}); }
