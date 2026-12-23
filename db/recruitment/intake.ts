import type { TenantScope } from '../accountGroupTypes';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { createIntakeToken, hashIntakeToken } from '../../lib/recruitmentIntake/token';
import { CandidateIntakeValidationError, FIRST_APPLICATION_VERSION, INTAKE_TEMPLATE_VERSION, validateCandidateIntake, validateFirstApplication } from '../../lib/recruitmentIntake/schema';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { inspectFile, normalizeFilename } from '../../lib/server/filePolicy';
import { tenantObjectKey } from '../tenantScope';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { prepareTenantFileCompensationUpsert, tenantObjectKeyReferenceCheck } from '../fileCompensations';
import { withEnterpriseFileIo } from '../accountGroupDeletion/fileIo';
import { hasRecruitmentWorkbenchAccessWithDb } from './policy';
import { prepareDirectPositionBridge, noActivePositionApplication } from './directPosition';
import { matchIntakeIdentity, normalizeIntakePositionTitle } from './intakeIdentity';
import { backfillCandidateIdentityKeys, readIntakeIdentityMatches, refreshCandidateIdentityKeys } from './candidateIdentityKeys';
import { buildCandidateWorkExperienceStatements } from './candidateWorkExperiences';
import { prepareIntakeCandidateReference } from './intakeCandidateReference';

const DOMAIN = 'recruitment-intake';
export const MAX_INTAKE_RESUME_BYTES = 10 * 1024 * 1024;
export const MAX_INTAKE_PHOTO_BYTES = 5 * 1024 * 1024;
type IntakeAttachment = { name: string; bytes: Uint8Array };
type IntakeSubmission = { token: unknown; payload: unknown; resume?: IntakeAttachment; photo?: IntakeAttachment };
export type IntakeInvitation = { positionTitle?: string; positionId?: string; templateVersion?: string; sourceCandidateId?: string };
type Invite = { account_group_id: string; id: string; token_hash: string; issuer_scope_json: string;
  position_title: string; position_id: string; position_version: number; expires_at: string; revoked_at: string; submitted_at: string;
  candidate_id: string; template_version: string; source_candidate_id: string };
function actor(scope: TenantScope) { return {userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope}; }

