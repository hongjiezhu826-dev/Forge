-- Statistics restart from an insertion checkpoint; inventory, claims and quotas are preserved.
CREATE TABLE administration_statistics_resets (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,
 request_sequence INTEGER NOT NULL CHECK(typeof(request_sequence)='integer' AND request_sequence>=0),
 created_at TEXT NOT NULL,PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER administration_statistics_resets_immutable BEFORE UPDATE ON administration_statistics_resets
BEGIN SELECT RAISE(ABORT,'SUPPLY_STATISTICS_RESET_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_statistics_resets_insert AFTER INSERT ON administration_statistics_resets
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_statistics_resets_insert BEFORE INSERT ON administration_statistics_resets
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_statistics_resets_insert BEFORE INSERT ON administration_statistics_resets WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_statistics_resets_update AFTER UPDATE ON administration_statistics_resets
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_statistics_resets_update BEFORE UPDATE ON administration_statistics_resets
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_statistics_resets_update BEFORE UPDATE ON administration_statistics_resets WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_statistics_resets_delete AFTER DELETE ON administration_statistics_resets
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
