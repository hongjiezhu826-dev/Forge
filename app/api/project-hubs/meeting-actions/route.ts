import { importMeetingSource, getMeetingSource, resolveMeetingDocumentActor } from '../../../../db/feishuMeetingSources';
import { feishuConfig } from '../../../../lib/server/feishuClient';
import { readMeetingExtraction, startMeetingExtraction, cancelMeetingExtraction } from '../../../../db/feishuMeetingExtraction';
import { createMeetingActions, type ConfirmMeetingActionsInput } from '../../../../db/projectMeetingActions';
import { documentBody, documentRoute } from '../../integrations/feishu/documents/documentRoute';
import { expectedHttpError } from '../../../../lib/server/httpErrors';
export const runtime = 'edge';
export async function GET(request: Request) { return documentRoute(request, async (db, actor) => {
  const query = new URL(request.url).searchParams, projectId = query.get('projectId') ?? '', extractionId = query.get('extractionId');
  if (extractionId) return readMeetingExtraction(db, actor, { projectId, extractionId });
  const sourceId = query.get('sourceId');
  if (sourceId) { const context = await getMeetingSource(db, actor, { projectId, sourceId }, fetch, false); return { snapshot: context.snapshot }; }
  const context = await resolveMeetingDocumentActor(db, actor, projectId, feishuConfig(), false);
  const rows = (await db.prepare('SELECT id,source_id,status,created_at FROM project_meeting_extractions WHERE account_group_id=? AND project_id=? AND meeting_id=? AND actor_user_id=? ORDER BY created_at DESC LIMIT 20')
    .bind(context.actor.scope.accountGroupId, projectId, query.get('meetingId') ?? '', context.actor.scope.actorUserId).all<{ id: string; source_id: string; status: string; created_at: string }>()).results;
  const history = [];
  for (const row of rows) {
    if (await getMeetingSource(db, actor, { projectId, sourceId: row.source_id }, fetch, false).then(() => true, () => false)) history.push({ id: row.id, status: row.status, createdAt: row.created_at });
  }
  return { history };
}); }
export async function POST(request: Request) { return documentRoute(request, async (db, actor) => {
  const body = await documentBody(request), { action, ...input } = body;
  switch (action) {
    case 'import': return importMeetingSource(db, actor, input as Parameters<typeof importMeetingSource>[2]);
    case 'extract': return startMeetingExtraction(db, actor, input as Parameters<typeof startMeetingExtraction>[2]);
    case 'cancel': return cancelMeetingExtraction(db, actor, input as Parameters<typeof cancelMeetingExtraction>[2]);
    case 'confirm': return createMeetingActions(db, actor, input as ConfirmMeetingActionsInput);
    default: throw expectedHttpError('invalid_request');
  }
}); }
