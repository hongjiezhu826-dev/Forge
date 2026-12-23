CREATE TABLE tm_sourcing_record_events (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  entity_type TEXT NOT NULL CHECK(entity_type IN ('company','lead','company_contact','referral_contact','followup')),
  entity_id TEXT NOT NULL,
  entity_version INTEGER NOT NULL CHECK(entity_version>0),
  action TEXT NOT NULL CHECK(action IN ('remove','restore','recorded','withdraw')),
  actor_username TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  previous_owner TEXT NOT NULL DEFAULT '',
  followup_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,entity_type,entity_id,entity_version),
  CHECK((entity_type='followup' AND followup_id IS NOT NULL AND followup_id=entity_id)
    OR (entity_type<>'followup' AND followup_id IS NULL)),
  FOREIGN KEY(account_group_id,followup_id) REFERENCES tm_followups(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_sourcing_record_events_insert AFTER INSERT ON tm_sourcing_record_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_sourcing_record_events_insert BEFORE INSERT ON tm_sourcing_record_events
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_sourcing_record_events_insert BEFORE INSERT ON tm_sourcing_record_events WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_sourcing_record_events_update AFTER UPDATE ON tm_sourcing_record_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_sourcing_record_events_update BEFORE UPDATE ON tm_sourcing_record_events
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_sourcing_record_events_update BEFORE UPDATE ON tm_sourcing_record_events WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_sourcing_record_events_delete AFTER DELETE ON tm_sourcing_record_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
