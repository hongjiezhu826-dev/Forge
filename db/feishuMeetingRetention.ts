/** Delete expired private material only when no confirmed task cites its source. */
export async function purgeMeetingPrivateContent(db: D1Database, clock = new Date()) {
  const now = clock.toISOString(), cutoff = new Date(clock.getTime() - 30 * 86400000).toISOString();
  await db.prepare(`DELETE FROM feishu_document_oauth_states WHERE expires_at<=? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=feishu_document_oauth_states.account_group_id)`)
    .bind(now).run();
  const sources = (await db.prepare(`SELECT s.account_group_id,s.id FROM project_meeting_sources s WHERE s.created_at<=?
    AND NOT EXISTS(SELECT 1 FROM project_meeting_action_links l WHERE l.account_group_id=s.account_group_id AND l.source_id=s.id)
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=s.account_group_id) ORDER BY s.created_at LIMIT 25`)
    .bind(cutoff).all<{ account_group_id: string; id: string }>()).results;
  for (const source of sources) {
    const group = source.account_group_id, id = source.id;
    const scope = `account_group_id=? AND source_id=? AND NOT EXISTS(SELECT 1 FROM project_meeting_action_links l WHERE l.account_group_id=? AND l.source_id=?)`;
    const bindings = [group, id, group, id];
    // The existence condition is repeated inside the atomic batch so a concurrent confirmation wins intact.
    await db.batch([
      db.prepare(`UPDATE forge_ai_runs SET status=CASE WHEN status IN('queued','running','canceling') THEN 'failed' ELSE status END,error_code='MEETING_SOURCE_EXPIRED',input_snapshot='{}',output_snapshot='{}',error_detail='',error_message='',lease_token='',lease_expires_at=''
        WHERE account_group_id=? AND surface='feishu-meeting-actions' AND id IN(SELECT central_run_id FROM project_meeting_extractions WHERE ${scope})`).bind(group, ...bindings),
      db.prepare(`DELETE FROM forge_ai_input_chunks WHERE account_group_id=? AND run_store='generic' AND run_id IN(SELECT central_run_id FROM project_meeting_extractions WHERE ${scope})`).bind(group, ...bindings),
      db.prepare(`UPDATE feishu_inbound_work SET status='blocked',error_code='MEETING_SOURCE_EXPIRED',payload_json='{}',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id IN(SELECT work_id FROM project_meeting_extractions WHERE ${scope})`).bind(now, group, ...bindings),
      db.prepare(`UPDATE feishu_result_outbox SET status='skipped',error_code='MEETING_SOURCE_EXPIRED',card_json='{}',lease_token='',lease_until='' WHERE account_group_id=? AND work_id IN(SELECT work_id FROM project_meeting_extractions WHERE ${scope}) AND status NOT IN('sent','failed','skipped')`).bind(group, ...bindings),
      db.prepare(`DELETE FROM project_meeting_action_drafts WHERE account_group_id=? AND extraction_id IN(SELECT id FROM project_meeting_extractions WHERE ${scope})`).bind(group, ...bindings),
      db.prepare(`DELETE FROM project_meeting_extractions WHERE ${scope}`).bind(...bindings),
      db.prepare(`DELETE FROM project_meeting_sources WHERE account_group_id=? AND id=? AND NOT EXISTS(SELECT 1 FROM project_meeting_action_links l WHERE l.account_group_id=? AND l.source_id=?)`).bind(...bindings),
    ]);
  }
}

/** Erase token material after binding replacement/unlink or refresh expiry, even if no request returns. */
export async function purgeInvalidDocumentGrants(db: D1Database, clock = new Date()) {
  const now = clock.toISOString();
  const rows = (await db.prepare(`SELECT g.account_group_id,g.user_id,g.version FROM feishu_document_grants g WHERE g.access_cipher<>''
    AND (g.refresh_expires_at<=? OR NOT EXISTS(SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=b.user_id WHERE b.account_group_id=g.account_group_id AND b.user_id=g.user_id AND b.id=g.binding_id AND b.updated_at=g.binding_updated_at AND b.enabled=1 AND b.app_id=g.app_id AND b.tenant_key=g.tenant_key AND b.open_id=g.open_id AND u.status='active' AND m.status='active' AND m.role<>'visitor' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')))
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.account_group_id) LIMIT 100`)
    .bind(now).all<{ account_group_id: string; user_id: string; version: number }>()).results;
  for (const row of rows) await db.batch([
    db.prepare("UPDATE feishu_document_grants AS g SET access_cipher='',refresh_cipher='',version=version+1,revoked_at=?,updated_at=?,refresh_lease='',refresh_lease_until='' WHERE account_group_id=? AND user_id=? AND version=? AND access_cipher<>'' AND (refresh_expires_at<=? OR NOT EXISTS(SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=b.user_id WHERE b.account_group_id=g.account_group_id AND b.user_id=g.user_id AND b.id=g.binding_id AND b.updated_at=g.binding_updated_at AND b.enabled=1 AND b.app_id=g.app_id AND b.tenant_key=g.tenant_key AND b.open_id=g.open_id AND u.status='active' AND m.status='active' AND m.role<>'visitor' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')))").bind(now, now, row.account_group_id, row.user_id, row.version, now),
    db.prepare("UPDATE project_meeting_extractions SET status='canceled',revision=revision+1,error_code='DOCUMENT_GRANT_REVOKED',updated_at=? WHERE account_group_id=? AND actor_user_id=? AND status IN('queued','running') AND EXISTS(SELECT 1 FROM feishu_document_grants WHERE account_group_id=? AND user_id=? AND version=? AND revoked_at=?)").bind(now, row.account_group_id, row.user_id, row.account_group_id, row.user_id, row.version + 1, now),
    db.prepare("UPDATE forge_ai_runs SET status='canceled',lease_token='',lease_expires_at='',completed_at=?,updated_at=? WHERE account_group_id=? AND surface='feishu-meeting-actions' AND id IN(SELECT central_run_id FROM project_meeting_extractions WHERE account_group_id=? AND actor_user_id=?) AND status IN('queued','running','canceling') AND EXISTS(SELECT 1 FROM feishu_document_grants WHERE account_group_id=? AND user_id=? AND version=? AND revoked_at=?)").bind(now, now, row.account_group_id, row.account_group_id, row.user_id, row.account_group_id, row.user_id, row.version + 1, now),
  ]);
}