async function requireIssuer(db: D1Database, scope: TenantScope): Promise<TenantScope> {
  const current = await revalidateTenantScope(db, scope);
  if (!await hasRecruitmentWorkbenchAccessWithDb(db, current)) throw expectedHttpError('access_denied');
  if (await db.prepare('SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?').bind(current.accountGroupId).first()) throw expectedHttpError('access_denied');
  return current;
}
async function readInvite(db: D1Database, token: unknown, now: Date) {
  const hash = await hashIntakeToken(token);
  const row = await db.prepare("SELECT * FROM recruitment_intake_invites WHERE token_hash=? AND revoked_at='' AND expires_at>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=recruitment_intake_invites.account_group_id)")
    .bind(hash, now.toISOString()).first<Invite>();
  if (!row) throw expectedHttpError('resource_not_found');
  let scope: TenantScope;
  try {
    const saved = JSON.parse(row.issuer_scope_json) as TenantScope;
    if (saved.accountGroupId !== row.account_group_id) throw expectedHttpError('resource_not_found');
    scope = await requireIssuer(db, saved);
  } catch { throw expectedHttpError('resource_not_found'); }
  return { row, scope };
}
function inviteCheck(db: D1Database, row: Invite, now: string) {
  return tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM recruitment_intake_invites WHERE account_group_id=? AND id=? AND token_hash=? AND issuer_scope_json=? AND template_version=? AND source_candidate_id=? AND position_id=? AND position_title=? AND submitted_at='' AND revoked_at='' AND expires_at>?)",
    row.account_group_id, row.id, row.token_hash, row.issuer_scope_json, row.template_version, row.source_candidate_id, row.position_id, row.position_title, now);
}
function audit(db: D1Database, scope: TenantScope, action: string, entityType: string, entityId: string, time: string) {
  return db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,?,?,'{}','{}','{}',?)")
    .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, action, entityType, entityId, time);
}
export async function createIntakeInvite(db: D1Database, scope: TenantScope, input: IntakeInvitation, now = new Date()): Promise<{ token: string; expiresAt: string }> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['positionTitle','positionId','templateVersion','sourceCandidateId'].includes(key))
    || input.templateVersion !== undefined && ![FIRST_APPLICATION_VERSION, INTAKE_TEMPLATE_VERSION].includes(input.templateVersion)
    || input.templateVersion === FIRST_APPLICATION_VERSION && !input.positionId
    || input.sourceCandidateId !== undefined && (!input.templateVersion || typeof input.sourceCandidateId !== 'string' || !input.sourceCandidateId.trim() || input.sourceCandidateId.length > 100)
    || input.positionId !== undefined && (typeof input.positionId !== 'string' || !input.positionId || input.positionId.length > 100)
    || input.positionTitle !== undefined && (typeof input.positionTitle !== 'string' || input.positionTitle.length > 160 || /[\u0000-\u001f\u007f]/.test(input.positionTitle))) throw expectedHttpError('invalid_request');
  const authorization = await recruitmentAuthorizationSnapshot(db, scope);
  await requireIssuer(db, scope);
  const source = input.sourceCandidateId ? await prepareIntakeCandidateReference(db,scope,input.sourceCandidateId) : null;
  const bridge = input.positionId ? await prepareDirectPositionBridge(db, actor(scope), input.positionId) : null;
  const token = createIntakeToken(), hash = await hashIntakeToken(token), id = crypto.randomUUID();
  const createdAt = now.toISOString(), expiresAt = new Date(now.getTime() + 7 * 86400000).toISOString();
  await runTenantTransaction(db, scope, [
    db.prepare('INSERT INTO recruitment_intake_invites(account_group_id,id,token_hash,issuer_scope_json,position_title,position_id,position_version,template_version,source_candidate_id,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .bind(scope.accountGroupId, id, hash, JSON.stringify(scope), bridge?.position.title ?? input.positionTitle?.trim() ?? '', input.positionId ?? '', bridge?.position.version ?? 0, input.templateVersion ?? '', source?.candidate.id ?? '', expiresAt, createdAt),
    audit(db, scope, 'create_intake_invite', 'intake-invite', id, createdAt),
  ], { requiredChanges: [0, 1], checks: [recruitmentAuthorizationCheck(db, scope, authorization), ...(bridge?.checks ?? []), ...(source?.checks ?? [])] });
  return { token, expiresAt };
}
export async function viewIntakeInvite(db: D1Database, token: unknown, now = new Date()) {
  const { row, scope } = await readInvite(db, token, now);
  const source = row.source_candidate_id && !row.submitted_at ? await prepareIntakeCandidateReference(db,scope,row.source_candidate_id) : null;
  return { companyName: scope.accountGroupName, positionTitle: row.position_title, positionBound: Boolean(row.position_id), expiresAt: row.expires_at,
    ...(row.template_version ? { templateVersion:row.template_version, submitted:Boolean(row.submitted_at) } : {}),
    ...(source ? {prefill:source.prefill,canReuseCandidate:row.template_version === FIRST_APPLICATION_VERSION} : {}) };
}
export async function submitCandidateIntake(db: D1Database, bucket: R2Bucket, input: IntakeSubmission, now = new Date()): Promise<{ submitted: true }> {
  return submitCandidateIntakeAttempt(db,bucket,input,now,0);
}
async function submitCandidateIntakeAttempt(db: D1Database, bucket: R2Bucket, input: IntakeSubmission, now: Date, attempt: number): Promise<{ submitted: true }> {
  const { row, scope } = await readInvite(db, input.token, now);
  if (row.submitted_at) return { submitted: true };
  const short = row.template_version === FIRST_APPLICATION_VERSION;
  if (row.template_version && (!input.payload || typeof input.payload !== 'object' || !('templateVersion' in input.payload) || input.payload.templateVersion !== row.template_version)) {
    throw new CandidateIntakeValidationError('templateVersion','资料版本与邀请不符，请重新打开邀请链接。');
  }
  const payload = short ? validateFirstApplication(input.payload) : validateCandidateIntake(input.payload);
  const source = row.source_candidate_id ? await prepareIntakeCandidateReference(db,scope,row.source_candidate_id) : null;
  if (!input.resume && !(short && source)) throw new CandidateIntakeValidationError('resume','请上传简历。');
  if (short && input.photo) throw expectedHttpError('invalid_request');
  if (short && source && payload.name.normalize('NFKC').trim() !== source.prefill.name.normalize('NFKC').trim()) {
    throw new CandidateIntakeValidationError('name','请核对原档姓名，或联系经办人更换投递邀请。');
  }
  if (row.position_id && payload.positionTitle.trim() !== row.position_title.trim()) throw expectedHttpError('state_conflict');
  const targetedPosition = row.position_id ? await db.prepare("SELECT status FROM recruitment_positions WHERE account_group_id=? AND id=? AND deleted_at=''").bind(scope.accountGroupId,row.position_id).first<{status:string}>() : null;
  let bridge = targetedPosition?.status === 'active' ? await prepareDirectPositionBridge(db, actor(scope), row.position_id) : null;
  if (bridge && bridge.position.title.trim() !== row.position_title.trim()) throw expectedHttpError('state_conflict');
  // Validate every file before creating storage claims or writing any object.
  const sources: Array<{type: 'resume' | 'photo'; file: IntakeAttachment; max: number}> = [];
  if (input.resume) sources.push({type: 'resume', file: input.resume, max: MAX_INTAKE_RESUME_BYTES});
  if (input.photo !== undefined) sources.push({type: 'photo', file: input.photo, max: MAX_INTAKE_PHOTO_BYTES});
  const attachments = sources.map(({type, file, max}) => {
    if (!file || typeof file.name !== 'string' || !(file.bytes instanceof Uint8Array) || !file.bytes.length) throw expectedHttpError('invalid_request');
    if (file.bytes.length > max) throw expectedHttpError('payload_too_large');
    const bytes = Uint8Array.from(file.bytes), filename = normalizeFilename(file.name);
    const inspection = inspectFile({filename, bytes, size: bytes.length, profile: type === 'photo' ? 'avatar' : 'resume'});
    if (!(type === 'photo' ? ['png', 'jpg', 'jpeg'] : ['pdf', 'doc', 'docx']).includes(inspection.extension)) throw expectedHttpError('invalid_request');
    const id = crypto.randomUUID();
    return {type, id, bytes, filename, inspection, key: tenantObjectKey(scope, `recruitment-os/intake/${row.id}/${id}.${inspection.extension}`), ioId: null as string | null};
  });
  const authorization = await recruitmentAuthorizationSnapshot(db, scope);
  const resumeHash = input.resume ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(input.resume.bytes))), b => b.toString(16).padStart(2,'0')).join('') : '';
  const identity = {...payload, resumeSha256: resumeHash};
  if (!source) await backfillCandidateIdentityKeys(db, scope, now.toISOString());
  const related = source ? null : await readIntakeIdentityMatches(db, scope.accountGroupId, identity);
  const candidates = source ? [source.candidate] : related!.candidates;
  const result = source ? {kind:'match' as const,candidateId:source.candidate.id} : matchIntakeIdentity(identity, candidates);
  const matched = result.kind === 'match' ? candidates.find(candidate => candidate.id === result.candidateId) : undefined;
  const candidateId = matched?.id ?? crypto.randomUUID(), time = now.toISOString();
  let positionSnapshot: {count:number;versions:number;keys:string} | null = null;
  if (!bridge && !row.position_id && payload.positionTitle.trim()) {
    const positions = (await db.prepare("SELECT id,title,version FROM recruitment_positions WHERE account_group_id=? AND status='active' AND deleted_at='' ORDER BY id").bind(scope.accountGroupId).all<{id:string;title:string;version:number}>()).results;
    positionSnapshot = {count:positions.length,versions:positions.reduce((n,p)=>n+p.version,0),keys:JSON.stringify(positions.map(p=>`${p.id}:${p.version}`))};
    const eligible = positions.filter(p => normalizeIntakePositionTitle(p.title) === normalizeIntakePositionTitle(payload.positionTitle));
    const authorized: Array<Awaited<ReturnType<typeof prepareDirectPositionBridge>>> = [];
    for (const position of eligible) {
      try { authorized.push(await prepareDirectPositionBridge(db, actor(scope), position.id)); }
      catch (error) { if (!(error && typeof error === 'object' && 'code' in error && ['ACCESS_DENIED','STATE_CONFLICT','RESOURCE_NOT_FOUND'].includes(String(error.code)))) throw error; }
    }
    if (authorized.length === 1) bridge = authorized[0];
  }
  if (result.kind === 'review') bridge = null;
  let existingApplication = false;
  if (bridge && matched) {
    const existing = await db.prepare("SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? LIMIT 1").bind(scope.accountGroupId,candidateId,bridge.position.id).first();
    if (existing) { existingApplication = true; bridge = null; }
  }
  const applicationId = crypto.randomUUID();
  const uploads = await Promise.all(attachments.map(async attachment => ({...attachment,
    claim: await prepareTenantFileCompensationUpsert(db, scope, {kind: 'post-registration-failure', objectKey: attachment.key, domain: DOMAIN, recordId: attachment.id, reasonCode: 'intake_upload_pending'}),
  })));
  try {
    await runTenantTransaction(db, scope, uploads.map(upload => upload.claim.statement), {
      requiredChanges: uploads.map((_, index) => index),
      checks: [inviteCheck(db, row, time), recruitmentAuthorizationCheck(db, scope, authorization), ...(source?.checks ?? [])],
    });
    for (const upload of uploads) {
      await withEnterpriseFileIo(db, scope, upload.key, async () => {
        const io = await db.prepare("SELECT id FROM account_group_file_io WHERE target_group_id=? AND actor_user_id=? AND object_key=? AND operation='put' AND state='active'")
          .bind(scope.accountGroupId, scope.actorUserId, upload.key).first<{id: string}>();
        if (!io) throw expectedHttpError('state_conflict');
        upload.ioId = io.id;
        await requireIssuer(db, scope);
        return bucket.put(upload.key, upload.bytes, {
          httpMetadata: {contentType: upload.inspection.contentType},
          customMetadata: {originalName: upload.filename, accountGroupId: scope.accountGroupId, entityType: 'candidate', entityId: candidateId, source: 'external_registration'},
        });
      });
    }
    await requireIssuer(db, scope);
    const commitTime = new Date(Math.max(now.getTime(), Date.now())).toISOString();
    const photo = uploads.find(upload => upload.type === 'photo');
    const externalRegistration = {...payload, ...(photo ? {photoDocumentId: photo.id, photoOriginalName: photo.filename, photoContentType: photo.inspection.contentType, photoSize: photo.bytes.length} : {})};
    let oldProfile: Record<string, unknown> = {};
    if (matched) { try { oldProfile = JSON.parse(matched.profile_payload || '{}'); } catch { oldProfile = {}; } }
    const history = Array.isArray(oldProfile.externalRegistrationHistory) ? oldProfile.externalRegistrationHistory : [];
    const tasks = Array.isArray(oldProfile.intakePositionTasks) ? oldProfile.intakePositionTasks : [];
    const unresolvedPosition = matched && !bridge && !existingApplication && payload.positionTitle.trim();
    const positionTask = unresolvedPosition ? {
      sourceCandidateId: `invite:${row.id}`,
      positionTitle: payload.positionTitle,
      ...(row.position_id ? {requestedPositionId: row.position_id} : {}),
      status: 'pending',
    } : null;
    const additions = oldProfile.externalRegistration
      ? {externalRegistrationHistory: [...history, {inviteId:row.id, submittedAt:time, registration:externalRegistration}]}
      : {externalRegistration, externalRegistrationSubmittedAt:time};
    const intakeReview = result.kind === 'review' ? {status:'pending_review', ...(row.position_id ? {positionId:row.position_id} : {})}
      : bridge ? {status:'linked', positionStatus:'linked', positionId:bridge.position.id}
      : row.position_id ? {positionId:row.position_id} : null;
    const profile = JSON.stringify(matched
      ? {...oldProfile, ...additions, ...(positionTask ? {intakePositionTasks:[...tasks, positionTask]} : {})}
      : {...additions, libraryEntrySource:'external_registration', source:short ? '首次投递' : '外部登记', ...(intakeReview ? {intakeReview} : {})});
    const statements = [
      db.prepare("UPDATE recruitment_intake_invites SET submitted_at=?,candidate_id=? WHERE account_group_id=? AND id=? AND token_hash=? AND submitted_at='' AND revoked_at='' AND expires_at>?")
        .bind(time, candidateId, scope.accountGroupId, row.id, row.token_hash, commitTime),
      ...(matched ? [db.prepare("UPDATE recruitment_candidates SET profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''").bind(profile,time,scope.accountGroupId,candidateId,matched.version)] : [db.prepare("INSERT INTO recruitment_candidates(account_group_id,id,owner_username,name,email,phone,current_title,experience_years,education,location,summary,profile_payload,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,NULL,?,?,?,?,?,?,?)")
        .bind(scope.accountGroupId, candidateId, scope.actorUsername, payload.name, payload.email, payload.phone, '', 'education' in payload ? payload.education : '',
          'currentAddress' in payload ? payload.currentAddress : '', 'personalStatement' in payload ? payload.personalStatement : '', profile, result.kind === 'review' ? 'pending_review' : 'active', time, time)]),
      ...(bridge ? [...bridge.statements,
        db.prepare("INSERT INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at) VALUES(?,?,'',?,?,'screening','active','external_registration',?,1,'',?,?,?)")
          .bind(scope.accountGroupId, applicationId, candidateId, bridge.requisitionId, scope.actorUsername, scope.actorUsername, time, time),
        db.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?,?,?,'','screening',?,'',?,'',?)")
          .bind(scope.accountGroupId, crypto.randomUUID(), applicationId, short ? '候选人首次投递' : '候选人外部登记', scope.actorUsername, time),
      ] : []),
      ...uploads.map(upload => db.prepare("INSERT INTO recruitment_documents(account_group_id,id,entity_type,entity_id,document_type,object_key,original_name,content_type,size,uploaded_by,created_at,updated_at,sha256) VALUES(?,?,'candidate',?,?,?,?,?,?,?,?,?,?)")
        .bind(scope.accountGroupId, upload.id, candidateId, upload.type, upload.key, upload.filename, upload.inspection.contentType, upload.bytes.length, scope.actorUsername, time, time, upload.type === 'resume' ? resumeHash : '')),
      audit(db, scope, 'external_registration', 'candidate', candidateId, time),
      ...uploads.map(upload => db.prepare("UPDATE file_storage_compensations SET status='resolved',reason_code='object_retained_by_reference',resolved_at=?,updated_at=? WHERE account_group_id=? AND id=? AND object_key=? AND record_id=? AND domain=? AND kind='post-registration-failure'")
        .bind(time, time, scope.accountGroupId, upload.claim.id, upload.key, upload.id, DOMAIN)),
    ];
    const identityWrites = await refreshCandidateIdentityKeys(db, scope.accountGroupId, {
      id: candidateId, name: matched?.name ?? payload.name, email: matched?.email ?? payload.email,
      phone: matched?.phone ?? payload.phone, profile_payload: profile,
    }, time);
    const experienceWrites = buildCandidateWorkExperienceStatements(db, scope.accountGroupId, {
      candidateId, sourceKind: 'intake', profile: JSON.parse(profile), updatedAt: time,
    });
    await runTenantTransaction(db, scope, [...statements, ...identityWrites, ...experienceWrites], {requiredChanges: statements.map((_, index) => index).filter(index => !bridge || index < 2 || index > 4), checks: [
      recruitmentAuthorizationCheck(db, scope, authorization), inviteCheck(db, row, commitTime), ...(source?.checks ?? []),
      ...(bridge ? [...bridge.checks, noActivePositionApplication(db,scope.accountGroupId,bridge.position.id,candidateId), tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=?)",scope.accountGroupId,candidateId,bridge.position.id)] : []),
      ...(positionSnapshot ? [tenantTransactionCheck(db,"(SELECT COALESCE(json_group_array(id || ':' || version),'[]') FROM (SELECT id,version FROM recruitment_positions WHERE account_group_id=? AND status='active' AND deleted_at='' ORDER BY id))=?",scope.accountGroupId,positionSnapshot.keys)] : []),
      ...(related ? [related.check] : []),
      ...uploads.flatMap(upload => [tenantObjectKeyReferenceCheck(db, scope, upload.key),
        tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM account_group_file_io WHERE id=? AND target_group_id=? AND actor_user_id=? AND object_key=? AND operation='put' AND state='settled')", upload.ioId, scope.accountGroupId, scope.actorUserId, upload.key)]),
    ]});
    return {submitted: true};
  } catch (error) {
    // Every uploaded object has its own durable claim. Never delete uncertain writes or referenced objects.
    for (const upload of uploads) {
      try {
        await db.prepare("UPDATE file_storage_compensations SET kind='delete-unregistered-object',status='pending',reason_code='intake_upload_unregistered',updated_at=? WHERE account_group_id=? AND id=? AND object_key=? AND record_id=? AND domain=? AND kind='post-registration-failure' AND NOT EXISTS(SELECT 1 FROM recruitment_documents WHERE account_group_id=? AND object_key=?) AND EXISTS(SELECT 1 FROM account_group_file_io WHERE id=? AND target_group_id=? AND actor_user_id=? AND object_key=? AND operation='put' AND state='settled')")
          .bind(new Date().toISOString(), scope.accountGroupId, upload.claim.id, upload.key, upload.id, DOMAIN, scope.accountGroupId, upload.key, upload.ioId, scope.accountGroupId, scope.actorUserId, upload.key).run();
      } catch { /* Deletion freeze preserves the original claim for recovery. */ }
    }
    const current = await readInvite(db, input.token, now);
    if (current.row.submitted_at) return {submitted: true};
    const positionsNow = positionSnapshot ? await db.prepare("SELECT COUNT(*) AS count,COALESCE(SUM(version),0) AS versions,COALESCE(json_group_array(id || ':' || version),'[]') AS keys FROM (SELECT id,version FROM recruitment_positions WHERE account_group_id=? AND status='active' AND deleted_at='' ORDER BY id)").bind(scope.accountGroupId).first<{count:number;versions:number;keys:string}>() : null;
    const positionApplicationNow = bridge && matched ? await db.prepare("SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=? AND a.candidate_id=? AND l.position_id=? LIMIT 1").bind(scope.accountGroupId,candidateId,bridge.position.id).first() : null;
    if (attempt < 3 && (await related?.changed() || (positionSnapshot && positionsNow && (positionsNow.count !== positionSnapshot.count || positionsNow.versions !== positionSnapshot.versions || positionsNow.keys !== positionSnapshot.keys)) || positionApplicationNow)) return submitCandidateIntakeAttempt(db,bucket,input,now,attempt+1);
    throw error;
  }
}
