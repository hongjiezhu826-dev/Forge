CREATE TABLE administration_settings (
 account_group_id TEXT PRIMARY KEY NOT NULL REFERENCES account_groups(id),
 recipient_name TEXT NOT NULL DEFAULT '', recipient_open_id TEXT NOT NULL DEFAULT '', recipient_user_id TEXT NOT NULL DEFAULT '', recipient_employee_id TEXT NOT NULL DEFAULT '',
 app_id TEXT NOT NULL DEFAULT '', tenant_key TEXT NOT NULL DEFAULT '',
 base_app_token TEXT NOT NULL DEFAULT '', base_table_id TEXT NOT NULL DEFAULT '', base_url TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE administration_items (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 name TEXT NOT NULL, specification TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_requests (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 requester_id TEXT NOT NULL, requester_username TEXT NOT NULL, requester_name TEXT NOT NULL,
 item_id TEXT NOT NULL, item_version INTEGER NOT NULL, item_name TEXT NOT NULL, specification TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 9999), note TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','fulfilled')), created_at TEXT NOT NULL,
 fulfilled_at TEXT NOT NULL DEFAULT '', fulfilled_by TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id), FOREIGN KEY(account_group_id,item_id) REFERENCES administration_items(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_requests_user_time ON administration_requests(account_group_id,requester_id,created_at DESC,id);
--> statement-breakpoint
CREATE TABLE administration_deliveries (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, request_id TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('notification','ledger')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '',
 first_attempt_at TEXT NOT NULL DEFAULT '', external_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 destination_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,request_id,channel),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_delivery_queue ON administration_deliveries(status,available_at,lease_until);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_settings_insert AFTER INSERT ON administration_settings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_settings_insert BEFORE INSERT ON administration_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_settings_insert BEFORE INSERT ON administration_settings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_settings_update AFTER UPDATE ON administration_settings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_settings_update BEFORE UPDATE ON administration_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_settings_update BEFORE UPDATE ON administration_settings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_settings_delete AFTER DELETE ON administration_settings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_items_insert AFTER INSERT ON administration_items
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_items_insert BEFORE INSERT ON administration_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_items_insert BEFORE INSERT ON administration_items WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_items_update AFTER UPDATE ON administration_items
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_items_update BEFORE UPDATE ON administration_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_items_update BEFORE UPDATE ON administration_items WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_items_delete AFTER DELETE ON administration_items
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_requests_insert AFTER INSERT ON administration_requests
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_requests_insert BEFORE INSERT ON administration_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_requests_insert BEFORE INSERT ON administration_requests WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_requests_update AFTER UPDATE ON administration_requests
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_requests_update BEFORE UPDATE ON administration_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_requests_update BEFORE UPDATE ON administration_requests WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_requests_delete AFTER DELETE ON administration_requests
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_deliveries_insert AFTER INSERT ON administration_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_deliveries_insert BEFORE INSERT ON administration_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_deliveries_insert BEFORE INSERT ON administration_deliveries WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_deliveries_update AFTER UPDATE ON administration_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_deliveries_update BEFORE UPDATE ON administration_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_deliveries_update BEFORE UPDATE ON administration_deliveries WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_deliveries_delete AFTER DELETE ON administration_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
