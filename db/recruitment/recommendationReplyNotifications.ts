import { FeishuError, sendFeishuCard, type FeishuCard, type FeishuConfig, type FeishuMutationGuard } from '../../lib/server/feishuClient';
import { recommendationReplySavedCard } from '../../lib/recruitment/recommendationCards';
import { DomainError } from '../../lib/server/httpErrors';
import { resolveFeishuActorScope } from '../feishuActorScope';
import { getRecommendation } from './recommendations';
import { isFeishuNotificationMuted } from '../feishuNotificationMute';

type ReplyNotice = {
  account_group_id: string; id: string; recommendation_id: string; user_id: string; display_name: string;
  reply_notify_binding_id: string; reply_notify_app_id: string; reply_notify_tenant_key: string; reply_notify_open_id: string;
  reply_notify_attempts: number; reply_notify_first_attempt_at: string;
};

async function noticeCard(db: D1Database, config: FeishuConfig, row: ReplyNotice, lease: string, at: string): Promise<FeishuCard> {
  if (row.reply_notify_app_id !== config.appId || row.reply_notify_tenant_key !== config.tenantKey) throw new FeishuError('NO_LONGER_ELIGIBLE');
  const actor = await resolveFeishuActorScope(db, config, row.reply_notify_open_id);
  if (!actor || actor.bindingId !== row.reply_notify_binding_id) throw new FeishuError('NO_LONGER_ELIGIBLE');
  const source = await db.prepare('SELECT sender_user_id FROM recruitment_recommendations WHERE account_group_id=? AND id=?')
    .bind(row.account_group_id, row.recommendation_id).first<{ sender_user_id: string }>();
  if (await isFeishuNotificationMuted(db, row.account_group_id, { userId: source?.sender_user_id, openId: row.reply_notify_open_id }))
    throw new FeishuError('RECIPIENT_MUTED');
  if (source?.sender_user_id !== actor.scope.actorUserId) throw new FeishuError('NO_LONGER_ELIGIBLE');
  try {
    const detail = await getRecommendation(db, actor.scope, row.recommendation_id);
    const recipient = detail.recipients.find(item => item.userId === row.user_id);
    if (!recipient?.reply || recipient.reply.decision === 'pending') throw new FeishuError('NO_LONGER_ELIGIBLE');
    const held = await db.prepare(`SELECT id FROM recruitment_recommendation_deliveries
      WHERE account_group_id=? AND id=? AND replied_at<>'' AND reply_notify_status='sending'
      AND reply_notify_lease_token=? AND reply_notify_lease_until>?`)
      .bind(row.account_group_id, row.id, lease, at).first();
    if (!held) throw new FeishuError('LEASE_EXPIRED', true);
    const card = recommendationReplySavedCard(detail, recipient.reply, { eliminated: detail.applicationStage === 'rejected' });
    return { ...card, title: 'FORGE · 收到简历筛选回执',
      detail: `筛选人：${recipient.displayName || recipient.username}\n${card.detail}`,
      openId: row.reply_notify_open_id, uuid: 'reply-' + row.id };
  } catch (error) {
    if (error instanceof DomainError && error.status < 500) throw new FeishuError('NO_LONGER_ELIGIBLE');
    throw error;
  }
}

/** One notice per original recipient receipt. A fixed UUID bounds retries to Feishu's deduplication period. */
export async function dispatchRecommendationReplyNotifications(db: D1Database, config: FeishuConfig | null,
  send: (card: FeishuCard, config: FeishuConfig, beforeMutation?: FeishuMutationGuard) => Promise<{ messageId: string }> = sendFeishuCard,
  clock = new Date()) {
  const counts = { sent: 0, skipped: 0, failed: 0 };
  if (!config) return counts;
  const started = Date.now(), currentTime = () => new Date(clock.getTime() + Date.now() - started).toISOString();
  const now = currentTime();
  const rows = (await db.prepare(`SELECT d.*,r.sender_user_id FROM recruitment_recommendation_deliveries d
    JOIN recruitment_recommendations r ON r.account_group_id=d.account_group_id AND r.id=d.recommendation_id
    WHERE d.account_group_id=?
    AND replied_at<>'' AND ((reply_notify_status='pending' AND reply_notify_available_at<=?)
      OR (reply_notify_status='sending' AND reply_notify_lease_until<?))
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=d.account_group_id)
    ORDER BY d.replied_at,d.id LIMIT 12`).bind(config.groupId, now, now).all<ReplyNotice & { sender_user_id: string }>()).results;
  for (const row of rows) {
    const at = currentTime(), lease = crypto.randomUUID();
    const claim = await db.prepare(`UPDATE recruitment_recommendation_deliveries
      SET reply_notify_status='sending',reply_notify_lease_token=?,reply_notify_lease_until=?,reply_notify_attempts=reply_notify_attempts+1,
        reply_notify_first_attempt_at=CASE WHEN reply_notify_first_attempt_at='' THEN ? ELSE reply_notify_first_attempt_at END
      WHERE account_group_id=? AND id=? AND replied_at<>'' AND ((reply_notify_status='pending' AND reply_notify_available_at<=?)
        OR (reply_notify_status='sending' AND reply_notify_lease_until<?)) RETURNING *`)
      .bind(lease, new Date(Date.parse(at) + 120000).toISOString(), at, row.account_group_id, row.id, at, at).first<ReplyNotice>();
    if (!claim) continue;
    const finish = async (status: string, code = '', messageId = '', availableAt = currentTime()) => {
      const completed = currentTime();
      await db.prepare(`UPDATE recruitment_recommendation_deliveries SET reply_notify_status=?,reply_notify_error_code=?,
        reply_notify_message_id=?,reply_notify_available_at=?,reply_notify_sent_at=?,reply_notify_lease_token='',reply_notify_lease_until=''
        WHERE account_group_id=? AND id=? AND reply_notify_status='sending' AND reply_notify_lease_token=?`)
        .bind(status, code, messageId, availableAt, status === 'sent' ? completed : '', row.account_group_id, row.id, lease).run();
    };
    if (await isFeishuNotificationMuted(db, claim.account_group_id, { userId: row.sender_user_id, openId: claim.reply_notify_open_id })) {
      await finish('skipped', 'RECIPIENT_MUTED'); counts.skipped++; continue;
    }
    if (claim.reply_notify_attempts > 5 || Date.parse(at) - Date.parse(claim.reply_notify_first_attempt_at) >= 50 * 60000) {
      await finish('uncertain', 'RETRY_WINDOW_EXPIRED'); counts.failed++; continue;
    }
    try {
      const card = await noticeCard(db, config, claim, lease, currentTime());
      const guard = async () => { await noticeCard(db, config, claim, lease, currentTime()); };
      const response = await send(card, config, guard);
      await finish('sent', '', response.messageId); counts.sent++;
    } catch (error) {
      if (error instanceof FeishuError && (error.code === 'NO_LONGER_ELIGIBLE' || error.code === 'RECIPIENT_MUTED')) {
        await finish('skipped', error.code); counts.skipped++; continue;
      }
      const retryable = !(error instanceof FeishuError) || error.retryable;
      const retry = retryable && claim.reply_notify_attempts < 5;
      await finish(retry ? 'pending' : retryable ? 'uncertain' : 'failed', error instanceof FeishuError ? error.code : 'TRANSIENT_FAILURE', '',
        new Date(Date.parse(currentTime()) + Math.min(600000, 60000 * 2 ** claim.reply_notify_attempts)).toISOString());
      if (!retry) counts.failed++;
    }
  }
  return counts;
}
