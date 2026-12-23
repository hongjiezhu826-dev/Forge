-- A receipt captures the rows visible at confirmation time without deleting accounting data.
CREATE TABLE administration_cleanup_operations (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('trash','audit')),
 actor_id TEXT NOT NULL, boundaries_json TEXT NOT NULL CHECK(json_valid(boundaries_json)),
 preview_count INTEGER NOT NULL CHECK(preview_count>=0), affected_count INTEGER NOT NULL DEFAULT 0 CHECK(affected_count>=0),
 created_at TEXT NOT NULL, completed_at TEXT NOT NULL DEFAULT '', PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_cleanup_scope ON administration_cleanup_operations(account_group_id,kind,completed_at);
--> statement-breakpoint
CREATE TRIGGER administration_cleanup_immutable BEFORE UPDATE ON administration_cleanup_operations
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.kind IS NOT OLD.kind
 OR NEW.actor_id IS NOT OLD.actor_id OR NEW.boundaries_json IS NOT OLD.boundaries_json
 OR NEW.preview_count IS NOT OLD.preview_count OR NEW.created_at IS NOT OLD.created_at OR OLD.completed_at<>''
BEGIN SELECT RAISE(ABORT,'SUPPLY_CLEANUP_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_cleanup_operations_insert AFTER INSERT ON administration_cleanup_operations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_cleanup_operations_insert BEFORE INSERT ON administration_cleanup_operations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_cleanup_operations_insert BEFORE INSERT ON administration_cleanup_operations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_cleanup_operations_update AFTER UPDATE ON administration_cleanup_operations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_cleanup_operations_update BEFORE UPDATE ON administration_cleanup_operations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_cleanup_operations_update BEFORE UPDATE ON administration_cleanup_operations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_cleanup_operations_delete AFTER DELETE ON administration_cleanup_operations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
