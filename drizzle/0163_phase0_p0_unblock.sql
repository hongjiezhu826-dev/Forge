DROP INDEX recruitment_offer_deliveries_active;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_deliveries_active
  ON recruitment_offer_deliveries(account_group_id, application_id)
  WHERE status NOT IN ('revoked', 'rejected', 'declined');
--> statement-breakpoint
ALTER TABLE tm_leads ADD COLUMN candidate_trashed INTEGER NOT NULL DEFAULT 0
  CHECK(candidate_trashed IN (0, 1));
--> statement-breakpoint
DROP TRIGGER IF EXISTS tm_candidate_deleted;
--> statement-breakpoint
CREATE TRIGGER tm_candidate_soft_deleted AFTER UPDATE OF deleted_at,status ON recruitment_candidates
WHEN NEW.deleted_at<>'' AND NEW.status='deleted' AND (OLD.deleted_at='' OR OLD.status<>'deleted')
BEGIN
  UPDATE tm_leads SET candidate_trashed=1,version=version+1
    WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER tm_candidate_restored AFTER UPDATE OF deleted_at,status ON recruitment_candidates
WHEN OLD.deleted_at<>'' AND NEW.deleted_at='' AND NEW.status<>'deleted'
BEGIN
  UPDATE tm_leads SET candidate_trashed=0,version=version+1
    WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER tm_candidate_hard_deleted AFTER DELETE ON recruitment_candidates
BEGIN
  DELETE FROM tm_transfers WHERE account_group_id=OLD.account_group_id AND lead_id IN
    (SELECT id FROM tm_leads WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id);
  DELETE FROM tm_contact_blocks WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id;
  DELETE FROM tm_followups WHERE account_group_id=OLD.account_group_id AND lead_id IN
    (SELECT id FROM tm_leads WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id);
  UPDATE tm_leads SET name='',title='',source='',candidate_id='',candidate_trashed=0,contact='stopped',
    verified=0,interested=0,next_on='',archived=1,version=version+1
    WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id;
END;
--> statement-breakpoint
ALTER TABLE qualification_review_cases ADD COLUMN decision_authority TEXT NOT NULL DEFAULT 'department_manager'
  CHECK(decision_authority IN ('department_manager', 'center_leader_fallback', 'hrvp_fallback', 'owner_fallback'));
--> statement-breakpoint
ALTER TABLE qualification_review_cases ADD COLUMN decision_fallback_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE employee_records ADD COLUMN probation_ends_on TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX idx_employee_records_probation_ends
  ON employee_records(account_group_id, employment_status, probation_ends_on)
  WHERE status = 'active' AND deleted_at = '';
