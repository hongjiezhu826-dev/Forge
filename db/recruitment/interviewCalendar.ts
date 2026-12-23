import { recruitmentRoleStandard } from './roleStandard';
import { getOrQueueInterviewPreparation } from './interviewPreparationCache';
import { feishuActors } from '../feishuAccess';
import { interviewDirectoryAddresses, interviewDirectoryPrefix, interviewerAliases } from './interviewDirectory';
import type { FeishuPersonId } from '../../lib/server/feishuClient';
import { storedObjectBelongsToGroup } from '../fileCompensations';
import { createFeishuCalendarEvent, patchFeishuCalendarEvent, deleteFeishuCalendarEvent, syncFeishuEventAttendees, secureFeishuCalendar, uploadFeishuDriveFile, FeishuError, feishuEventGone, type FeishuCalendarEvent, type FeishuConfig, type FeishuMutationGuard } from '../../lib/server/feishuClient';
import { assessmentReportInput } from '../../lib/recruitment/assessmentExport';
import { parseHrAssessment } from '../../lib/recruitment/hrAssessment';
import { normalizeInterviewMeetingUrl } from '../../lib/recruitment/interviewMeeting';
import { generateInterviewPreparation, INTERVIEW_PREPARATION_VERSION } from '../../lib/server/interviewPreparation';
import { resolveAccountGroupContext } from '../../app/auth/accountGroupContext';
import { canExecuteApplication, type RecruitmentActor } from './repository/core';
import { DomainError } from '../../lib/server/httpErrors';
import { buildMatchAssessmentHtml } from '../../lib/server/matchAssessmentHtml';
import { env } from "cloudflare:workers";

