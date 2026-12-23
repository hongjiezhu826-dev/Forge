-- At most one official archive source per tenant. Disabling it restores the ordinary archive query.
CREATE TABLE IF NOT EXISTS employee_archive_roster_sources (
  account_group_id TEXT PRIMARY KEY NOT NULL REFERENCES account_groups(id),
  source_key TEXT NOT NULL CHECK (length(source_key)=64 AND source_key NOT GLOB '*[^0-9a-f]*'),
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  observed_at INTEGER NOT NULL CHECK (observed_at>0),
  snapshot_sha256 TEXT NOT NULL CHECK (length(snapshot_sha256)=64 AND snapshot_sha256 NOT GLOB '*[^0-9a-f]*'),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(account_group_id,source_key)
);
--> statement-breakpoint
-- Keep the association when a person leaves the view so a return keeps the original employee id.
CREATE TABLE IF NOT EXISTS employee_archive_roster_members (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  source_key TEXT NOT NULL,
  source_id TEXT NOT NULL CHECK (length(source_id)=64 AND source_id NOT GLOB '*[^0-9a-f]*'),
  employee_id TEXT NOT NULL,
  source_employee_no TEXT NOT NULL,
  source_number_verified INTEGER NOT NULL CHECK (source_number_verified IN (0,1)),
  in_scope INTEGER NOT NULL CHECK (in_scope IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,source_key,source_id),
  UNIQUE(account_group_id,source_key,employee_id),
  FOREIGN KEY(account_group_id,source_key) REFERENCES employee_archive_roster_sources(account_group_id,source_key) ON DELETE CASCADE,
  FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS employee_archive_roster_sources_identity_immutable BEFORE UPDATE OF account_group_id,source_key ON employee_archive_roster_sources
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.source_key IS NOT OLD.source_key
BEGIN SELECT RAISE(ABORT,'archive_roster_identity_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_sources_insert AFTER INSERT ON employee_archive_roster_sources
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_fence_employee_archive_roster_sources_insert BEFORE INSERT ON employee_archive_roster_sources
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_reference_employee_archive_roster_sources_insert BEFORE INSERT ON employee_archive_roster_sources WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_sources_update AFTER UPDATE ON employee_archive_roster_sources
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_fence_employee_archive_roster_sources_update BEFORE UPDATE ON employee_archive_roster_sources
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_reference_employee_archive_roster_sources_update BEFORE UPDATE ON employee_archive_roster_sources WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_sources_delete AFTER DELETE ON employee_archive_roster_sources
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS employee_archive_roster_members_identity_immutable BEFORE UPDATE OF account_group_id,source_key,source_id,employee_id ON employee_archive_roster_members
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.source_key IS NOT OLD.source_key OR NEW.source_id IS NOT OLD.source_id OR NEW.employee_id IS NOT OLD.employee_id
BEGIN SELECT RAISE(ABORT,'archive_roster_identity_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_members_insert AFTER INSERT ON employee_archive_roster_members
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_fence_employee_archive_roster_members_insert BEFORE INSERT ON employee_archive_roster_members
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_reference_employee_archive_roster_members_insert BEFORE INSERT ON employee_archive_roster_members WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_members_update AFTER UPDATE ON employee_archive_roster_members
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_fence_employee_archive_roster_members_update BEFORE UPDATE ON employee_archive_roster_members
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_reference_employee_archive_roster_members_update BEFORE UPDATE ON employee_archive_roster_members WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS deletion_revision_employee_archive_roster_members_delete AFTER DELETE ON employee_archive_roster_members
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
