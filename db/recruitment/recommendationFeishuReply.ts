import type { FeishuActorContext } from '../../lib/feishu/contracts';
import { recommendationReplyFormCard, recommendationReplySavedCard, type RecommendationReplyDecision } from '../../lib/recruitment/recommendationCards';
import { buildFeishuCard, type FeishuConfig } from '../../lib/server/feishuClient';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { revalidateFeishuActorScope } from '../feishuActorScope';
import type { CardCallbackOutcome } from '../feishuCallbacks';
import { getRecommendation, submitRecommendationReply } from './recommendations';
import { directoryCardReceipt, type DirectoryCardOperator } from './recommendationDirectoryReply';
import type { RecommendationReply } from '../../lib/recruitment/recommendationTypes';

type CardState = { id: string; candidateName: string; positionTitle: string; applicationStage?: string };
function renderReply(config: FeishuConfig, detail: CardState, reply: RecommendationReply,
  decision: RecommendationReplyDecision, submit: boolean): CardCallbackOutcome {
  if (reply.decision !== 'pending') {
    const eliminated = detail.applicationStage === 'rejected';
    const content = submit && decision === 'not_suitable' && eliminated
      ? '已提交简历不通过，候选人已进入淘汰库。'
      : submit ? '回执已提交。' : '你已提交回执。';
    return { kind: 'toast', type: 'success', content,
      card: buildFeishuCard(recommendationReplySavedCard(detail, reply, { eliminated }), config) };
  }
  return { kind: 'toast', type: 'success', content: decision === 'arrange_interview' ? '请填写方便时间后提交。' : '理由可不填，提交后候选人将自动进入淘汰库。',
    card: buildFeishuCard(recommendationReplyFormCard(detail, config.groupId, decision), config) };
}

/** Receipts commit locally within the authenticated callback; the scheduler sends the HR notification. */
export async function handleRecommendationFeishuReply(db: D1Database, config: FeishuConfig, actor: FeishuActorContext | null,
  value: Record<string, unknown>, formValue: unknown, operator: DirectoryCardOperator | null): Promise<CardCallbackOutcome> {
  const id = value.recommendationId, decision = value.decision;
  if (value.group !== config.groupId || typeof id !== 'string' || !id || id.length > 100
    || (decision !== 'arrange_interview' && decision !== 'not_suitable')
    || !['recommendation-reply-open', 'recommendation-reply-submit'].includes(String(value.action))) throw expectedHttpError('invalid_request');
  const form = formValue && typeof formValue === 'object' && !Array.isArray(formValue) ? formValue as Record<string, unknown> : {};
  const submit = value.action === 'recommendation-reply-submit';
  if (operator) {
    const receipt = await directoryCardReceipt(db, config, operator, id,
      submit ? { decision, text: decision === 'arrange_interview' ? form.availableTime : form.reason } : undefined);
    if (receipt) return renderReply(config, receipt, receipt, decision, submit);
  }
  const current = actor && await revalidateFeishuActorScope(db, config, actor);
  if (!current) throw expectedHttpError('access_denied');
  // Later site login can also grant access to a directory receipt. This legacy path is only for ordinary bound deliveries.
  const bound = await db.prepare(`SELECT 1 FROM recruitment_recommendation_deliveries
    WHERE account_group_id=? AND recommendation_id=? AND user_id=? AND directory_person_id='' AND app_id=? AND tenant_key=?`)
    .bind(config.groupId, id, current.scope.actorUserId, config.appId, config.tenantKey).first();
  if (!bound) throw expectedHttpError('access_denied');
  const detail = await getRecommendation(db, current.scope, id);
  const recipient = detail.recipients.find(item => item.userId === current.scope.actorUserId);
  if (!recipient?.reply) throw expectedHttpError('access_denied');
  if (!submit) {
    if (recipient.reply.decision === 'pending' && !recipient.canReply) throw expectedHttpError('access_denied');
    return renderReply(config, detail, recipient.reply, decision, false);
  }
  const updated = await submitRecommendationReply(db, current.scope, id, { decision,
    ...(decision === 'arrange_interview' ? { availableTime: form.availableTime } : { reason: form.reason ?? '' }) }, current);
  const reply = updated.recipients.find(item => item.userId === current.scope.actorUserId)?.reply;
  if (!reply) throw expectedHttpError('state_conflict');
  return renderReply(config, updated, reply, decision, true);
}
