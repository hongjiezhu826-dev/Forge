CREATE TABLE administration_preferences (
 account_group_id TEXT NOT NULL,principal_id TEXT NOT NULL,employee_id TEXT NOT NULL DEFAULT '',
 locale TEXT NOT NULL DEFAULT 'zh' CHECK(locale IN('zh','th','vi')),
 warehouse_id TEXT CHECK(warehouse_id IS NULL OR warehouse_id IN('cn','th')),
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,principal_id),FOREIGN KEY(account_group_id) REFERENCES account_groups(id)
);
--> statement-breakpoint
CREATE INDEX administration_preferences_employee ON administration_preferences(account_group_id,employee_id);
--> statement-breakpoint
CREATE TRIGGER administration_preferences_identity BEFORE UPDATE ON administration_preferences WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.principal_id<>NEW.principal_id BEGIN SELECT RAISE(ABORT,'SUPPLY_PREFERENCE_IDENTITY'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_preferences_insert AFTER INSERT ON administration_preferences BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_preferences_insert BEFORE INSERT ON administration_preferences WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_preferences_insert BEFORE INSERT ON administration_preferences WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_preferences_update AFTER UPDATE ON administration_preferences BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_preferences_update BEFORE UPDATE ON administration_preferences WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_preferences_update BEFORE UPDATE ON administration_preferences WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_preferences_delete AFTER DELETE ON administration_preferences BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
