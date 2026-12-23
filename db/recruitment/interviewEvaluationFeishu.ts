import type { FeishuActorContext } from '../../lib/feishu/contracts';
import { resolveAccountGroupContext } from '../../app/auth/accountGroupContext';
import {
  INTERVIEW_DECISION_LABELS, feedbackRecommendation, interviewEvaluationDimensions, interviewFeedbackMode,
  parseInterviewFeedback, readInterviewFeedback, type InterviewFeedbackEvaluation, type InterviewFeedbackMode,
} from '../../lib/recruitment/interviewEvaluation';
import {
  buildInterviewEvaluationCard, INTERVIEW_CARD_INPUT_MAX_LENGTH, type InterviewEvaluationCardDetails,
} from '../../lib/recruitment/interviewEvaluationCards';
import { FeishuError, feishuPersonIdPatterns, sendFeishuNativeCard, type FeishuConfig, type FeishuPersonId } from '../../lib/server/feishuClient';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import { logServerEvent } from '../../lib/server/safeLogger';
import { directoryGeneration, freshDirectoryGeneration } from '../core/feishuDirectorySql';
import { feishuActors } from '../feishuAccess';
import { resolveFeishuActorScope, revalidateFeishuActorScope } from '../feishuActorScope';
import type { CardCallbackOutcome } from '../feishuCallbacks';
import { isFeishuNotificationMuted } from '../feishuNotificationMute';
import { tenantMutationGuard } from '../tenantScope';
import { interviewDirectoryAddresses, interviewDirectoryPrefix, interviewerAliases, isDirectoryInterviewer, verifiedInterviewerIds } from './interviewDirectory';
import { interviewFeedbackModeForActor, isActorInterviewer, resolveRecruitmentScope } from './policy';
import { digest, id } from './repository/core';

export const INTERVIEW_EVALUATION_DENIED = '您无权提交本轮面试反馈，或面试状态已变化。';

type CompletedInterview = InterviewEvaluationCardDetails & {
  interviewerRefs: string; version: number;
};
type VerifiedBinding = { username: string; user_id: string; app_id: string; verified_union_id: string; accountRole: string | null };
type PushResult = { sent: number; skipped: number; failed: number };
type Operator = { openId: string; unionId: string };
type Reviewer = {
  username: string; actorUsername: string; aliases: string[]; mode: InterviewFeedbackMode;
  guard: { sql: string; bindings: unknown[] };
};

const completedInterviewFrom = `FROM recruitment_interviews i
  JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
  JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
  JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
  JOIN account_groups g ON g.id=i.account_group_id AND g.status='active'
  WHERE i.account_group_id=? AND i.id=? AND i.status='completed'
  AND NOT EXISTS (SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=i.account_group_id)`;

const verifiedBindingsQuery = `SELECT u.username,b.user_id,b.app_id,b.verified_union_id,
  CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE m.role END AS accountRole
  FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
  LEFT JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=b.user_id AND m.status='active'
  WHERE b.account_group_id=? AND b.tenant_key=?
  AND b.enabled=1 AND u.status='active' AND b.verified_binding_id=b.id AND b.verified_union_id<>''`;

function readCompletedInterview(db: D1Database, group: string, interviewId: string) {
  return db.prepare(`SELECT i.id AS interviewId,i.application_id AS applicationId,c.name AS candidateName,r.title AS positionTitle,
    i.round_number AS roundNumber,i.title AS roundName,i.scheduled_at AS scheduledAt,
    i.interviewer_usernames AS interviewerRefs,i.version ${completedInterviewFrom}`)
    .bind(group, interviewId).first<CompletedInterview>();
}

function interviewerRefs(interview: CompletedInterview): string[] {
  return (JSON.parse(interview.interviewerRefs) as string[]).map(ref => ref.trim().toLowerCase()).filter(Boolean);
}

