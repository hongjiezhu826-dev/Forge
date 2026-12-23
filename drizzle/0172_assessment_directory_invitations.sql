-- Directory invitations have no fabricated Forge user or personal report.
CREATE TABLE assessment_directory_invitations (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  identity_json TEXT NOT NULL CHECK(json_valid(identity_json)),
  user_id TEXT,
  binding_id TEXT,
  created_by TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
  delivery TEXT NOT NULL DEFAULT 'pending' CHECK(delivery IN ('pending','sending','sent','skipped','failed')),
  message_id TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id),
  FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX assessment_directory_pending ON assessment_directory_invitations(account_group_id,employee_id) WHERE status='pending';
--> statement-breakpoint
CREATE INDEX assessment_directory_queue ON assessment_directory_invitations(account_group_id,delivery,created_at,id);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_assessment_directory_invitations_insert AFTER INSERT ON assessment_directory_invitations
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_assessment_directory_invitations_insert BEFORE INSERT ON assessment_directory_invitations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_assessment_directory_invitations_insert BEFORE INSERT ON assessment_directory_invitations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_assessment_directory_invitations_update AFTER UPDATE ON assessment_directory_invitations
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_assessment_directory_invitations_update BEFORE UPDATE ON assessment_directory_invitations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_assessment_directory_invitations_update BEFORE UPDATE ON assessment_directory_invitations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_assessment_directory_invitations_delete AFTER DELETE ON assessment_directory_invitations
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
