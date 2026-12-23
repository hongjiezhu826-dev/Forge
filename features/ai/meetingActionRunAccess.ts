import type { TenantScope } from '../../db/accountGroupTypes';
import { getMeetingSource, meetingSourceGuard } from '../../db/feishuMeetingSources';
import type { MeetingExtractionRow } from '../../db/feishuMeetingExtraction';
import { meetingKnowledgeGuard } from '../../db/feishuMeetingKnowledge';
import type { KnowledgeItem } from '../../db/knowledgeLibrary';
import type { AiRunView } from './runTypes';
import { getAiRunExecutionScope } from './runRepository';
import { knowledgeReadPredicate } from '../../db/knowledgeTenancy';
import type { AssistantSourceRef } from '../../lib/feishu/assistantContracts';
import { assistantSourceGuard } from '../../db/feishuAssistantSources';
import { runTenantTransaction, tenantTransactionCheck } from '../../db/tenantTransactions';
export async function meetingActionRunGuard(db: D1Database, scope: TenantScope,
  row: { id: string; source_id: string; username?: string; project_id?: string }, queue = false, requireEnabled = true) {
  const deny = { sql: '0', bindings: [] as (string | number)[] };
  const extraction = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=?').bind(scope.accountGroupId, row.source_id).first<MeetingExtractionRow>();
  if (!extraction || extraction.actor_user_id !== scope.actorUserId || (extraction.central_run_id !== row.id && !(queue && !extraction.central_run_id))
    || (requireEnabled && ['canceled', 'superseded'].includes(extraction.status)) || (row.username && row.username.toLowerCase() !== scope.actorUsername.toLowerCase())
    || (row.project_id && row.project_id !== extraction.project_id)) return deny;
  try {
    const context = await getMeetingSource(db, { username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope }, { projectId: extraction.project_id, sourceId: extraction.source_id }, fetch, requireEnabled);
    const source = meetingSourceGuard(context.actor, context.source, requireEnabled);
    const knowledge = await meetingKnowledgeGuard(db, context.actor, extraction);
    return { sql: `(${source.sql}) AND (${knowledge.sql}) AND EXISTS(SELECT 1 FROM project_meeting_extractions e WHERE e.account_group_id=? AND e.id=? AND e.actor_user_id=? AND e.central_run_id=? AND e.revision=? ${requireEnabled ? "AND e.status NOT IN('canceled','superseded')" : ''})`,
      bindings: [...source.bindings, ...knowledge.bindings, scope.accountGroupId, extraction.id, scope.actorUserId, extraction.central_run_id, extraction.revision] };
  } catch { return deny; }
}

/** Pin the union across reconnect and repair; retained provider text must never lose its provenance. */
export async function recordMeetingActionKnowledge(db: D1Database, run: AiRunView, selected: KnowledgeItem[]) {
  const scope = await getAiRunExecutionScope(db, run.ref);
  const extraction = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND central_run_id=?')
    .bind(scope.accountGroupId, run.sourceId, run.ref.id).first<MeetingExtractionRow>();
  if (!extraction) throw new Error('MEETING_SOURCES_CHANGED');
  const context = await getMeetingSource(db, { username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope }, { projectId: extraction.project_id, sourceId: extraction.source_id });
  const predicate = knowledgeReadPredicate(scope);
  const rows = (await db.prepare(`SELECT k.* FROM knowledge_items k WHERE ${predicate.sql} AND k.kind IN('background','method') AND k.status='approved'
    AND (k.visibility<>'personal' OR lower(k.owner_username)=lower(?)) AND k.id IN(SELECT value FROM json_each(?))`)
    .bind(...predicate.bindings, scope.actorUsername, JSON.stringify(selected.map(item => item.id))).all<Record<string, string>>()).results;
  if (rows.length !== new Set(selected.map(item => item.id)).size) throw new Error('MEETING_SOURCES_CHANGED');
  const refs = new Map((JSON.parse(extraction.background_refs) as AssistantSourceRef[]).map(ref => [ref.id, ref]));
  for (const row of rows) {
    const item = selected.find(item => item.id === row.id)!;
    // Selection and reference capture are separate reads. Compare every injected field before pinning its version.
    if (JSON.stringify([item.title,item.kind,item.summary,item.reuse,item.boundary,item.evidenceGrade,item.reviewDue,item.sourceRef]) !== JSON.stringify([row.title,row.kind,row.summary,row.reuse_rule,row.boundary,row.evidence_grade,row.review_due,row.source_ref])) throw new Error('MEETING_SOURCES_CHANGED');
    const ref: AssistantSourceRef = { id: `knowledge:${row.id}`, kind: 'knowledge', title: row.title, path: `/knowledge-hub?q=${encodeURIComponent(row.title)}`, version: JSON.stringify([row.seed_version,row.updated_at]), observedAt: new Date().toISOString() };
    const previous = refs.get(ref.id); if (previous && previous.version !== ref.version) throw new Error('MEETING_SOURCES_CHANGED');
    if (!previous) refs.set(ref.id, ref);
  }
  const all = [...refs.values()], knowledge = await assistantSourceGuard(db, context.actor, all), access = await meetingActionRunGuard(db, scope, { id: run.ref.id, source_id: run.sourceId });
  await runTenantTransaction(db, scope, [db.prepare('UPDATE project_meeting_extractions SET background_refs=? WHERE account_group_id=? AND id=? AND central_run_id=? AND background_refs=?')
    .bind(JSON.stringify(all), scope.accountGroupId, extraction.id, run.ref.id, extraction.background_refs)], { requiredChanges: [0],
    checks: [tenantTransactionCheck(db, knowledge.sql, ...knowledge.bindings), tenantTransactionCheck(db, access.sql, ...access.bindings)] });
}
