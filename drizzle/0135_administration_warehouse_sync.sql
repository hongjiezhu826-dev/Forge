CREATE TABLE administration_item_registrations (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,item_id TEXT NOT NULL,item_json TEXT NOT NULL CHECK(json_valid(item_json)),
 destination_json TEXT NOT NULL CHECK(json_valid(destination_json)),source_record_id TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),attempts INTEGER NOT NULL DEFAULT 0,
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,item_id),FOREIGN KEY(account_group_id,item_id) REFERENCES administration_items(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_warehouse_adjustments (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,movement_id TEXT NOT NULL,destination_json TEXT NOT NULL CHECK(json_valid(destination_json)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),attempts INTEGER NOT NULL DEFAULT 0,
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',external_id TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,movement_id),FOREIGN KEY(account_group_id,movement_id) REFERENCES administration_stock_movements(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_item_registrations_pending ON administration_item_registrations(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER administration_item_registrations_immutable BEFORE UPDATE ON administration_item_registrations WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.destination_json<>NEW.destination_json OR OLD.created_at<>NEW.created_at OR OLD.item_id<>NEW.item_id OR OLD.item_json<>NEW.item_json BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_SYNC_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_item_registrations_insert AFTER INSERT ON administration_item_registrations BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_item_registrations_insert BEFORE INSERT ON administration_item_registrations WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_item_registrations_insert BEFORE INSERT ON administration_item_registrations WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_item_registrations_update AFTER UPDATE ON administration_item_registrations BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_item_registrations_update BEFORE UPDATE ON administration_item_registrations WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_item_registrations_update BEFORE UPDATE ON administration_item_registrations WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_item_registrations_delete AFTER DELETE ON administration_item_registrations BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE INDEX administration_warehouse_adjustments_pending ON administration_warehouse_adjustments(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER administration_warehouse_adjustments_immutable BEFORE UPDATE ON administration_warehouse_adjustments WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.destination_json<>NEW.destination_json OR OLD.created_at<>NEW.created_at OR OLD.movement_id<>NEW.movement_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_SYNC_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouse_adjustments_insert AFTER INSERT ON administration_warehouse_adjustments BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_warehouse_adjustments_insert BEFORE INSERT ON administration_warehouse_adjustments WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_warehouse_adjustments_insert BEFORE INSERT ON administration_warehouse_adjustments WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouse_adjustments_update AFTER UPDATE ON administration_warehouse_adjustments BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_warehouse_adjustments_update BEFORE UPDATE ON administration_warehouse_adjustments WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_warehouse_adjustments_update BEFORE UPDATE ON administration_warehouse_adjustments WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouse_adjustments_delete AFTER DELETE ON administration_warehouse_adjustments BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
