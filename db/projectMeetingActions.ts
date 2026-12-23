import type { ProjectAction } from '../app/projects/projectHubTypes';
import { meetingDigest, type MeetingActionDraft } from '../lib/feishu/meetingContracts';
import { expectedHttpError } from '../lib/server/httpErrors';
import { getMeetingSource, meetingSourceGuard, meetingText } from './feishuMeetingSources';
import type { MeetingExtractionRow } from './feishuMeetingExtraction';
import { assigneeChecks } from './operationWorkItems';
import { getReadableProjectHub, prepareProjectHubUpdate, runCurrentProjectManagementBatch, ProjectConflictError } from './projectHubs';
import { resolveMeetingWriter, type ReviewMeetingActor } from './projectReviewMeetings';
import { tenantTransactionCheck } from './tenantTransactions';
import { meetingKnowledgeGuard } from './feishuMeetingKnowledge';

export type ConfirmMeetingActionsInput = { projectId: string; meetingId: string; meetingRevision: number; extractionId: string;
  extractionRevision: number; projectVersion: number; requestKey: string;
  items: Array<{ draftId: string; title: string; detail: string; assignedTo: string; milestoneId: string; dueDate: string; existingTaskId?: string }> };
export type MeetingActionsResult = { projectVersion: number; links: Array<{ draftId: string; taskId: string }> };
function parseInput(raw: ConfirmMeetingActionsInput): ConfirmMeetingActionsInput {
  if (!raw || !Array.isArray(raw.items) || !raw.items.length || raw.items.length > 30) throw expectedHttpError('invalid_request');
  const input = { projectId: meetingText(raw.projectId), meetingId: meetingText(raw.meetingId), extractionId: meetingText(raw.extractionId), requestKey: meetingText(raw.requestKey, 128),
    meetingRevision: raw.meetingRevision, extractionRevision: raw.extractionRevision, projectVersion: raw.projectVersion,
    items: raw.items.map(item => {
      const dueDate = meetingText(item.dueDate, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0, 10) !== dueDate) throw expectedHttpError('invalid_request');
      if (typeof item.detail !== 'string' || item.detail.length > 2000) throw expectedHttpError('invalid_request');
      return { draftId: meetingText(item.draftId), title: meetingText(item.title, 180), detail: item.detail.trim(), assignedTo: meetingText(item.assignedTo, 64),
        milestoneId: meetingText(item.milestoneId), dueDate, ...(item.existingTaskId ? { existingTaskId: meetingText(item.existingTaskId) } : {}) };
    }) };
  if (![input.meetingRevision, input.extractionRevision, input.projectVersion].every(value => Number.isSafeInteger(value) && value > 0)
    || new Set(input.items.map(item => item.draftId)).size !== input.items.length) throw expectedHttpError('invalid_request');
  return input;
}

