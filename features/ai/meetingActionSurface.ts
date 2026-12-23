import { env } from 'cloudflare:workers';
import type { AiExecutor, AiSurfaceHandler } from './surfaceHandlers';
import type { AiRunView } from './runTypes';
import { getAiRunExecutionScope } from './runRepository';
import { meetingActionRunGuard } from './meetingActionRunAccess';
import { parseMeetingActionDrafts } from '../../lib/feishu/meetingActionDraft';
import { meetingDigest, type DocumentSnapshot } from '../../lib/feishu/meetingContracts';
import { getMeetingSource } from '../../db/feishuMeetingSources';
import type { MeetingExtractionRow } from '../../db/feishuMeetingExtraction';
import { runTenantTransaction, tenantTransactionCheck } from '../../db/tenantTransactions';
import { expectedHttpError } from '../../lib/server/httpErrors';

export function parseMeetingActionProviderOutput(value: unknown, metadata: unknown) {
  const source = (metadata as { source?: DocumentSnapshot } | null)?.source;
  if (!source) throw expectedHttpError('invalid_request');
  return parseMeetingActionDrafts(value, source);
}
export async function completeMeetingActionRun(db: D1Database, run: AiRunView, leaseToken: string, now: string) {
  const scope = await getAiRunExecutionScope(db, run.ref);
  const row = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=?').bind(scope.accountGroupId, run.sourceId).first<MeetingExtractionRow>();
  if (!row) throw expectedHttpError('resource_not_found');
  const source = await getMeetingSource(db, { username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope }, { projectId: row.project_id, sourceId: row.source_id });
  const drafts = parseMeetingActionDrafts(run.outputSnapshot, source.snapshot), guard = await meetingActionRunGuard(db, scope, { id: run.ref.id, source_id: row.id });
  const statements = [db.prepare("UPDATE project_meeting_extractions SET status='ready',revision=revision+1,updated_at=? WHERE account_group_id=? AND id=? AND central_run_id=? AND status IN('queued','running') AND revision=?").bind(now, scope.accountGroupId, row.id, run.ref.id, row.revision)];
  for (const draft of drafts) statements.push(db.prepare('INSERT INTO project_meeting_action_drafts(account_group_id,id,extraction_id,draft_json,fingerprint) VALUES(?,?,?,?,?)')
    .bind(scope.accountGroupId, draft.id, row.id, JSON.stringify(draft), await meetingDigest([draft.title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase(), draft.anchors.map(anchor => [anchor.blockId, anchor.quote])])));
  const runIndex = statements.length;
  statements.push(db.prepare("UPDATE forge_ai_runs SET status='succeeded',output_snapshot=?,completed_at=?,updated_at=?,progress_phase='completed',progress_percent=100,lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND surface='feishu-meeting-actions' AND status='running' AND lease_token=? AND lease_expires_at>? AND cancel_requested_at=''")
    .bind(JSON.stringify(drafts), now, now, scope.accountGroupId, run.ref.id, leaseToken, now));
  statements.push(db.prepare("INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at) VALUES(?,?,'generic',?,'finished_succeeded','running','succeeded',?,'{}',?)").bind(scope.accountGroupId, crypto.randomUUID(), run.ref.id, scope.actorUsername, now));
  await runTenantTransaction(db, scope, statements, { requiredChanges: [0, runIndex], checks: [tenantTransactionCheck(db, guard.sql, ...guard.bindings)] });
}
export async function terminateMeetingActionRun(db: D1Database, run: AiRunView, status: 'canceled' | 'failed', lease: string, now: string) {
  const results = await db.batch<{ status: 'canceled' | 'failed' }>([
    db.prepare("UPDATE forge_ai_runs SET status=CASE WHEN cancel_requested_at<>'' THEN 'canceled' ELSE ? END,output_snapshot='',error_code='MEETING_EXTRACTION_FAILED',error_message='纪要提取未完成。',error_detail='',completed_at=?,updated_at=?,lease_token='',lease_expires_at='' WHERE account_group_id=? AND id=? AND surface='feishu-meeting-actions' AND status IN('running','canceling') AND lease_token=? RETURNING status")
      .bind(status, now, now, run.ref.accountGroupId, run.ref.id, lease),
    db.prepare("UPDATE project_meeting_extractions SET status=(SELECT status FROM forge_ai_runs WHERE account_group_id=? AND id=?),revision=revision+1,error_code='MEETING_EXTRACTION_FAILED',updated_at=? WHERE account_group_id=? AND id=? AND central_run_id=? AND status IN('queued','running') AND changes()=1")
      .bind(run.ref.accountGroupId, run.ref.id, now, run.ref.accountGroupId, run.sourceId, run.ref.id),
  ]);
  return results[0].results[0]?.status ?? status;
}
export function createMeetingActionSurface(provider: AiExecutor): AiSurfaceHandler {
  const database = () => (env as { DB: D1Database }).DB;
  return { execute: provider,
    complete: (run, lease, now) => completeMeetingActionRun(database(), run, lease, now),
    terminate: (run, status, lease, now) => terminateMeetingActionRun(database(), run, status, lease, now) };
}