async function deliveryUuid(group: string, interviewId: string, recipient: FeishuPersonId) {
  const hash = await digest(JSON.stringify([group, interviewId, recipient.type, recipient.id]));
  const variant = ((Number.parseInt(hash[16], 16) & 3) | 8).toString(16);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${variant}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export async function dispatchInterviewEvaluationCards(
  db: D1Database,
  config: FeishuConfig | null,
  interviewId: string,
  send = sendFeishuNativeCard,
): Promise<PushResult> {
  const result = { sent: 0, skipped: 0, failed: 0 };
  if (!config) return result;
  const group = config.groupId;
  const interview = await readCompletedInterview(db, group, interviewId);
  if (!interview) return result;

  const refs = [...new Set(interviewerRefs(interview))];
  const [actors, bindings, feedback] = await Promise.all([
    feishuActors(db, group, config),
    db.prepare(verifiedBindingsQuery).bind(group, config.tenantKey).all<VerifiedBinding>(),
    db.prepare(`SELECT DISTINCT lower(reviewer_username) AS reviewer FROM recruitment_interview_feedback
      WHERE account_group_id=? AND interview_id=? AND status='submitted'`).bind(group, interviewId).all<{ reviewer: string }>(),
  ]);
  const submitted = new Set(feedback.results.map(row => row.reviewer));
  const directory = await interviewDirectoryAddresses(db, config, [...refs, ...submitted].filter(isDirectoryInterviewer));
  const directoryByRef = new Map(directory.map(person => [person.ref, person.address]));
  const refsByUnion = new Map(directory.map(person => [person.address.id, person.ref]));
  // A verified HR app alias can identify the same reviewer across apps. Delivery still uses the configured app.
  const verified = (await Promise.all(bindings.results.map(async binding => {
    if (binding.app_id === config.appId) return binding;
    const ref = refsByUnion.get(binding.verified_union_id);
    return ref && (await interviewerAliases(db, group, binding.user_id)).includes(ref) ? binding : null;
  }))).filter(binding => binding !== null);
  const actorsByName = new Map(actors.map(actor => [actor.username.toLowerCase(), actor]));
  const verifiedByName = new Map(verified.map(binding => [binding.username.toLowerCase(), binding]));
  const verifiedByUnion = new Map(verified.map(binding => [binding.verified_union_id, binding]));
  const submittedUnions = new Set([...submitted].map(ref => directoryByRef.get(ref)?.id ?? verifiedByName.get(ref)?.verified_union_id));
  const considered = new Set<string>();

  // Prefer the configured app's Open ID when the same person is assigned by both references.
  for (const ref of [...refs.filter(ref => !isDirectoryInterviewer(ref)), ...refs.filter(isDirectoryInterviewer)]) {
    const actor = actorsByName.get(ref);
    const address = directoryByRef.get(ref);
    const binding = actor ? verifiedByName.get(ref) : address ? verifiedByUnion.get(address.id) : undefined;
    const recipient: FeishuPersonId | undefined = actor ? { type: 'open_id', id: actor.open_id } : address;
    const unionId = address?.id ?? binding?.verified_union_id;
    if (!recipient || !feishuPersonIdPatterns[recipient.type].test(recipient.id)) {
      result.skipped++;
      continue;
    }
    const identity = unionId ? `union_id:${unionId}` : `open_id:${recipient.id}`;
    if (considered.has(identity)) {
      result.skipped++;
      continue;
    }
    considered.add(identity);
    if (submitted.has(ref) || (unionId && submittedUnions.has(unionId)) || await isFeishuNotificationMuted(db, group, {
      userId: actor?.id ?? binding?.user_id,
    })) {
      result.skipped++;
      continue;
    }
    const uuid = await deliveryUuid(group, interviewId, unionId ? { type: 'union_id', id: unionId } : recipient);
    const native = actor ?? (binding && actorsByName.get(binding.username.toLowerCase()));
    const role = native ? (native.platform_role === 'platform_owner' ? 'owner' : native.role) : binding?.accountRole ?? null;
    const mode = interviewFeedbackMode(interview.roundNumber, role);
    if (!mode) { result.skipped++; continue; }
    const reviewerRef = ref;
    const card = buildInterviewEvaluationCard(interview, config, { kind: 'invite', mode, reviewerRef });
    try {
      // Token acquisition and earlier recipients can take time. Use the callback's current role and identity before the provider POST.
      await send({ recipient, uuid, card }, config, async () => {
        const live = await readCompletedInterview(db, group, interviewId);
        if (!live || live.version !== interview.version) throw expectedHttpError('state_conflict');
        const operator = { openId: native?.open_id ?? '', unionId: unionId ?? '' };
        const liveRefs = interviewerRefs(live);
        const context = native && await resolveFeishuActorScope(db, config, native.open_id);
        const reviewer = native ? context && await boundReviewer(db, config, context, operator, live, liveRefs)
          : await directoryReviewer(db, config, operator, live, liveRefs);
        if (!reviewer || reviewer.mode !== mode || !reviewer.aliases.includes(reviewerRef)) throw expectedHttpError('state_conflict');
        if (await db.prepare(`SELECT 1 FROM recruitment_interview_feedback WHERE account_group_id=? AND interview_id=? AND status='submitted'
          AND lower(reviewer_username) IN (SELECT value FROM json_each(?))`).bind(group, interviewId, JSON.stringify(reviewer.aliases)).first()
          || await isFeishuNotificationMuted(db, group, { userId: native?.id ?? binding?.user_id })) throw expectedHttpError('state_conflict');
      });
      result.sent++;
    } catch (error) {
      if (error instanceof DomainError && (error.code === 'STATE_CONFLICT' || error.code.startsWith('ACCOUNT_GROUP_') && [401,403,404,409].includes(error.status))) {
        result.skipped++;
        continue;
      }
      if (!(error instanceof FeishuError)) throw error;
      result.failed++;
      logServerEvent('warn', { event: 'recruitment.interview_evaluation.send', requestId: uuid, route: '/api/recruitment-os',
        outcome: 'failed', reasonCode: 'feishu_card_send_failed', errorName: 'UpstreamResponseError' });
    }
  }
  return result;
}

async function boundReviewer(db: D1Database, config: FeishuConfig, actor: FeishuActorContext, operator: Operator,
  interview: CompletedInterview, interviewers: string[]): Promise<Reviewer | null> {
  if (actor.openId !== operator.openId) return null;
  const current = await revalidateFeishuActorScope(db, config, actor);
  if (!current) return null;
  const tenant = current.scope;
  const recruitmentActor = { accountGroup: tenant, role: tenant.effectiveRole, userId: tenant.actorUserId, username: tenant.actorUsername };
  const scope = await resolveRecruitmentScope(db, recruitmentActor);
  const mode = interviewFeedbackModeForActor(scope, { applicationId: interview.applicationId, interviewerUsernames: interviewers,
    interviewStatus: 'completed', roundNumber: interview.roundNumber });
  if (!mode) return null;

  const assignedDirectory = interviewers.filter(ref => isDirectoryInterviewer(ref) && isActorInterviewer(scope, ref));
  const alias = assignedDirectory[0];
  const tenantGuard = tenantMutationGuard(tenant);
  return {
    username: alias ?? tenant.actorUsername, actorUsername: tenant.actorUsername, mode,
    aliases: [tenant.actorUsername.toLowerCase(), ...(scope.interviewerAliases ?? [])],
    guard: {
      sql: `(${tenantGuard.sql}) AND EXISTS(SELECT 1 FROM feishu_bindings b WHERE b.account_group_id=i.account_group_id
        AND b.user_id=? AND b.id=? AND b.updated_at=? AND b.app_id=? AND b.tenant_key=? AND b.open_id=? AND b.enabled=1)
        ${alias ? `AND NOT EXISTS(SELECT 1 FROM json_each(?) assigned WHERE assigned.value NOT IN (${verifiedInterviewerIds}))` : ''}`,
      bindings: [...tenantGuard.bindings, tenant.actorUserId, current.bindingId, current.bindingUpdatedAt,
        config.appId, config.tenantKey, current.openId,
        ...(alias ? [JSON.stringify(assignedDirectory.map(ref => ref.slice(interviewDirectoryPrefix.length))), config.groupId, tenant.actorUserId] : []),
      ],
    },
  };
}

async function directoryReviewer(db: D1Database, config: FeishuConfig, operator: Operator, interview: CompletedInterview, interviewers: string[]): Promise<Reviewer | null> {
  const refs = interviewers.filter(isDirectoryInterviewer);
  if (!refs.length || !feishuPersonIdPatterns.union_id.test(operator.unionId)) return null;

  // Share the directory generation and freshness rules used for interview assignments.
  const source = `FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
    WHERE p.account_group_id=? AND p.web_app=? AND p.tenant_key=? AND p.union_id=?
    AND ${freshDirectoryGeneration} AND s.staff_observed_at=s.observed_at
    AND p.staff_status NOT IN ('blocked','review') AND p.name<>''
    AND NOT EXISTS(SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id
      WHERE b.account_group_id=p.account_group_id AND b.tenant_key=p.tenant_key
      AND ((b.app_id=p.web_app AND (b.open_id=? OR (b.verified_binding_id=b.id AND b.verified_union_id=p.union_id)))
        OR (b.app_id=p.hr_app AND b.open_id=p.hr_open_id AND (b.enabled=0 OR u.status<>'active'))))`;
  const bindings = [config.groupId, config.appId, config.tenantKey, operator.unionId, operator.openId];
  const ids = refs.map(ref => ref.slice(interviewDirectoryPrefix.length));
  const directoryId = await db.prepare(`SELECT p.id ${source} AND p.id IN (SELECT value FROM json_each(?))`)
    .bind(...bindings, JSON.stringify(ids)).first<string>('id');
  if (!directoryId) return null;
  const username = interviewDirectoryPrefix + directoryId;
  const matches = await db.prepare(`${verifiedBindingsQuery} AND b.verified_union_id=?`)
    .bind(config.groupId, config.tenantKey, operator.unionId).all<VerifiedBinding>();
  const accounts = (await Promise.all(matches.results.map(async binding => (await interviewerAliases(db, config.groupId, binding.user_id)).includes(username)
    ? binding : null))).filter(binding => binding !== null);
  const aliases = [username, ...accounts.map(binding => binding.username.toLowerCase())];
  const account = accounts[0];
  const tenant = account && await resolveAccountGroupContext(db, { userId: account.user_id, username: account.username }, config.groupId);
  if (account && !tenant) return null;
  const mode = interviewFeedbackMode(interview.roundNumber, tenant?.effectiveRole ?? null);
  if (!mode) return null;
  const guard = { sql: `EXISTS(SELECT 1 ${source} AND p.id=?)`, bindings: [...bindings, directoryId] as unknown[] };
  if (tenant) {
    const live = tenantMutationGuard(tenant);
    guard.sql += ` AND (${live.sql}) AND ? IN (${verifiedInterviewerIds})`;
    guard.bindings.push(...live.bindings, directoryId, config.groupId, tenant.actorUserId);
  }
  return { username, actorUsername: tenant?.actorUsername ?? username, aliases, mode, guard };
}

function parseEvaluationForm(form: Record<string, unknown>, mode: InterviewFeedbackMode): InterviewFeedbackEvaluation | string {
  if (mode === 'decision') {
    if (Object.keys(form).some(key => key.startsWith('score_') || key.startsWith('reason_') || ['dimensions', 'overallScore', 'summary'].includes(key))) {
      return '本轮请填写面试结论和理由。';
    }
    if (typeof form.decision !== 'string' || !Object.hasOwn(INTERVIEW_DECISION_LABELS, form.decision)) return '请选择通过、待定或不通过。';
    if (typeof form.reason !== 'string' || !form.reason.trim()) return '请填写面试结论的理由。';
    if (form.reason.length > INTERVIEW_CARD_INPUT_MAX_LENGTH) return '面试结论的理由最多 1000 字。';
    return parseInterviewFeedback({ decision: form.decision, reason: form.reason }, mode) ?? '请检查面试结论和理由。';
  }
  const criteria = interviewEvaluationDimensions(mode);
  const allowed = new Set(criteria.flatMap(({ key }) => ['score_' + key, 'reason_' + key]));
  if (Object.keys(form).some(key => (key.startsWith('score_') || key.startsWith('reason_')) && !allowed.has(key))) {
    return '评分项已变化，请重新打开本轮反馈表。';
  }
  const dimensions: Record<string, { score: number; reason: string }> = {};
  for (const { key, label } of criteria) {
    const value = form[`score_${key}`];
    const score = typeof value === 'string' && /^[1-5]$/u.test(value) ? Number(value) : value;
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) return `请为「${label}」选择 1–5 分。`;
    const reason = form[`reason_${key}`];
    if (typeof reason !== 'string' || !reason.trim()) return `请填写「${label}」的打分理由。`;
    if (reason.length > INTERVIEW_CARD_INPUT_MAX_LENGTH) return `「${label}」的打分理由最多 1000 字。`;
    dimensions[key] = { score, reason };
  }
  if (typeof form.summary === 'string' && form.summary.length > INTERVIEW_CARD_INPUT_MAX_LENGTH) return '补充意见最多 1000 字。';
  return parseInterviewFeedback({ dimensions, summary: form.summary }, mode) ?? '请检查打分理由和补充意见的格式。';
}

