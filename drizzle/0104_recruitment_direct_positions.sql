CREATE UNIQUE INDEX recruitment_direct_position_bridge_unique ON recruitment_requisitions(account_group_id,legacy_id) WHERE status='position_direct';
--> statement-breakpoint
CREATE TRIGGER recruitment_direct_position_bridge_identity BEFORE UPDATE OF legacy_id,status,approved_by,approved_at,headcount ON recruitment_requisitions
WHEN OLD.status='position_direct' AND (NEW.status<>OLD.status OR NEW.legacy_id<>OLD.legacy_id OR NEW.approved_by<>'' OR NEW.approved_at<>'' OR NEW.headcount<>0)
BEGIN SELECT RAISE(ABORT,'DIRECT_POSITION_BRIDGE_IMMUTABLE'); END;
--> statement-breakpoint
-- Keep every existing requirement and application intact. Each orphan gets its own
-- position; equal titles are not evidence that two records describe the same role.
INSERT INTO recruitment_positions(account_group_id,id,title,business_unit,department,authorized_headcount,filled_headcount,summary,profile_payload,status,maintained_by,version,deleted_at,created_at,updated_at)
SELECT r.account_group_id,'POS104-'||r.rowid,r.title,
 COALESCE(NULLIF(r.business_unit,''),'待确认中心'),COALESCE(NULLIF(r.department,''),'待确认部门'),
 MAX(r.headcount,1),CASE WHEN r.status IN('filled','staffed') THEN MAX(r.headcount,1) ELSE 0 END,
 r.business_reason,r.job_profile_payload,
 CASE WHEN r.status IN('approved','open') AND r.approved_by<>'' AND r.approved_at<>'' THEN 'active' ELSE 'paused' END,
 COALESCE(NULLIF(r.hrbp_username,''),r.created_by),1,'',r.created_at,r.updated_at
FROM recruitment_requisitions r
WHERE r.deleted_at='' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs d WHERE d.target_group_id=r.account_group_id)
 AND NOT EXISTS(SELECT 1 FROM recruitment_position_requisitions l WHERE l.account_group_id=r.account_group_id AND l.requisition_id=r.id);
--> statement-breakpoint
INSERT INTO recruitment_position_requisitions(account_group_id,id,position_id,requisition_id,created_at)
SELECT r.account_group_id,'PRL104-'||r.rowid,'POS104-'||r.rowid,r.id,r.created_at
FROM recruitment_requisitions r
WHERE r.deleted_at='' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs d WHERE d.target_group_id=r.account_group_id)
 AND NOT EXISTS(SELECT 1 FROM recruitment_position_requisitions l WHERE l.account_group_id=r.account_group_id AND l.requisition_id=r.id);
