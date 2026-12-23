CREATE TABLE probation_roster_candidates (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), source_id TEXT NOT NULL, employee_no TEXT NOT NULL, name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(aliases_json)), department_path TEXT NOT NULL DEFAULT '',
  center_label TEXT NOT NULL DEFAULT '', department_label TEXT NOT NULL DEFAULT '', position TEXT NOT NULL DEFAULT '', hire_date TEXT NOT NULL DEFAULT '',
  web_app TEXT NOT NULL, hr_app TEXT NOT NULL, tenant_key TEXT NOT NULL, web_open_id TEXT NOT NULL DEFAULT '',
  hr_open_id TEXT NOT NULL DEFAULT '', union_id TEXT NOT NULL DEFAULT '', observed_at INTEGER NOT NULL,
  conflict INTEGER NOT NULL DEFAULT 0 CHECK(conflict IN (0,1)), PRIMARY KEY(account_group_id,source_id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_candidates_insert AFTER INSERT ON probation_roster_candidates
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_roster_candidates_insert BEFORE INSERT ON probation_roster_candidates
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_roster_candidates_insert BEFORE INSERT ON probation_roster_candidates WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_candidates_update AFTER UPDATE ON probation_roster_candidates
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_roster_candidates_update BEFORE UPDATE ON probation_roster_candidates
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_roster_candidates_update BEFORE UPDATE ON probation_roster_candidates WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_candidates_delete AFTER DELETE ON probation_roster_candidates
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TABLE probation_roster_links (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), source_id TEXT NOT NULL, employee_id TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,source_id), UNIQUE(account_group_id,employee_id),
  FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_links_insert AFTER INSERT ON probation_roster_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_roster_links_insert BEFORE INSERT ON probation_roster_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_roster_links_insert BEFORE INSERT ON probation_roster_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_links_update AFTER UPDATE ON probation_roster_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_roster_links_update BEFORE UPDATE ON probation_roster_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_roster_links_update BEFORE UPDATE ON probation_roster_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_roster_links_delete AFTER DELETE ON probation_roster_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
