ALTER TABLE administration_items ADD COLUMN item_type TEXT NOT NULL DEFAULT 'office' CHECK(item_type IN('office','laptop','monitor','memory','desktop'));
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN handler_kind TEXT NOT NULL DEFAULT 'office' CHECK(handler_kind IN('office','it'));
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN processing_anchor_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_purchase_requests ADD COLUMN handler_kind TEXT NOT NULL DEFAULT 'office' CHECK(handler_kind IN('office','it'));
--> statement-breakpoint
CREATE INDEX administration_request_processing_group ON administration_requests(account_group_id,processing_anchor_id);
--> statement-breakpoint
CREATE TRIGGER administration_request_handler_immutable BEFORE UPDATE ON administration_requests
WHEN OLD.handler_kind<>NEW.handler_kind OR OLD.processing_anchor_id<>NEW.processing_anchor_id
BEGIN SELECT RAISE(ABORT,'SUPPLY_HANDLER_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_purchase_handler_immutable BEFORE UPDATE ON administration_purchase_requests
WHEN OLD.handler_kind<>NEW.handler_kind
BEGIN SELECT RAISE(ABORT,'SUPPLY_HANDLER_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE administration_handler_settings (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),warehouse_id TEXT NOT NULL CHECK(warehouse_id IN('cn','th')),
 handler_kind TEXT NOT NULL CHECK(handler_kind IN('office','it')),
 recipient_name TEXT NOT NULL,recipient_open_id TEXT NOT NULL,recipient_user_id TEXT NOT NULL DEFAULT '',recipient_employee_id TEXT NOT NULL DEFAULT '',
 app_id TEXT NOT NULL,tenant_key TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),updated_at TEXT NOT NULL,updated_by TEXT NOT NULL,
 PRIMARY KEY(account_group_id,warehouse_id,handler_kind)
);
--> statement-breakpoint
CREATE TRIGGER administration_handler_settings_identity BEFORE UPDATE ON administration_handler_settings
WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.warehouse_id<>NEW.warehouse_id OR OLD.handler_kind<>NEW.handler_kind
BEGIN SELECT RAISE(ABORT,'SUPPLY_HANDLER_IDENTITY'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_handler_settings_insert AFTER INSERT ON administration_handler_settings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_handler_settings_insert BEFORE INSERT ON administration_handler_settings WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_handler_settings_insert BEFORE INSERT ON administration_handler_settings WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_handler_settings_update AFTER UPDATE ON administration_handler_settings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_handler_settings_update BEFORE UPDATE ON administration_handler_settings WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_handler_settings_update BEFORE UPDATE ON administration_handler_settings WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_handler_settings_delete AFTER DELETE ON administration_handler_settings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
