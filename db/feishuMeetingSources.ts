import { getRuntimeEnv } from '../app/runtimeEnv';
import type { FeishuActorContext } from '../lib/feishu/contracts';
import { readFeishuCapabilities } from '../lib/feishu/features';
import type { DocumentSnapshot } from '../lib/feishu/meetingContracts';
import { feishuConfig, type FeishuConfig } from '../lib/server/feishuClient';
import { documentApi, parseMeetingDocumentUrl, readDocumentSnapshot } from '../lib/server/feishuDocumentsClient';
import { expectedHttpError } from '../lib/server/httpErrors';
import { resolveFeishuActorScope } from './feishuActorScope';
import { currentDocumentGrant, documentGrantGuard, getDocumentAccessToken } from './feishuDocumentGrants';
import { isFeishuFeatureAllowed } from './feishuFeaturePolicy';
import { resolveMeetingWriter, type ReviewMeetingActor } from './projectReviewMeetings';
import { projectAccessPredicate, projectScope } from './projectTenancy';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export type MeetingSourceRow = { account_group_id: string; id: string; project_id: string; meeting_id: string; meeting_revision: number;
  imported_by: string; grant_version: number; binding_id: string; binding_updated_at: string; document_token: string; revision: string;
  source_hash: string; snapshot_json: string; created_at: string };