function errorToast(content = INTERVIEW_EVALUATION_DENIED): CardCallbackOutcome {
  return { kind: 'toast', type: 'error', content };
}

/** Receives the operator exclusively from the authenticated Feishu ingress. */
export async function handleInterviewEvaluationCardAction(
  db: D1Database, config: FeishuConfig, actor: FeishuActorContext | null, operator: Operator,
  value: Record<string, unknown>, form: Record<string, unknown>,
): Promise<CardCallbackOutcome> {
  const { action, interviewId } = value;
  if ((action !== 'interview-eval-open' && action !== 'interview-eval-submit') || value.group !== config.groupId
    || typeof interviewId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/u.test(interviewId)
    || !feishuPersonIdPatterns.open_id.test(operator.openId)) return errorToast();
  const group = config.groupId;
  const interview = await readCompletedInterview(db, group, interviewId);
  if (!interview) return errorToast();
  const interviewers = interviewerRefs(interview);
  const reviewer = await (actor
    ? boundReviewer(db, config, actor, operator, interview, interviewers)
    : directoryReviewer(db, config, operator, interview, interviewers)).catch(error => {
    if (error instanceof DomainError && error.code.startsWith('ACCOUNT_GROUP_') && [401, 403, 409].includes(error.status)) return null;
    throw error;
  });
  if (!reviewer || (value.reviewerRef !== undefined && (typeof value.reviewerRef !== 'string'
    || !reviewer.aliases.includes(value.reviewerRef.toLowerCase())))) return errorToast();

  const aliases = JSON.stringify(reviewer.aliases);
  const liveInterview = `${completedInterviewFrom} AND i.version=? AND i.round_number=? AND i.interviewer_usernames=?
    AND (${reviewer.guard.sql})`;
  const liveBindings = [group, interviewId, interview.version, interview.roundNumber, interview.interviewerRefs,
    ...reviewer.guard.bindings];
  const readReviewerState = () => db.prepare(`SELECT (SELECT json_object('evaluation',json_extract(f.evidence_payload,'$.evaluation'),
      'submittedAt',f.submitted_at) FROM recruitment_interview_feedback f
      WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND f.status='submitted'
      AND lower(f.reviewer_username) IN (SELECT value FROM json_each(?))
      ORDER BY f.submitted_at DESC,f.version DESC,f.id LIMIT 1) AS submission ${liveInterview}`)
    .bind(aliases, ...liveBindings).first<{ submission: string | null }>();
  const receipt = (evaluation: InterviewFeedbackEvaluation | null, submittedAt: string, content: string): CardCallbackOutcome => ({
    kind: 'toast', type: 'success', content,
    card: buildInterviewEvaluationCard(interview, config, { kind: 'submitted', evaluation, submittedAt }),
  });
  const existingReceipt = (submission: string) => {
    const { evaluation, submittedAt } = JSON.parse(submission) as { evaluation: unknown; submittedAt: string };
    return receipt(readInterviewFeedback(evaluation), submittedAt, '本轮面试反馈已提交。');
  };

  const state = await readReviewerState();
  if (!state) return errorToast();
  if (state.submission) return existingReceipt(state.submission);
  if (action === 'interview-eval-open') return { kind: 'toast', type: 'success', content: '请填写本轮面试反馈。',
    card: buildInterviewEvaluationCard(interview, config, { kind: 'form', mode: reviewer.mode, reviewerRef: reviewer.username }) };
  const evaluation = parseEvaluationForm(form, reviewer.mode);
  if (typeof evaluation === 'string') return errorToast(evaluation);

  const submittedAt = new Date().toISOString();
  const feedbackId = id('FB');
  const recommendation = feedbackRecommendation(evaluation);
  const creditedRefs = [...new Set(interviewers.filter(ref => reviewer.aliases.includes(ref)))];
  const evidence = JSON.stringify({ evaluation, interviewerRefs: creditedRefs, evidence: '', risks: evaluation.mode === 'decision' ? '' : evaluation.summary || '' });
  // Both channels use the same versioned feedback contract. The guard and receipt check run inside the write batch.
  const [saved] = await db.batch<{ id: string }>([
    db.prepare(`INSERT INTO recruitment_interview_feedback(account_group_id,id,interview_id,reviewer_username,recommendation,
      evidence_payload,status,version,submitted_at,updated_at)
      SELECT i.account_group_id,?,i.id,?,?,?,'submitted',
        (SELECT COALESCE(max(f.version),0)+1 FROM recruitment_interview_feedback f
          WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND lower(f.reviewer_username)=lower(?)),?,?
      ${liveInterview} AND NOT EXISTS(SELECT 1 FROM recruitment_interview_feedback f WHERE f.account_group_id=i.account_group_id
        AND f.interview_id=i.id AND f.status='submitted' AND lower(f.reviewer_username) IN (SELECT value FROM json_each(?))) RETURNING id`)
      .bind(feedbackId, reviewer.username, recommendation, evidence, reviewer.username, submittedAt, submittedAt, ...liveBindings, aliases),
    db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,
      before_snapshot,after_snapshot,metadata,created_at)
      SELECT ?,?,?,'submit_feedback','feedback',?,'{}',json_object('interviewId',?,'recommendation',?),?,? WHERE changes()=1`)
      .bind(group, id('RAE'), reviewer.actorUsername, feedbackId, interviewId, recommendation, JSON.stringify({ source: 'feishu' }), submittedAt),
    db.prepare(`UPDATE forge_user_summaries SET pending_count=0,unread_count=0,message_unread_count=0,
      approval_count=0,risk_count=0,due_today_count=0,is_stale=1,updated_at=?
      WHERE account_group_id=? AND is_stale=0 AND EXISTS(SELECT 1 FROM recruitment_interview_feedback f
        WHERE f.account_group_id=forge_user_summaries.account_group_id AND f.id=?)`).bind(submittedAt, group, feedbackId),
  ]);
  if (saved.results.length === 1) return receipt(evaluation, submittedAt, '面试反馈已提交。');
  const concurrentlySubmitted = (await readReviewerState())?.submission;
  return concurrentlySubmitted ? existingReceipt(concurrentlySubmitted) : errorToast();
}
