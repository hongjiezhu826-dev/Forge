-- 0177: Assessment distribution scope (single or combo) + persisted dual-assessment combined report.
ALTER TABLE assessment_directory_invitations
  ADD COLUMN assessment_scope TEXT NOT NULL DEFAULT 'fulfillment'
  CHECK(assessment_scope IN ('fulfillment','ceiling','both'));
--> statement-breakpoint
CREATE TABLE potential_combined_assessments (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  user_id TEXT NOT NULL REFERENCES forge_users(id),
  id TEXT NOT NULL,
  fulfillment_assessment_id TEXT NOT NULL,
  ceiling_assessment_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'analyzing' CHECK(status IN ('analyzing','completed','failed')),
  report_json TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  run_token TEXT NOT NULL DEFAULT '',
  lease_until TEXT NOT NULL DEFAULT '',
  provider_started INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id, id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX potential_combined_active
  ON potential_combined_assessments(account_group_id, user_id)
  WHERE status = 'analyzing';
--> statement-breakpoint
CREATE INDEX potential_combined_history
  ON potential_combined_assessments(account_group_id, user_id, created_at DESC, id DESC);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_potential_combined_assessments_insert AFTER INSERT ON potential_combined_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_potential_combined_assessments_insert BEFORE INSERT ON potential_combined_assessments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_potential_combined_assessments_insert BEFORE INSERT ON potential_combined_assessments WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_potential_combined_assessments_update AFTER UPDATE ON potential_combined_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_potential_combined_assessments_update BEFORE UPDATE ON potential_combined_assessments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_potential_combined_assessments_update BEFORE UPDATE ON potential_combined_assessments WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_potential_combined_assessments_delete AFTER DELETE ON potential_combined_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
