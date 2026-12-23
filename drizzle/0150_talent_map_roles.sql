CREATE TABLE tm_roles (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
  org_position_id TEXT NOT NULL, center_id TEXT NOT NULL, department_id TEXT NOT NULL,
  title TEXT NOT NULL, center_name TEXT NOT NULL, department_name TEXT NOT NULL, standard TEXT NOT NULL,
  owner_username TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0), updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,org_position_id)
);
--> statement-breakpoint
CREATE TABLE tm_role_members (
  account_group_id TEXT NOT NULL, role_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('internal','external')),
  username TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY(account_group_id,role_id,kind,username),
  FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_role_positions (
  account_group_id TEXT NOT NULL, role_id TEXT NOT NULL, position_id TEXT NOT NULL,
  PRIMARY KEY(account_group_id,role_id,position_id), FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_role_versions (
  account_group_id TEXT NOT NULL, role_id TEXT NOT NULL, version INTEGER NOT NULL, snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  actor_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,role_id,version),
  FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_handoffs (
  account_group_id TEXT NOT NULL, id TEXT NOT NULL, role_id TEXT NOT NULL, recipient TEXT NOT NULL, requested_by TEXT NOT NULL,
  due_on TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','done')), result TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id),
  FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_commands (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), actor_id TEXT NOT NULL, request_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL, entity_id TEXT NOT NULL, entity_version INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,actor_id,request_id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_roles_insert AFTER INSERT ON tm_roles
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_roles_insert BEFORE INSERT ON tm_roles
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_roles_insert BEFORE INSERT ON tm_roles WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_roles_update AFTER UPDATE ON tm_roles
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_roles_update BEFORE UPDATE ON tm_roles
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_roles_update BEFORE UPDATE ON tm_roles WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_roles_delete AFTER DELETE ON tm_roles
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_members_insert AFTER INSERT ON tm_role_members
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_members_insert BEFORE INSERT ON tm_role_members
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_members_insert BEFORE INSERT ON tm_role_members WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_members_update AFTER UPDATE ON tm_role_members
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_members_update BEFORE UPDATE ON tm_role_members
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_members_update BEFORE UPDATE ON tm_role_members WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_members_delete AFTER DELETE ON tm_role_members
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_positions_insert AFTER INSERT ON tm_role_positions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_positions_insert BEFORE INSERT ON tm_role_positions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_positions_insert BEFORE INSERT ON tm_role_positions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_positions_update AFTER UPDATE ON tm_role_positions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_positions_update BEFORE UPDATE ON tm_role_positions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_positions_update BEFORE UPDATE ON tm_role_positions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_positions_delete AFTER DELETE ON tm_role_positions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_versions_insert AFTER INSERT ON tm_role_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_versions_insert BEFORE INSERT ON tm_role_versions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_versions_insert BEFORE INSERT ON tm_role_versions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_versions_update AFTER UPDATE ON tm_role_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_role_versions_update BEFORE UPDATE ON tm_role_versions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_role_versions_update BEFORE UPDATE ON tm_role_versions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_role_versions_delete AFTER DELETE ON tm_role_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_commands_insert AFTER INSERT ON tm_commands
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_commands_insert BEFORE INSERT ON tm_commands
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_commands_insert BEFORE INSERT ON tm_commands WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_commands_update AFTER UPDATE ON tm_commands
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_commands_update BEFORE UPDATE ON tm_commands
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_commands_update BEFORE UPDATE ON tm_commands WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_commands_delete AFTER DELETE ON tm_commands
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_handoffs_insert AFTER INSERT ON tm_handoffs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_handoffs_insert BEFORE INSERT ON tm_handoffs
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_handoffs_insert BEFORE INSERT ON tm_handoffs WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_handoffs_update AFTER UPDATE ON tm_handoffs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_handoffs_update BEFORE UPDATE ON tm_handoffs
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_handoffs_update BEFORE UPDATE ON tm_handoffs WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_handoffs_delete AFTER DELETE ON tm_handoffs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