export type InterviewCalendarIo = {
  createEvent(config: FeishuConfig, calendarId: string, input: FeishuCalendarEvent, beforeMutation?: FeishuMutationGuard): Promise<{ eventId: string }>;
  patchEvent(config: FeishuConfig, calendarId: string, eventId: string, input: FeishuCalendarEvent, beforeMutation?: FeishuMutationGuard): Promise<void>;
  deleteEvent(config: FeishuConfig, calendarId: string, eventId: string, beforeMutation?: FeishuMutationGuard): Promise<void>;
  syncAttendees(config: FeishuConfig, calendarId: string, eventId: string, attendees: Array<string | FeishuPersonId>, beforeMutation?: FeishuMutationGuard): Promise<{ added: number }>;
  secureCalendar?(config: FeishuConfig, calendarId: string): Promise<void>;
  uploadAttachment?(config: FeishuConfig, input: { calendarId: string; name: string; contentType: string; bytes: Uint8Array }, beforeMutation?: FeishuMutationGuard): Promise<{ fileToken: string }>;
  readFile?(objectKey: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  generatePreparation?: typeof generateInterviewPreparation;
};
const defaultReadFile = async (objectKey: string) => {
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  const object = await bucket?.get(objectKey);
  if (!object) return null;
  return { bytes: new Uint8Array(await object.arrayBuffer()), contentType: object.httpMetadata?.contentType || "application/octet-stream" };
};
const defaultIo: InterviewCalendarIo = { createEvent: createFeishuCalendarEvent, patchEvent: patchFeishuCalendarEvent, deleteEvent: deleteFeishuCalendarEvent, syncAttendees: syncFeishuEventAttendees, secureCalendar: secureFeishuCalendar, uploadAttachment: uploadFeishuDriveFile, readFile: defaultReadFile, generatePreparation: generateInterviewPreparation };
export type InterviewCalendarState = 'pending' | 'syncing' | 'synced' | 'unbound' | 'failed' | 'uncertain' | 'cancelled' | 'disabled';
export type InterviewCalendarView = { status: InterviewCalendarState; syncedAt: string; errorCode: string };
type Link = { account_group_id: string; interview_id: string; app_id: string; tenant_key: string; calendar_id: string; event_id: string; idempotency_key: string; state: InterviewCalendarState; source_hash: string; synced_at: string; error_code: string; lease_token: string; lease_until: string; create_started_at: string; updated_at: string };
type Interview = { requisition_id:string; id: string; application_id: string; candidate_id: string; candidate_name: string; title: string; position_title: string; scheduled_at: string; duration_minutes: number; interviewer_usernames: string; version: number; status: string; round_number: number; interview_type: string; rubric_snapshot: string; created_by: string; meeting_url: string; scheduler_user_id: string };
type ResumeFile = { id: string; objectKey: string; fileName: string; contentType: string; size: number };
const activeSource = `SELECT a.requisition_id,i.id,i.application_id,a.candidate_id,c.name AS candidate_name,i.title,r.title AS position_title,i.scheduled_at,i.duration_minutes,i.interviewer_usernames,i.version,i.status,i.round_number,i.interview_type,i.rubric_snapshot,i.created_by,i.meeting_url,i.scheduler_user_id
 FROM recruitment_interviews i JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id
 JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id
 JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
 WHERE i.account_group_id=? AND i.status IN ('scheduled','completed') AND a.deleted_at='' AND c.deleted_at='' AND r.deleted_at=''
 AND a.status<>'deleted'`;
async function latestResume(db: D1Database, group: string, candidateId: string): Promise<ResumeFile | null> {
  const row = await db.prepare("SELECT id,object_key,original_name,content_type,size FROM recruitment_documents WHERE account_group_id=? AND entity_type='candidate' AND entity_id=? AND document_type='resume' AND deleted_at='' ORDER BY updated_at DESC LIMIT 1").bind(group, candidateId).first<{ id: string; object_key: string; original_name: string; content_type: string; size: number }>();
  if (row) return storedObjectBelongsToGroup(group, row.object_key) ? { id: row.id, objectKey: row.object_key, fileName: row.original_name || "候选人简历", contentType: row.content_type || "application/octet-stream", size: Number(row.size) || 0 } : null;
  // A deleted modern resume is deliberate removal, not a missing legacy projection.
  if (await db.prepare("SELECT 1 FROM recruitment_documents WHERE account_group_id=? AND entity_type='candidate' AND entity_id=? AND document_type='resume' LIMIT 1").bind(group, candidateId).first()) return null;
  const legacy = await db.prepare(`SELECT i.object_key,i.file_name,i.content_type,i.file_size FROM recruitment_mail_inbox i
    JOIN recruitment_candidates c ON c.account_group_id=i.account_group_id AND c.legacy_id=i.talent_record_id
    WHERE c.account_group_id=? AND c.id=? AND c.deleted_at='' AND c.legacy_id<>'' AND i.status IN ('approved','merged','deleted')
    ORDER BY i.updated_at DESC,i.id DESC LIMIT 1`).bind(group, candidateId).first<{ object_key: string; file_name: string; content_type: string; file_size: number }>();
  return legacy && storedObjectBelongsToGroup(group, legacy.object_key) ? { id: '', objectKey: legacy.object_key, fileName: legacy.file_name || '候选人简历', contentType: legacy.content_type || 'application/octet-stream', size: Number(legacy.file_size) || 0 } : null;
}
type MatchAssessmentSnapshot = { id: string; completedAt: string; output: Record<string, unknown> };
async function latestMatchAssessment(db: D1Database, group: string, applicationId: string): Promise<MatchAssessmentSnapshot | null> {
  const row = await db.prepare("SELECT id,output_snapshot,completed_at FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND subject_type='application' AND subject_id=? AND analysis_type='application_match' AND status='succeeded' ORDER BY COALESCE(NULLIF(completed_at,''),started_at) DESC LIMIT 1").bind(group, applicationId).first<{ id: string; output_snapshot: string; completed_at: string }>();
  if (!row) return null;
  try { return { id: row.id, completedAt: row.completed_at, output: JSON.parse(row.output_snapshot) as Record<string, unknown> }; } catch { return null; }
}
async function groupActive(db: D1Database, group: string) {
  return Boolean(await db.prepare("SELECT 1 FROM account_groups WHERE id=? AND status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=account_groups.id)").bind(group).first());
}
async function digest(value: unknown) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))));
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function authorizedScheduler(db: D1Database, group: string, row: Interview): Promise<RecruitmentActor | null> {
  const identity = row.scheduler_user_id ? 'id=?' : 'lower(username)=lower(?)';
  const user = await db.prepare(`SELECT id,username,token_version FROM forge_users WHERE ${identity} AND status='active'`)
    .bind(row.scheduler_user_id || row.created_by).first<{ id: string; username: string; token_version: number }>();
  if (!user) return null;
  try {
    const scope = await resolveAccountGroupContext(db, { userId: user.id, username: user.username, tokenVersion: user.token_version }, group);
    if (!scope || scope.effectiveRole === 'visitor') return null;
    const candidate = { userId: user.id, username: user.username, role: scope.effectiveRole, accountGroup: scope };
    return await canExecuteApplication(db, candidate, row.application_id) ? candidate : null;
  } catch (error) {
    if (error instanceof DomainError && [401, 403, 404, 409].includes(error.status)) return null;
    throw error;
  }
}
async function source(db: D1Database, config: FeishuConfig, id: string) {
  if (!await groupActive(db, config.groupId)) return null;
  const row = await db.prepare(activeSource + ' AND i.id=?').bind(config.groupId, id).first<Interview>();
  if (!row) return null;
  let names: string[];
  try { const raw: unknown = JSON.parse(row.interviewer_usernames); names = Array.isArray(raw) ? [...new Set(raw.filter((name): name is string => typeof name === 'string').map(name => name.trim().toLowerCase()).filter(Boolean))] : []; } catch { names = []; }
  const legacyNames = new Set(names.filter(name => !name.startsWith(interviewDirectoryPrefix)));
  const bindings = await feishuActors(db, config.groupId, config);
  const actors = bindings.filter(actor => legacyNames.has(actor.username.toLowerCase())).sort((a, b) => a.id.localeCompare(b.id));
  const directory = (await interviewDirectoryAddresses(db, config, names)).sort((a,b)=>a.ref.localeCompare(b.ref));
  const attendees = [...new Set(actors.map(actor => actor.open_id)), ...directory.map(person=>person.address)];
  const resume = await latestResume(db, config.groupId, row.candidate_id);
  const followup = row.round_number > 1;
  const assessment = followup ? await latestMatchAssessment(db,config.groupId,row.application_id) : null;
  const feedbackRows = followup ? (await db.prepare(`SELECT f.reviewer_username,u.display_name,f.submitted_at,f.evidence_payload FROM recruitment_interview_feedback f
    JOIN recruitment_interviews h ON h.account_group_id=f.account_group_id AND h.id=f.interview_id
    LEFT JOIN forge_users u ON u.username=f.reviewer_username COLLATE NOCASE
    WHERE h.account_group_id=? AND h.application_id=? AND h.round_number<? AND h.status='completed'
    AND f.status='submitted' AND json_valid(f.evidence_payload) AND json_extract(f.evidence_payload,'$.hrAssessment') IS NOT NULL
    AND EXISTS(SELECT 1 FROM json_each(h.interviewer_usernames) WHERE lower(value)=lower(f.reviewer_username))
    AND NOT EXISTS(SELECT 1 FROM recruitment_interview_feedback newer WHERE newer.account_group_id=f.account_group_id AND newer.interview_id=f.interview_id AND lower(newer.reviewer_username)=lower(f.reviewer_username) AND newer.version>f.version)
    ORDER BY h.round_number,f.reviewer_username,f.id`).bind(config.groupId,row.application_id,row.round_number).all<{reviewer_username:string;display_name:string|null;submitted_at:string;evidence_payload:string}>()).results : [];
  const reviewers = await interviewDirectoryAddresses(db,config,feedbackRows.map(feedback=>feedback.reviewer_username));
  const reviewerNames = new Map(reviewers.map(person=>[person.ref,person.displayName]));
  const hrAssessments=feedbackRows.flatMap(feedback=>{try{
    const assessment=parseHrAssessment(JSON.parse(feedback.evidence_payload).hrAssessment);
    const reviewer=reviewerNames.get(feedback.reviewer_username) || feedback.display_name?.trim() || '初面面试官';
    return assessment ? [{reviewer,submittedAt:feedback.submitted_at,assessment}] : [];
  }catch{return[];}});
  const { requisition_id: requisitionId, meeting_url: rawMeetingUrl, scheduler_user_id: schedulerId, ...legacyRow } = row;
  const authorized = followup || schedulerId ? await authorizedScheduler(db,config.groupId,row) : null;
  const actor = followup ? authorized : null;
  const missingInterviewers = !names.length || names.length > actors.length + directory.length;
  let bindingError = missingInterviewers ? 'INTERVIEWERS_UNBOUND' : '';
  let schedulerInvitation = '';
  if (schedulerId && authorized) {
    const binding = bindings.find(person => person.id === schedulerId);
    const alreadyInvited = binding && attendees.includes(binding.open_id);
    if (!alreadyInvited) {
      const aliases = directory.length ? await interviewerAliases(db,config.groupId,schedulerId) : [];
      if (!directory.some(person => aliases.includes(person.ref))) {
        if (binding) {
          schedulerInvitation = binding.open_id;
          attendees.push(schedulerInvitation);
        } else {
          bindingError = missingInterviewers ? 'INTERVIEWERS_AND_SCHEDULER_UNBOUND' : 'SCHEDULER_UNBOUND';
        }
      }
    }
  }
  const roleStandard=actor ? await recruitmentRoleStandard(db,config.groupId,requisitionId) : null;
  const meetingUrl = normalizeInterviewMeetingUrl(rawMeetingUrl) || '';
  // Empty optional links retain the payload-v4 identity of already synced events.
  const hashRow = meetingUrl ? { ...legacyRow, meeting_url: meetingUrl } : legacyRow;
  // Leave pre-migration event hashes intact. A new scheduler's changed invitation or binding state is re-synced.
  return { row, roleStandard, meetingUrl, attendees, bindingError, resume, assessment,followup,hrAssessments,actor, hash: await digest({ payloadVersion: 4, attachmentVersion: INTERVIEW_PREPARATION_VERSION, row: hashRow, actors, resume, assessment,hrAssessments,actor, ...(roleStandard ? {roleStandard} : {}), ...(directory.length ? {directory}: {}), ...(schedulerId ? {schedulerId,schedulerInvitation,bindingError} : {}) }) };
}
function attachmentFailureCode(kind: 'RESUME' | 'ASSESSMENT', error: unknown): string {
  // Never persist response messages, file names, token values, or arbitrary exception text.
  const safe = error instanceof FeishuError && /^(?:API_\d{1,12}|HTTP_\d{3}|NETWORK|FILE_SIZE_INVALID|FILE_TOKEN_MISSING)$/.test(error.code) ? error.code : 'FAILED';
  return `ATTACHMENT_${kind}_${safe}`;
}
/** Files are attached natively; missing analysis leaves a recoverable attachment error. */
async function eventAttachments(db:D1Database,config: FeishuConfig, calendarId: string, io: InterviewCalendarIo, current: NonNullable<Awaited<ReturnType<typeof source>>>, guard: FeishuMutationGuard): Promise<{ tokens: string[]; failed: boolean; errorCode?: string }> {
  if (!io.uploadAttachment) return { tokens: [], failed: false };
  const tokens: string[] = [];
  let errorCode = '';
  let failed = Boolean(current.resume && (current.resume.size <= 0 || current.resume.size > 20 * 1024 * 1024 || !io.readFile));
  if (failed) errorCode = 'ATTACHMENT_RESUME_UNAVAILABLE';
  if (current.resume && current.resume.size > 0 && current.resume.size <= 20 * 1024 * 1024 && io.readFile) {
    try {
      const file = await io.readFile(current.resume.objectKey);
      if (file) {
        await guard();
        tokens.push((await io.uploadAttachment(config, { calendarId, name: current.resume.fileName, contentType: file.contentType || current.resume.contentType, bytes: file.bytes }, guard)).fileToken);
      }
      else { failed = true; errorCode = 'ATTACHMENT_RESUME_NOT_FOUND'; }
    } catch (error) { if (error instanceof FeishuError && error.code === 'SOURCE_CHANGED') throw error; failed = true; errorCode = attachmentFailureCode('RESUME', error); }
  }
  if(!current.followup)return {tokens,failed,errorCode};
  if(!current.assessment || !current.actor || !io.generatePreparation)return {tokens,failed:true,errorCode:errorCode || (!current.assessment ? 'ATTACHMENT_ASSESSMENT_MISSING' : 'ATTACHMENT_PREPARATION_UNAVAILABLE')};
  try {
    await guard();
    const matchHtml=buildMatchAssessmentHtml(assessmentReportInput(current.assessment.output,{candidateName:current.row.candidate_name || '候选人',positionTitle:current.row.position_title,interviewTitle:'岗位匹配',generatedAt:current.assessment.completedAt}));
    const input={candidateName:current.row.candidate_name || '候选人',positionTitle:current.row.position_title,interviewTitle:current.row.title,generatedAt:new Date().toISOString(),scorecard:current.row.rubric_snapshot,...(current.roleStandard ? {roleStandard:current.roleStandard} : {}),matchHtml,hrAssessments:current.hrAssessments};
    const html=io.generatePreparation===generateInterviewPreparation ? await getOrQueueInterviewPreparation(db,config.groupId,current.row.id,current.hash,input,current.actor,async()=>{const fresh=await source(db,config,current.row.id);return Boolean(fresh?.actor && fresh.hash===current.hash);}) : await io.generatePreparation(input,current.actor,undefined,guard);
    if(!html)return {tokens,failed:true,errorCode:errorCode || 'ATTACHMENT_PREPARATION_PENDING'};
    await guard();
    tokens.push((await io.uploadAttachment(config,{calendarId,name:'后续面试分析.html',contentType:'text/html;charset=utf-8',bytes:new TextEncoder().encode(html)},guard)).fileToken);
  }catch(error){if(error instanceof FeishuError && error.code==='SOURCE_CHANGED')throw error;failed=true;errorCode ||= attachmentFailureCode('ASSESSMENT',error);}
  return { tokens, failed, errorCode };
}
function eventPayload(config: FeishuConfig, current: NonNullable<Awaited<ReturnType<typeof source>>>, key: string, attachments?: string[]): FeishuCalendarEvent {
  const { row } = current;
  const start = Math.floor(Date.parse(row.scheduled_at) / 1000);
  if (!Number.isFinite(start) || !Number.isInteger(row.duration_minutes) || row.duration_minutes < 5 || row.duration_minutes > 1440) throw new FeishuError('INTERVIEW_TIME_INVALID');
  const details=[`候选人介绍：${config.origin}/recruitment?view=talents&candidateId=${encodeURIComponent(row.candidate_id)}`];
  if (current.meetingUrl) details.push(`线上会议链接：${current.meetingUrl}`);
  return { summary: `[招聘面试] ${row.candidate_name || '候选人待确认'} · ${row.position_title} · ${row.title}`, description: details.join('\n'),
    date: row.scheduled_at.slice(0, 10), startTimestamp: String(start), endTimestamp: String(start + row.duration_minutes * 60), idempotencyKey: key, ...(attachments !== undefined ? { attachments } : {}) };
}
async function update(db: D1Database, row: Link, values: Record<string, string>, lease?: string, now = '') {
  const entries = Object.entries(values);
  return db.prepare(`UPDATE recruitment_interview_calendar SET ${entries.map(([key]) => key + '=?').join(',')} WHERE account_group_id=? AND interview_id=?${lease ? ' AND lease_token=? AND lease_until>?' : ''} RETURNING interview_id`)
    .bind(...entries.map(([, value]) => value), row.account_group_id, row.interview_id, ...(lease ? [lease, now] : [])).first();
}
/** The durable row survives interview deletion so its remote event can still be removed. */
export async function syncFeishuRecruitmentInterviews(db: D1Database, config: FeishuConfig | null, enabled: boolean, io: InterviewCalendarIo = defaultIo, clock = new Date()) {
  const result = { created: 0, updated: 0, removed: 0, failed: 0, invited: 0, attached: 0 };
  if (!config || !enabled || !await groupActive(db, config.groupId)) return result;
  const started = Date.now(), now = () => new Date(clock.getTime() + Date.now() - started).toISOString();
  const calendar = await db.prepare('SELECT calendar_id FROM feishu_calendar WHERE account_group_id=?').bind(config.groupId).first<{ calendar_id: string }>();
  // The existing calendar job owns creation and private ACL enforcement.
  const candidates = (await db.prepare(activeSource + ' AND i.scheduled_at>=? AND i.scheduled_at<=? ORDER BY i.scheduled_at')
    .bind(config.groupId, new Date(clock.getTime() - 86400000).toISOString(), new Date(clock.getTime() + 60 * 86400000).toISOString()).all<Interview>()).results;
  for (const candidate of candidates) await db.prepare(`INSERT INTO recruitment_interview_calendar(account_group_id,interview_id,app_id,tenant_key,idempotency_key,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(account_group_id,interview_id) DO NOTHING`).bind(config.groupId, candidate.id, config.appId, config.tenantKey, crypto.randomUUID(), now(), '').run();
  const links = (await db.prepare("SELECT * FROM recruitment_interview_calendar WHERE account_group_id=? AND state<>'cancelled' ORDER BY updated_at,interview_id LIMIT 20").bind(config.groupId).all<Link>()).results;
  const secured = new Set<string>();
  for (const snapshot of links) {
    // Leave time for other cron jobs and recover the remaining rows on the next tick.
    if (Date.now() - started > 45000) break;
    if (!await groupActive(db, config.groupId)) break;
    if (snapshot.lease_until > now()) continue;
    const lease = crypto.randomUUID(), time = now();
    const row = await db.prepare("UPDATE recruitment_interview_calendar SET lease_token=?,lease_until=? WHERE account_group_id=? AND interview_id=? AND (lease_until='' OR lease_until<=?) RETURNING *")
      .bind(lease, new Date(Date.parse(time) + 120000).toISOString(), config.groupId, snapshot.interview_id, time).first<Link>();
    if (!row) continue;
    const owned = async () => await groupActive(db, config.groupId) && Boolean(await db.prepare('SELECT 1 FROM recruitment_interview_calendar WHERE account_group_id=? AND interview_id=? AND lease_token=? AND lease_until>?').bind(config.groupId, row.interview_id, lease, now()).first());
    const settle = (state: InterviewCalendarState, code = '', extra: Record<string, string> = {}) => update(db, row, { state, error_code: code, lease_token: '', lease_until: '', updated_at: now(), ...extra }, lease, now());
    let creating = false;
    let attachmentFailed = false;
    let attachmentErrorCode = '';
    try {
      if (row.app_id !== config.appId || row.tenant_key !== config.tenantKey) { await settle('failed', 'CONFIG_CHANGED'); continue; }
      if (!row.event_id && (row.state === 'uncertain' || row.create_started_at)) { await settle('uncertain', row.error_code || 'CREATE_RESULT_UNKNOWN'); continue; }
      const current = await source(db, config, row.interview_id);
      if (!current) {
        if (row.event_id && await owned()) {
          try { await io.deleteEvent(config, row.calendar_id, row.event_id, async () => { if (!await owned() || await source(db, config, row.interview_id)) throw new FeishuError('SOURCE_CHANGED'); }); } catch (error) { if (!feishuEventGone(error)) throw error; }
          result.removed++;
        }
        await settle('cancelled', '', { event_id: '' }); continue;
      }
      const calendarId = row.calendar_id || calendar?.calendar_id || '';
      if (!calendarId) { await settle('failed', 'CALENDAR_UNAVAILABLE'); continue; }
      if (!current.attendees.length && !row.event_id) { await settle('unbound', current.bindingError); continue; }
      if (!secured.has(calendarId)) { await io.secureCalendar?.(config, calendarId); secured.add(calendarId); }
      const guard = async () => { const fresh = await source(db, config, row.interview_id); if (!await owned() || !fresh || fresh.hash !== current.hash) throw new FeishuError('SOURCE_CHANGED'); };
      if (!await owned()) continue;
      const updatingExistingEvent = Boolean(row.event_id) && row.source_hash !== current.hash;
      if (!row.event_id) {
        const fresh = await source(db, config, row.interview_id);
        if (!fresh || fresh.hash !== current.hash) { await settle('pending', 'SOURCE_CHANGED'); continue; }
        if (!await update(db, row, { state: 'syncing', create_started_at: now(), calendar_id: calendarId }, lease, now())) continue;
        creating = true;
        // Upload the resume only when an event is actually about to be created or patched.
        const attachments = await eventAttachments(db,config, calendarId, io, current, guard);
        attachmentFailed = attachments.failed;
        attachmentErrorCode = attachments.errorCode || '';
        const payload = eventPayload(config, current, row.idempotency_key, attachments.tokens.length ? attachments.tokens : undefined);
        const event = await io.createEvent(config, calendarId, payload, guard);
        // Persist identity even if the lease/source changed while the network request was in flight.
        await db.prepare("UPDATE recruitment_interview_calendar SET event_id=? WHERE account_group_id=? AND interview_id=? AND idempotency_key=? AND event_id='' RETURNING interview_id")
          .bind(event.eventId, config.groupId, row.interview_id, row.idempotency_key).first();
        row.event_id = event.eventId; row.calendar_id = calendarId; creating = false; result.created++;
        result.attached += payload.attachments?.length ?? 0;
      } else if (updatingExistingEvent) {
        const fresh = await source(db, config, row.interview_id);
        if (!fresh || fresh.hash !== current.hash || !await owned()) { await settle('pending', 'SOURCE_CHANGED'); continue; }
        // Revoke former interviewers before replacing candidate details or attachments.
        result.invited += (await io.syncAttendees(config, calendarId, row.event_id, fresh.attendees, guard)).added;
        const attachments = await eventAttachments(db,config, calendarId, io, current, guard);
        attachmentFailed = attachments.failed;
        attachmentErrorCode = attachments.errorCode || '';
        // A partial replacement would remove attachments already available to interviewers.
        const payload = eventPayload(config, current, row.idempotency_key, attachmentFailed ? undefined : attachments.tokens);
        await io.patchEvent(config, calendarId, row.event_id, payload, guard); result.updated++;
        result.attached += payload.attachments?.length ?? 0;
      }
      const latest = await source(db, config, row.interview_id);
      if (!await owned()) continue;
      if (!latest || latest.hash !== current.hash) {
        // Never deliver invitations based on a stale binding or cancelled source.
        await settle('pending', 'SOURCE_CHANGED'); continue;
      }
      if (!updatingExistingEvent) {
        result.invited += (await io.syncAttendees(config, calendarId, row.event_id, latest.attendees, guard)).added;
      }
      const finalSource = await source(db, config, row.interview_id);
      if (!finalSource || finalSource.hash !== latest.hash) { await settle('pending', 'SOURCE_CHANGED'); continue; }
      if (attachmentFailed) {
        // Keep the event and its invitations, but leave the source hash unacknowledged
        // so the next tick retries the missing attachment instead of claiming success.
        await settle('pending', attachmentErrorCode || 'ATTACHMENT_SYNC_FAILED', { calendar_id: calendarId }); continue;
      }
      await settle(latest.bindingError ? 'unbound' : 'synced', latest.bindingError, { source_hash: latest.hash, synced_at: now(), calendar_id: calendarId });
    } catch (error) {
      const code = error instanceof FeishuError ? error.code : 'CALENDAR_SYNC_FAILED';
      // A transport error or server error can arrive after creation; never issue another create blindly.
      const definiteRejection = error instanceof FeishuError && (error.code === 'SOURCE_CHANGED' || /^HTTP_4\d\d$/.test(error.code) || (error.code.startsWith('API_') && !error.retryable));
      const uncertain = creating && !definiteRejection;
      await settle(code === 'SOURCE_CHANGED' ? 'pending' : uncertain ? 'uncertain' : 'failed', code, !uncertain && creating ? { create_started_at: '' } : {});
      result.failed++;
    }
  }
  return result;
}

/** Only call with interview IDs already authorized by the recruitment workspace. */
export async function readInterviewCalendarStates(db: D1Database, group: string, ids: string[], config: FeishuConfig | null, enabled: boolean): Promise<Map<string, InterviewCalendarView>> {
  const visible = new Set(ids);
  const rows = (await db.prepare('SELECT interview_id,state,synced_at,error_code,lease_until FROM recruitment_interview_calendar WHERE account_group_id=?').bind(group).all<Pick<Link, 'interview_id' | 'state' | 'synced_at' | 'error_code' | 'lease_until'>>()).results;
  const result = new Map<string, InterviewCalendarView>(ids.map(id => [id, { status: enabled && config?.groupId === group ? 'pending' : 'disabled', syncedAt: '', errorCode: '' }]));
  for (const row of rows) if (visible.has(row.interview_id)) result.set(row.interview_id, { status: enabled && config?.groupId === group ? row.state : 'disabled', syncedAt: row.synced_at, errorCode: row.error_code });
  return result;
}
