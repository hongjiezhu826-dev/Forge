export function syncRequisitionHandoffsOnHire(db: D1Database, accountGroupId: string, applicationId: string) {
  return db.prepare(`UPDATE tm_handoffs SET synced_recruitment_status='hired'
    WHERE account_group_id=?1 AND recruitment_requisition_id<>'' AND recruitment_requisition_id=(
      SELECT requisition_id FROM recruitment_applications WHERE account_group_id=?1 AND id=?2 AND current_stage='hired' AND deleted_at=''
    )`).bind(accountGroupId, applicationId);
}
