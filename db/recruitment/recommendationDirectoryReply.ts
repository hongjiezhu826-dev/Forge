import type { RecommendationReply, RecommendationReplyDecision } from '../../lib/recruitment/recommendationTypes';
import type { FeishuConfig } from '../../lib/server/feishuClient';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { directoryDeliveryGuard } from './recommendationDirectory';
import { withRecommendationDraft } from './recommendationDrafts';
import { buildRecommendationAutoRejectStatements } from './recommendationAutoReject';
import { recommendationReplySender } from './recommendations';

/** Both identifiers come from the authenticated card event, outside the button value. */
export type DirectoryCardOperator = { openId: string; messageId: string; unionId?:string; userId?:string };

type Receipt = RecommendationReply & { id: string; deliveryId: string; applicationId: string;
  candidateId:string; candidateName: string; positionTitle: string; recipientUserId: string; senderId: string;
  applicationStage: string; recipientDisplayName: string };

const liveDelivery = `FROM recruitment_recommendation_deliveries d
  JOIN recruitment_recommendations r ON r.account_group_id=d.account_group_id AND r.id=d.recommendation_id
  JOIN recruitment_applications a ON a.account_group_id=r.account_group_id AND a.id=r.application_id AND a.candidate_id=r.candidate_id
  JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id
  JOIN recruitment_requisitions q ON q.account_group_id=a.account_group_id AND q.id=a.requisition_id
  WHERE d.account_group_id=? AND d.app_id=? AND d.tenant_key=? AND d.recommendation_id=?
    AND d.directory_person_id<>'' AND (d.recipient_open_id=? OR (d.recipient_open_id='' AND d.recipient_union_id<>''
      AND (d.recipient_union_id=? OR (?='' AND ?<>'' AND json_extract(d.binding_id,'$[3]')=?))))
    AND d.message_id=? AND d.status='sent'
    AND a.deleted_at='' AND c.deleted_at='' AND q.deleted_at='' AND ${directoryDeliveryGuard('d')}`;

export async function directoryCardReceipt(db: D1Database, config: FeishuConfig, operator: DirectoryCardOperator,
  id: string, submission?: { decision: RecommendationReplyDecision; text: unknown }) {
  const keys = [config.groupId, config.appId, config.tenantKey, id, operator.openId, operator.unionId??'', operator.unionId??'', operator.userId??'', operator.userId??'', operator.messageId];
  const read = () => db.prepare(`SELECT r.id,d.id AS deliveryId,r.application_id AS applicationId,r.candidate_id AS candidateId,r.sender_user_id AS senderId,
    a.current_stage AS applicationStage,d.display_name AS recipientDisplayName,
    d.user_id AS recipientUserId,json_extract(r.snapshot_json,'$.candidateName') AS candidateName,
    json_extract(r.snapshot_json,'$.positionTitle') AS positionTitle,d.reply_decision AS decision,
    d.reply_available_time AS availableTime,d.reply_reason AS reason,d.replied_at AS repliedAt ${liveDelivery}`).bind(...keys).first<Receipt>();
  const row = await read();
  if (!row || !submission) return row;

  const { decision } = submission;
  const value = submission.text ?? '';
  if (typeof value !== 'string' || value.trim().length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.trim())) {
    throw expectedHttpError('invalid_request');
  }
  const availableTime = decision === 'arrange_interview' ? value.trim() : '';
  const reason = decision === 'not_suitable' ? value.trim() : '';
  if (decision === 'arrange_interview' && !availableTime) throw expectedHttpError('invalid_request');
  let saved = row;
  if (row.decision === 'pending') {
    const sender = await recommendationReplySender(db, config.groupId, config.appId, config.tenantKey, row.senderId);
    const time = new Date().toISOString();
    const reply = withRecommendationDraft({decision,availableTime,reason,repliedAt:time},{applicationId:row.applicationId,candidateId:row.candidateId,candidateName:row.candidateName,positionTitle:row.positionTitle},row.recipientUserId);
    // changes() refers to this batch's guarded UPDATE. A competing site/card reply owns its own audit entry.
    await db.batch([
      db.prepare(`UPDATE recruitment_recommendation_deliveries SET reply_decision=?,reply_available_time=?,reply_reason=?,replied_at=?,
        reply_notify_status=?,reply_notify_binding_id=?,reply_notify_app_id=?,reply_notify_tenant_key=?,reply_notify_open_id=?,
        reply_notify_available_at=?,reply_notify_error_code=?,updated_at=?
        WHERE account_group_id=? AND id=? AND reply_decision='pending' AND EXISTS(SELECT 1 ${liveDelivery} AND d.id=?)`)
        .bind(decision, availableTime, reason, time, sender ? 'pending' : 'skipped', sender?.bindingId ?? '',
          sender ? config.appId : '', sender ? config.tenantKey : '', sender?.openId ?? '', time, sender ? '' : 'RECIPIENT_UNBOUND',
          time, config.groupId, row.deliveryId, ...keys, row.deliveryId),
      db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,
        before_snapshot,after_snapshot,metadata,created_at)
        SELECT ?,?,?,'reply_recommendation','application',?,'{}',?,?,? WHERE changes()=1`)
        .bind(config.groupId, crypto.randomUUID(), row.recipientUserId, row.applicationId, JSON.stringify(reply),
          JSON.stringify({ recommendationId: id, recipientUserId: row.recipientUserId }), time),
      ...(decision === 'not_suitable' ? buildRecommendationAutoRejectStatements(db, {
        groupId: config.groupId, deliveryId: row.deliveryId, recommendationId: id,
        applicationId: row.applicationId, candidateId: row.candidateId, reviewerName: row.recipientDisplayName || row.recipientUserId,
        actorUsername: row.recipientUserId, reason, repliedAt: time,
      }) : []),
    ]);
    const current = await read();
    if (!current) throw expectedHttpError('access_denied');
    saved = current;
  }
  if (saved.decision !== decision || saved.availableTime !== availableTime || saved.reason !== reason) throw expectedHttpError('state_conflict');
  return saved;
}
