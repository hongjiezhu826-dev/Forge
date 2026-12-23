type AutoRejectInput = {
  groupId: string;
  deliveryId: string;
  recommendationId: string;
  applicationId: string;
  candidateId: string;
  reviewerName: string;
  actorUsername: string;
  reason: string;
  repliedAt: string;
};

export function buildRecommendationAutoRejectStatements(db: D1Database, input: AutoRejectInput): D1PreparedStatement[] {
  const { groupId, deliveryId, recommendationId, applicationId, candidateId, reviewerName, actorUsername, reason, repliedAt } = input;
  const eventId = 'ASE-' + crypto.randomUUID();
  const idempotencyKey = 'recommendation-auto-reject:' + deliveryId;
  const stageReason = (`简历筛选不通过（筛选人：${reviewerName}）` + (reason ? '：' + reason : '')).slice(0, 2000);
  const evidence = `筛选人回执（${reviewerName}）：${reason || '简历不通过'}`;
  // Only the event inserted by this batch authorizes the remaining writes.
  const insertedEvent = 'EXISTS(SELECT 1 FROM recruitment_stage_events e WHERE e.account_group_id=? AND e.id=?)';
  return [
    db.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
      SELECT a.account_group_id,?,a.id,a.current_stage,'rejected',?,?,?,?,?
      FROM recruitment_applications a
      JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND a.deleted_at='' AND a.current_stage IN ('new','screening')
        AND EXISTS(SELECT 1 FROM recruitment_recommendation_deliveries d
          WHERE d.account_group_id=a.account_group_id AND d.id=? AND d.recommendation_id=? AND d.reply_decision='not_suitable' AND d.replied_at=?)
        AND NOT EXISTS(SELECT 1 FROM recruitment_stage_events e WHERE e.account_group_id=a.account_group_id AND e.idempotency_key=?)`)
      .bind(eventId, stageReason, evidence, actorUsername, idempotencyKey, repliedAt, groupId, applicationId, candidateId,
        deliveryId, recommendationId, repliedAt, idempotencyKey),
    db.prepare(`UPDATE recruitment_applications SET current_stage='rejected',status='closed',version=version+1,updated_at=?
      WHERE account_group_id=? AND id=? AND deleted_at='' AND current_stage IN ('new','screening') AND ${insertedEvent}`)
      .bind(repliedAt, groupId, applicationId, groupId, eventId),
    db.prepare(`UPDATE recruitment_candidates SET status='active',
      profile_payload=json_set(CASE WHEN json_valid(profile_payload) THEN profile_payload ELSE '{}' END,'$.libraryEntrySource','application_rejected'),
      version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND deleted_at='' AND ${insertedEvent}`)
      .bind(repliedAt, groupId, candidateId, groupId, eventId),
    db.prepare(`INSERT INTO recruitment_candidate_archives(account_group_id,id,application_id,candidate_id,archive_type,source_stage,status,reason,archived_at,created_at,updated_at)
      SELECT ?,?,?,?,'resume_recycle','rejected','active',?,?,?,? WHERE ${insertedEvent}
        AND NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives x
          WHERE x.account_group_id=? AND x.application_id=? AND x.archive_type='resume_recycle' AND x.status='active')`)
      .bind(groupId, 'ARC-' + crypto.randomUUID(), applicationId, candidateId, stageReason, repliedAt, repliedAt, repliedAt,
        groupId, eventId, groupId, applicationId),
    db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
      SELECT ?,?,?,'transition_application','application',?,'{}',?,?,? WHERE ${insertedEvent}`)
      .bind(groupId, crypto.randomUUID(), actorUsername, applicationId, JSON.stringify({ currentStage: 'rejected', status: 'closed' }),
        JSON.stringify({ eventId, recommendationId, deliveryId }), repliedAt, groupId, eventId),
  ];
}