export function meetingText(value: unknown, max = 120) { if (typeof value !== 'string' || !value.trim() || value.trim() !== value || value.length > max || /[\u0000-\u001f]/u.test(value)) throw expectedHttpError('invalid_request'); return value; }
export async function resolveMeetingDocumentActor(db: D1Database, actor: ReviewMeetingActor, projectId: string, config: FeishuConfig | null = feishuConfig(), requireEnabled = true) {
  const scope = requireEnabled ? await resolveMeetingWriter(db, actor, meetingText(projectId)) : await projectScope(db, actor.username, actor.accountGroup, actor.role);
  if (!requireEnabled) {
    const access = projectAccessPredicate(scope, true);
    if (!await db.prepare(`SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, meetingText(projectId), ...access.bindings).first()) throw expectedHttpError('resource_not_found');
  }
  if (!config || config.groupId !== scope.accountGroupId) throw expectedHttpError('access_denied');
  const binding = await db.prepare('SELECT open_id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND app_id=? AND tenant_key=? AND enabled=1').bind(scope.accountGroupId, scope.actorUserId, config.appId, config.tenantKey).first<{ open_id: string }>();
  const linked = binding && await resolveFeishuActorScope(db, config, binding.open_id);
  if (!linked || linked.scope.actorUserId !== scope.actorUserId || (requireEnabled && !await isFeishuFeatureAllowed(db, scope, 'meeting-actions', readFeishuCapabilities(getRuntimeEnv)['meeting-actions'], projectId))) throw expectedHttpError('access_denied');
  return { actor: linked, config };
}
export function meetingSourceGuard(actor: FeishuActorContext, source: MeetingSourceRow, requireEnabled = true) {
  const grant = documentGrantGuard(actor, source.grant_version), project = projectAccessPredicate(actor.scope, true);
  return { sql: `(${grant.sql}) AND EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' ${requireEnabled ? "AND p.lifecycle='active' AND p.status NOT IN('archived','completed','closed')" : ''} AND ${project.sql})
    AND EXISTS(SELECT 1 FROM project_review_meetings m WHERE m.account_group_id=? AND m.project_id=? AND m.id=? AND m.deleted_at='' AND (?=0 OR m.revision=?))
    AND EXISTS(SELECT 1 FROM feishu_feature_policy f,json_each(f.allowed_user_ids) u,json_each(f.allowed_project_ids) p WHERE f.account_group_id=? AND f.feature='meeting-actions' ${requireEnabled ? 'AND f.enabled=1' : ''} AND u.value=? AND p.value=?)
    AND (?=0 OR NOT EXISTS(SELECT 1 FROM project_meeting_sources n WHERE n.account_group_id=? AND n.project_id=? AND n.meeting_id=? AND n.imported_by=? AND n.document_token=? AND CAST(n.revision AS INTEGER)>?))`,
  bindings: [...grant.bindings, actor.scope.accountGroupId, source.project_id, ...project.bindings, actor.scope.accountGroupId, source.project_id, source.meeting_id, Number(requireEnabled), source.meeting_revision,
    actor.scope.accountGroupId, actor.scope.actorUserId, source.project_id, Number(requireEnabled), actor.scope.accountGroupId, source.project_id, source.meeting_id, actor.scope.actorUserId, source.document_token, Number(source.revision)] };
}
export async function getMeetingSource(db: D1Database, actor: ReviewMeetingActor, input: { projectId: string; sourceId: string }, fetcher: typeof fetch = fetch, requireEnabled = true) {
  const context = await resolveMeetingDocumentActor(db, actor, input.projectId, feishuConfig(), requireEnabled);
  const source = await db.prepare('SELECT * FROM project_meeting_sources WHERE account_group_id=? AND id=? AND project_id=? AND imported_by=?').bind(context.actor.scope.accountGroupId, meetingText(input.sourceId), input.projectId, context.actor.scope.actorUserId).first<MeetingSourceRow>();
  if (!source) throw expectedHttpError('resource_not_found');
  const guard = meetingSourceGuard(context.actor, source, requireEnabled);
  if (!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw expectedHttpError('access_denied');
  const token = await getDocumentAccessToken(db, context.config, context.actor, fetcher);
  const metadata = await documentApi(`docx/v1/documents/${encodeURIComponent(source.document_token)}`, token.accessToken, AbortSignal.timeout(12_000), fetcher);
  if (requireEnabled && String((metadata.document as { revision_id?: unknown } | undefined)?.revision_id) !== source.revision) throw expectedHttpError('state_conflict');
  if (!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw expectedHttpError('access_denied');
  return { ...context, source, snapshot: JSON.parse(source.snapshot_json) as DocumentSnapshot };
}
export async function importMeetingSource(db: D1Database, actor: ReviewMeetingActor,
  input: { projectId: string; meetingId: string; meetingRevision: number; url: string; requestKey: string }, fetcher: typeof fetch = fetch) {
  meetingText(input.requestKey, 128); meetingText(input.meetingId); meetingText(input.url, 2000);
  if (!Number.isSafeInteger(input.meetingRevision) || input.meetingRevision < 1) throw expectedHttpError('invalid_request');
  const context = await resolveMeetingDocumentActor(db, actor, input.projectId), linked = context.actor;
  const meeting = await db.prepare("SELECT revision FROM project_review_meetings WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at=''").bind(linked.scope.accountGroupId, input.projectId, input.meetingId).first<{ revision: number }>();
  if (!meeting) throw expectedHttpError('resource_not_found');
  if (meeting.revision !== input.meetingRevision) throw expectedHttpError('state_conflict');
  const hosts = new Set((getRuntimeEnv('FEISHU_DOCUMENT_ALLOWED_HOSTS') ?? '').split(',').map(host => host.trim()).filter(Boolean));
  const ref = parseMeetingDocumentUrl(input.url, hosts);
  const token = await getDocumentAccessToken(db, context.config, linked, fetcher);
  const snapshot = await readDocumentSnapshot(ref, input.url, token.accessToken, AbortSignal.timeout(30_000), fetcher);
  const grant = await currentDocumentGrant(db, linked);
  if (grant.version !== token.grantVersion) throw expectedHttpError('access_denied');
  const source: MeetingSourceRow = { account_group_id: linked.scope.accountGroupId, id: snapshot.id, project_id: input.projectId, meeting_id: input.meetingId, meeting_revision: input.meetingRevision,
    imported_by: linked.scope.actorUserId, grant_version: grant.version, binding_id: linked.bindingId, binding_updated_at: linked.bindingUpdatedAt,
    document_token: snapshot.documentToken, revision: snapshot.revision, source_hash: snapshot.sourceHash, snapshot_json: JSON.stringify(snapshot), created_at: snapshot.importedAt };
  const guard = meetingSourceGuard(linked, source);
  await runTenantTransaction(db, linked.scope, [db.prepare(`INSERT INTO project_meeting_sources(account_group_id,id,project_id,meeting_id,meeting_revision,imported_by,grant_version,binding_id,binding_updated_at,document_token,revision,source_hash,snapshot_json,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,imported_by,project_id,meeting_id,document_token,revision,source_hash,grant_version,meeting_revision) DO NOTHING`).bind(...Object.values(source))],
  { checks: [tenantTransactionCheck(db, guard.sql, ...guard.bindings)] });
  const saved = await db.prepare('SELECT id FROM project_meeting_sources WHERE account_group_id=? AND imported_by=? AND project_id=? AND meeting_id=? AND document_token=? AND revision=? AND source_hash=? AND grant_version=? AND meeting_revision=?')
    .bind(linked.scope.accountGroupId, linked.scope.actorUserId, input.projectId, input.meetingId, snapshot.documentToken, snapshot.revision, snapshot.sourceHash, grant.version, input.meetingRevision).first<{ id: string }>();
  if (!saved) throw expectedHttpError('state_conflict');
  return { sourceId: saved.id, duplicate: saved.id !== snapshot.id };
}
