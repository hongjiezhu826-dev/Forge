ALTER TABLE account_group_deletion_previews ADD COLUMN inventory_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(inventory_json));
--> statement-breakpoint
CREATE TRIGGER deletion_revision_file_io_insert AFTER INSERT ON account_group_file_io
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.target_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_file_io_update AFTER UPDATE ON account_group_file_io
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.target_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_file_io_insert BEFORE INSERT ON account_group_file_io
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.target_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
