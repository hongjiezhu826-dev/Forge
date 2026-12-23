import type { FeishuIntegrationHandlers } from './feishuIntegrationJobs';
import { env } from 'cloudflare:workers';
import { assistantIntegrationHandler, recoverAssistantResults, purgeAssistantContent } from '../db/feishuAssistantIngress';
import { createRecruitmentApprovalHandler } from '../db/feishuRecruitmentApproval';
import { processFeishuIntegrationJobs } from './feishuIntegrationJobs';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { logServerEvent } from '../lib/server/safeLogger';
import { meetingActionsIntegrationHandler, recoverMeetingActionResults } from './feishuMeetingActions';
import { pruneFeishuWorkContent } from '../db/feishuWorkRecovery';
import { purgeMeetingPrivateContent, purgeInvalidDocumentGrants } from '../db/feishuMeetingRetention';
import { syncFeishuTasks, reconcileFeishuTasks } from '../db/feishuTaskSync';
import { getRuntimeEnv } from '../app/runtimeEnv';
import { readFeishuCapabilities } from '../lib/feishu/features';

/** Directions are registered only after their domain authorization and recovery paths are implemented. */
export function feishuIntegrationHandlers(db: D1Database = env.DB): FeishuIntegrationHandlers {
  return {
    'assistant-query': assistantIntegrationHandler(db),
    'meeting-extract': meetingActionsIntegrationHandler(db),
    'recruitment-decision': createRecruitmentApprovalHandler(db),
  };
}

export async function processRegisteredFeishuIntegrations(db: D1Database, config: FeishuConfig | null) {
  if (!config) return;
  try { await recoverAssistantResults(db, config); }
  catch { logServerEvent('warn', { event: 'feishu.assistant.recovery', requestId: crypto.randomUUID(), route: 'feishu-integrations', outcome: 'failed', reasonCode: 'recovery_failed' }); }
  try { await recoverMeetingActionResults(db, config); }
  catch { logServerEvent('warn', { event: 'feishu.meeting.recovery', requestId: crypto.randomUUID(), route: 'feishu-integrations', outcome: 'failed', reasonCode: 'recovery_failed' }); }
  const result = await processFeishuIntegrationJobs(db, config, feishuIntegrationHandlers(db));
  return result;
}

/** Retention continues after an application is disabled or its configuration is removed. */
export async function processFeishuIntegrationRetention(db: D1Database) {
  const results = await Promise.allSettled([
    pruneFeishuWorkContent(db, null), purgeAssistantContent(db),
    purgeMeetingPrivateContent(db), purgeInvalidDocumentGrants(db),
  ]);
  if (results.some(result => result.status === 'rejected')) throw new Error('FEISHU_RETENTION_INCOMPLETE');
}

export async function processRegisteredFeishuTasks(db: D1Database, config: FeishuConfig | null) {
  const mode = readFeishuCapabilities(getRuntimeEnv).taskSyncMode;
  if (!config || mode === 'off') return;
  // Observe differences before outbound repair so pending human decisions survive.
  let failed = false;
  try { await reconcileFeishuTasks(db, config, mode); } catch { failed = true; }
  try { await syncFeishuTasks(db, config, mode); } catch { failed = true; }
  if (failed) throw new Error('FEISHU_TASK_RECOVERY_INCOMPLETE');
}