/** Shared preparation for an explicitly confirmed set of ordinary project tasks. The caller must commit all returned statements in one management batch. */
export async function prepareProjectActionBatch(db: D1Database, actor: ReviewMeetingActor, input: { projectId: string; projectVersion: number; actions: ProjectAction[] }) {
  const scope = await resolveMeetingWriter(db, actor, input.projectId);
  const project = await getReadableProjectHub(actor.username, scope.effectiveRole, input.projectId, scope);
  if (!project) throw expectedHttpError('resource_not_found');
  if (project.version !== input.projectVersion) throw expectedHttpError('state_conflict');
  if (project.actions.length + input.actions.length > 60) throw expectedHttpError('invalid_request');
  const checks: D1PreparedStatement[] = [];
  for (const action of input.actions) {
    if (action.itemType !== 'task' || action.sourceType !== 'project' || action.sourceId !== input.projectId || !project.milestones.some(m => m.id === action.milestoneId)) throw expectedHttpError('invalid_request');
    checks.push(...(await assigneeChecks(db, scope, input.projectId, action.owner)).checks);
  }
  const prepared = await prepareProjectHubUpdate(db, scope, { ...project, actions: [...project.actions, ...input.actions], updatedAt: new Date().toISOString() },
    project.version, new Map(project.actions.map(action => [action.id, action])));
  return { ...prepared, scope, checks };
}
export async function createMeetingActions(db: D1Database, actor: ReviewMeetingActor, raw: ConfirmMeetingActionsInput): Promise<MeetingActionsResult> {
  const input = parseInput(raw), scope = await resolveMeetingWriter(db, actor, input.projectId);
  const extraction = await db.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND project_id=? AND meeting_id=? AND actor_user_id=?')
    .bind(scope.accountGroupId, input.extractionId, input.projectId, input.meetingId, scope.actorUserId).first<MeetingExtractionRow>();
  if (!extraction) throw expectedHttpError('resource_not_found');
  const context = await getMeetingSource(db, actor, { projectId: input.projectId, sourceId: extraction.source_id });
  const hash = await meetingDigest(input), guard = meetingSourceGuard(context.actor, context.source);
  const knowledge = await meetingKnowledgeGuard(db, context.actor, extraction);
  const replay = async () => {
    const receipt = await db.prepare('SELECT input_hash,result_json FROM project_meeting_action_receipts WHERE account_group_id=? AND actor_user_id=? AND request_key=?')
      .bind(scope.accountGroupId, scope.actorUserId, input.requestKey).first<{ input_hash: string; result_json: string }>();
    if (!receipt) return null;
    if (receipt.input_hash !== hash) throw expectedHttpError('state_conflict');
    if (!await db.prepare(`SELECT 1 WHERE (${guard.sql}) AND (${knowledge.sql})`).bind(...guard.bindings, ...knowledge.bindings).first()) throw expectedHttpError('access_denied');
    return JSON.parse(receipt.result_json) as MeetingActionsResult;
  };
  const prior = await replay(); if (prior) return prior;
  if (extraction.status !== 'ready' || extraction.revision !== input.extractionRevision || context.source.meeting_revision !== input.meetingRevision) throw expectedHttpError('state_conflict');
  const project = await getReadableProjectHub(actor.username, scope.effectiveRole, input.projectId, scope);
  if (!project) throw expectedHttpError('resource_not_found');
  if (project.version !== input.projectVersion) throw expectedHttpError('state_conflict');
  const actions: ProjectAction[] = [], checks: D1PreparedStatement[] = [tenantTransactionCheck(db, guard.sql, ...guard.bindings), tenantTransactionCheck(db, knowledge.sql, ...knowledge.bindings),
    tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND revision=? AND status='ready')", scope.accountGroupId, extraction.id, input.extractionRevision)];
  const links: MeetingActionsResult['links'] = [], writes: D1PreparedStatement[] = [], now = new Date().toISOString(), fingerprints = new Set<string>();
  for (const item of input.items) {
    const draft = await db.prepare("SELECT draft_json,fingerprint,confirmed_at FROM project_meeting_action_drafts WHERE account_group_id=? AND extraction_id=? AND id=?")
      .bind(scope.accountGroupId, extraction.id, item.draftId).first<{ draft_json: string; fingerprint: string; confirmed_at: string }>();
    if (!draft || (JSON.parse(draft.draft_json) as MeetingActionDraft).sourceHash !== context.source.source_hash) throw expectedHttpError('resource_not_found');
    if (draft.confirmed_at) throw expectedHttpError('state_conflict');
    if (fingerprints.has(draft.fingerprint)) throw expectedHttpError('state_conflict');
    fingerprints.add(draft.fingerprint);
    if (!project.milestones.some(m => m.id === item.milestoneId)) throw expectedHttpError('invalid_request');
    checks.push(...(await assigneeChecks(db, scope, input.projectId, item.assignedTo)).checks);
    const taskId = item.existingTaskId ?? crypto.randomUUID();
    if (item.existingTaskId) {
      if (!project.actions.some(action => action.id === item.existingTaskId && action.itemType === 'task' && action.sourceType === 'project')) throw expectedHttpError('resource_not_found');
    } else {
      actions.push({ id: taskId, task: item.title, deliverable: item.detail, owner: item.assignedTo, milestoneId: item.milestoneId,
        startDate: '', dueDate: item.dueDate, dependsOn: [], progress: 0, status: 'todo', sourceType: 'project', sourceId: input.projectId, itemType: 'task' });
    }
    const fingerprintPredicate = `NOT EXISTS(SELECT 1 FROM project_meeting_action_links WHERE account_group_id=? AND project_id=? AND document_token=? AND fingerprint=? AND task_id<>?)`;
    const fingerprintBindings = [scope.accountGroupId, input.projectId, context.source.document_token, draft.fingerprint, item.existingTaskId ?? ''];
    if (!await db.prepare(`SELECT 1 WHERE ${fingerprintPredicate}`).bind(...fingerprintBindings).first()) throw expectedHttpError('state_conflict');
    checks.push(tenantTransactionCheck(db, fingerprintPredicate, ...fingerprintBindings),
      tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM project_meeting_action_drafts WHERE account_group_id=? AND id=? AND extraction_id=? AND confirmed_at='' AND fingerprint=?)", scope.accountGroupId, item.draftId, extraction.id, draft.fingerprint));
    writes.push(db.prepare('INSERT INTO project_meeting_action_links(account_group_id,extraction_id,draft_id,source_id,project_id,document_token,fingerprint,task_id,confirmed_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(scope.accountGroupId, extraction.id, item.draftId, context.source.id, input.projectId, context.source.document_token, draft.fingerprint, taskId, scope.actorUserId, now),
    db.prepare('UPDATE project_meeting_action_drafts SET confirmed_at=? WHERE account_group_id=? AND id=?').bind(now, scope.accountGroupId, item.draftId));
    links.push({ draftId: item.draftId, taskId });
  }
  const prepared = await prepareProjectActionBatch(db, actor, { projectId: input.projectId, projectVersion: input.projectVersion, actions });
  const result = { projectVersion: prepared.saved.version, links };
  writes.push(db.prepare('INSERT INTO project_meeting_action_receipts(account_group_id,actor_user_id,request_key,input_hash,input_json,result_json,created_at) VALUES(?,?,?,?,?,?,?)')
    .bind(scope.accountGroupId, scope.actorUserId, input.requestKey, hash, JSON.stringify(input), JSON.stringify(result), now));
  try {
    await runCurrentProjectManagementBatch(db, { projectId: input.projectId, username: actor.username, role: scope.effectiveRole, scope, expectedVersion: input.projectVersion,
      actionIds: prepared.saved.actions.map(action => action.id), checks: [...prepared.checks, ...checks] }, [...prepared.statements, ...writes]);
  } catch (error) {
    const raced = await replay(); if (raced) return raced;
    if (error instanceof ProjectConflictError) throw expectedHttpError('state_conflict'); throw error;
  }
  return result;
}
