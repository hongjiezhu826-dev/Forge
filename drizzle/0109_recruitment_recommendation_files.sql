ALTER TABLE recruitment_recommendations ADD COLUMN attachment_mode TEXT NOT NULL DEFAULT 'link_only' CHECK(attachment_mode IN('link_only','file'));
--> statement-breakpoint
CREATE TABLE recruitment_recommendation_files (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 delivery_id TEXT NOT NULL, document_id TEXT NOT NULL, original_name TEXT NOT NULL, open_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed','skipped','uncertain')),
 file_key TEXT NOT NULL DEFAULT '', message_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 attempts INTEGER NOT NULL DEFAULT 0, first_attempt_at TEXT NOT NULL DEFAULT '', send_started_at TEXT NOT NULL DEFAULT '',
 available_at TEXT NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '',
 sent_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,delivery_id,document_id),
 FOREIGN KEY(account_group_id,delivery_id) REFERENCES recruitment_recommendation_deliveries(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX recruitment_recommendation_files_dispatch_idx ON recruitment_recommendation_files(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_files_insert AFTER INSERT ON recruitment_recommendation_files
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_files_update AFTER UPDATE ON recruitment_recommendation_files
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_files_delete AFTER DELETE ON recruitment_recommendation_files
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendation_files_insert BEFORE INSERT ON recruitment_recommendation_files
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendation_files_update BEFORE UPDATE ON recruitment_recommendation_files
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendation_files_insert BEFORE INSERT ON recruitment_recommendation_files WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendation_files_update BEFORE UPDATE ON recruitment_recommendation_files WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER recruitment_recommendation_file_identity BEFORE UPDATE ON recruitment_recommendation_files
WHEN NEW.account_group_id<>OLD.account_group_id OR NEW.id<>OLD.id OR NEW.delivery_id<>OLD.delivery_id OR NEW.document_id<>OLD.document_id OR NEW.original_name<>OLD.original_name OR NEW.open_id<>OLD.open_id OR (OLD.file_key<>'' AND NEW.file_key<>OLD.file_key)
BEGIN SELECT RAISE(ABORT,'RECOMMENDATION_FILE_IDENTITY'); END;
