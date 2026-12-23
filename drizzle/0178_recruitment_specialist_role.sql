-- Expand the enterprise role check to include recruitment_specialist.
-- Keep membership identities, versions and all dependent rows intact.
-- The migration runner provides a single transaction. Reinstall revision/fence triggers after the copy.
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
CREATE TABLE migration_0178_memberships AS SELECT id,account_group_id,user_id,role,status,version,assigned_by,created_at,updated_at FROM account_group_memberships;
--> statement-breakpoint
DROP TABLE account_group_memberships;
--> statement-breakpoint
CREATE TABLE account_group_memberships (
 id TEXT PRIMARY KEY NOT NULL,
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 user_id TEXT NOT NULL UNIQUE REFERENCES forge_users(id),
 role TEXT NOT NULL CHECK (role IN ('owner','hrvp','hr_specialist','recruitment_specialist','compensation_performance','department_manager','hrbp','admin','member','visitor')),
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','disabled','removed')),
 version INTEGER NOT NULL DEFAULT 1,
 assigned_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(account_group_id,user_id)
);
--> statement-breakpoint
INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,version,assigned_by,created_at,updated_at) SELECT id,account_group_id,user_id,role,status,version,assigned_by,created_at,updated_at FROM migration_0178_memberships;
--> statement-breakpoint
DROP TABLE migration_0178_memberships;
--> statement-breakpoint
CREATE INDEX account_group_memberships_group_idx ON account_group_memberships(account_group_id,status,role);
--> statement-breakpoint
CREATE TRIGGER deletion_fence_account_group_memberships_insert BEFORE INSERT ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_account_group_memberships_update BEFORE UPDATE ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_membership_identity_insert BEFORE INSERT ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role<>'platform_owner')
 AND EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j ON j.id=a.job_id WHERE a.user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_membership_identity_update BEFORE UPDATE ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role<>'platform_owner')
 AND EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j ON j.id=a.job_id WHERE a.user_id=NEW.user_id OR a.user_id=OLD.user_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_memberships_insert BEFORE INSERT ON "account_group_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_memberships_update BEFORE UPDATE ON "account_group_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_account_group_memberships_delete AFTER DELETE ON account_group_memberships
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_account_group_memberships_insert AFTER INSERT ON account_group_memberships
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_account_group_memberships_update AFTER UPDATE ON account_group_memberships
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
