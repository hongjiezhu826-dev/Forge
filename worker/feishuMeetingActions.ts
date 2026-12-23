import { getRuntimeEnv } from '../app/runtimeEnv';
import { revalidateFeishuActorScope } from '../db/feishuActorScope';
import { getFeishuWork } from '../db/feishuInbound';
import { readMeetingExtraction, startMeetingExtraction, type MeetingExtractionRow } from '../db/feishuMeetingExtraction';
import { queueFeishuResult } from '../db/feishuResultOutbox';
import { readFeishuCapabilities } from '../lib/feishu/features';
import type { FeishuActorContext } from '../lib/feishu/contracts';
import type { FeishuConfig, FeishuCardContent } from '../lib/server/feishuClient';
import { actorFromFeishuWork, type FeishuIntegrationHandler } from './feishuIntegrationJobs';
const projectActor = (actor: FeishuActorContext) => ({ username: actor.scope.actorUsername, role: actor.scope.effectiveRole, accountGroup: actor.scope });
const path = (row: MeetingExtractionRow) => `/projects?id=${encodeURIComponent(row.project_id)}&meetingExtraction=${encodeURIComponent(row.id)}&meetingId=${encodeURIComponent(row.meeting_id)}`;
async function reconcile(db: D1Database, row: MeetingExtractionRow) {
  if (!row.central_run_id || !['queued', 'running'].includes(row.status)) return;
  await db.prepare(`UPDATE project_meeting_extractions SET status=(SELECT status FROM forge_ai_runs WHERE account_group_id=? AND id=?),revision=revision+1,error_code='MEETING_EXTRACTION_FAILED',updated_at=?
    WHERE account_group_id=? AND id=? AND central_run_id=? AND status IN('queued','running') AND EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=? AND id=? AND surface='feishu-meeting-actions' AND status IN('failed','canceled'))`)
    .bind(row.account_group_id, row.central_run_id, new Date().toISOString(), row.account_group_id, row.id, row.central_run_id, row.account_group_id, row.central_run_id).run();
}
async function resultCard(db: D1Database, actor: FeishuActorContext, extractionId: string, workId?: string): Promise<FeishuCardContent | null> {
  const row = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND actor_user_id=?').bind(actor.scope.accountGroupId, extractionId, actor.scope.actorUserId).first<MeetingExtractionRow>();
  if (!row || workId !== row.work_id) return null;
  const view = await readMeetingExtraction(db, projectActor(actor), { projectId: row.project_id, extractionId }).catch(() => null);
  if (!view || !['ready', 'failed'].includes(view.status)) return null;
  return { title: '纪要行动项', detail: view.status === 'ready' ? '草稿已生成，请到项目纪要逐项核对并确认。' : '本次提取未完成，请到项目纪要查看并重新发起。', path: path(row) };
}
async function queueResult(db: D1Database, actor: FeishuActorContext, row: MeetingExtractionRow) {
  const card = await resultCard(db, actor, row.id, row.work_id); if (!card) return false;
  await queueFeishuResult(db, actor, { workId: row.work_id, resourceId: row.id, target: { kind: 'p2p', openId: actor.openId }, purpose: 'result', card });
  return true;
}
export function meetingActionsIntegrationHandler(db: D1Database): FeishuIntegrationHandler {
  return { feature: 'meeting-actions', projectId: work => typeof work.payload.projectId === 'string' ? work.payload.projectId : undefined,
    execute: async ({ actor, work, saveRefs }) => {
      let row = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND work_id=?').bind(actor.scope.accountGroupId, work.id).first<MeetingExtractionRow>();
      if (row && ['canceled', 'superseded'].includes(row.status)) return { kind: 'blocked', errorCode: 'MEETING_CANCELED' };
      if (!row || !row.central_run_id) {
        await startMeetingExtraction(db, projectActor(actor), work.payload as Parameters<typeof startMeetingExtraction>[2]);
        row = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND work_id=?').bind(actor.scope.accountGroupId, work.id).first<MeetingExtractionRow>();
      }
      if (!row) throw new Error('MEETING_EXTRACTION_UNAVAILABLE');
      await reconcile(db, row);
      if (!await saveRefs({ aiRunRef: row.central_run_id, resultRef: row.id })) throw new Error('MEETING_LEASE_LOST');
      if (await queueResult(db, actor, row)) return { kind: 'completed', resultRef: row.id };
      return { kind: 'awaiting_confirmation', resultRef: row.id };
    },
    resolveResult: (actor, id, target, purpose, workId) => target.kind === 'p2p' && target.openId === actor.openId && purpose === 'result' ? resultCard(db, actor, id, workId) : Promise.resolve(null),
    visiblePath: async (actor, work) => {
      const row = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND work_id=? AND actor_user_id=?').bind(actor.scope.accountGroupId, work.id, actor.scope.actorUserId).first<MeetingExtractionRow>();
      if (!row) return null;
      return await readMeetingExtraction(db, projectActor(actor), { projectId: row.project_id, extractionId: row.id }).then(() => path(row), () => null);
    } };
}
/** Finish terminal AI/work pairs after a crash. This never invokes a model or sends a message. */
export async function recoverMeetingActionResults(db: D1Database, config: FeishuConfig | null, limit = 25) {
  if (!config || !readFeishuCapabilities(getRuntimeEnv)['meeting-actions']) return;
  const rows = (await db.prepare(`SELECT e.* FROM project_meeting_extractions e JOIN feishu_inbound_work w ON w.account_group_id=e.account_group_id AND w.id=e.work_id
    WHERE e.account_group_id=? AND w.app_id=? AND w.tenant_key=? AND w.status='awaiting_confirmation'
      AND (e.status IN('ready','failed','canceled','superseded') OR EXISTS(SELECT 1 FROM forge_ai_runs r WHERE r.account_group_id=e.account_group_id AND r.id=e.central_run_id AND r.status IN('failed','canceled')))
    ORDER BY e.updated_at LIMIT ?`)
    .bind(config.groupId, config.appId, config.tenantKey, Math.min(100, Math.max(1, limit))).all<MeetingExtractionRow>()).results;
  for (const row of rows) {
    try {
      await reconcile(db, row);
      const work = await getFeishuWork(db, row.account_group_id, row.work_id), actor = work && await revalidateFeishuActorScope(db, config, actorFromFeishuWork(work));
      const view = actor && await readMeetingExtraction(db, projectActor(actor), { projectId: row.project_id, extractionId: row.id }).catch(() => null);
      if (!view || ['canceled', 'superseded'].includes(view.status)) {
        await db.prepare("UPDATE feishu_inbound_work SET status='blocked',error_code='RESOURCE_REVOKED',updated_at=? WHERE account_group_id=? AND id=? AND status='awaiting_confirmation'").bind(new Date().toISOString(), row.account_group_id, row.work_id).run();
      } else if (await queueResult(db, actor!, row)) {
        await db.prepare("UPDATE feishu_inbound_work SET status='completed',updated_at=? WHERE account_group_id=? AND id=? AND status='awaiting_confirmation'").bind(new Date().toISOString(), row.account_group_id, row.work_id).run();
      }
    } catch { /* Retry durable references; private document data never enters logs. */ }
  }
}
