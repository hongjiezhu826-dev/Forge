CREATE TABLE administration_rejections (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, request_id TEXT NOT NULL, notification_delivery_id TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 300), operator_open_id TEXT NOT NULL, operator_name TEXT NOT NULL, confirmed_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '',
 first_attempt_at TEXT NOT NULL DEFAULT '', external_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 destination_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,request_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id),
 FOREIGN KEY(account_group_id,notification_delivery_id) REFERENCES administration_deliveries(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_rejection_queue ON administration_rejections(account_group_id,status,available_at,lease_until);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejections_insert AFTER INSERT ON administration_rejections
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_rejections_insert BEFORE INSERT ON administration_rejections
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_rejections_insert BEFORE INSERT ON administration_rejections WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejections_update AFTER UPDATE ON administration_rejections
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_rejections_update BEFORE UPDATE ON administration_rejections
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_rejections_update BEFORE UPDATE ON administration_rejections WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejections_delete AFTER DELETE ON administration_rejections
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;


--> statement-breakpoint
CREATE TRIGGER administration_rejection_immutable BEFORE UPDATE ON administration_rejections
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.request_id IS NOT OLD.request_id
 OR NEW.reason IS NOT OLD.reason OR NEW.operator_open_id IS NOT OLD.operator_open_id OR NEW.operator_name IS NOT OLD.operator_name
 OR NEW.confirmed_at IS NOT OLD.confirmed_at OR NEW.notification_delivery_id IS NOT OLD.notification_delivery_id
 OR NEW.destination_json IS NOT OLD.destination_json OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT,'SUPPLY_REJECTION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE administration_rejection_lines (
 account_group_id TEXT NOT NULL, request_id TEXT NOT NULL, rejection_id TEXT NOT NULL, movement_id TEXT NOT NULL,
 PRIMARY KEY(account_group_id,request_id), UNIQUE(account_group_id,movement_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id),
 FOREIGN KEY(account_group_id,rejection_id) REFERENCES administration_rejections(account_group_id,id),
 FOREIGN KEY(account_group_id,movement_id) REFERENCES administration_stock_movements(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER administration_rejection_line_immutable BEFORE UPDATE ON administration_rejection_lines
BEGIN SELECT RAISE(ABORT,'SUPPLY_REJECTION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_rejected_fulfillment BEFORE UPDATE OF status ON administration_requests
WHEN NEW.status='fulfilled' AND EXISTS(SELECT 1 FROM administration_rejection_lines l WHERE l.account_group_id=NEW.account_group_id AND l.request_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'SUPPLY_ALREADY_REJECTED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejection_lines_insert AFTER INSERT ON administration_rejection_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_rejection_lines_insert BEFORE INSERT ON administration_rejection_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_rejection_lines_insert BEFORE INSERT ON administration_rejection_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejection_lines_update AFTER UPDATE ON administration_rejection_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_rejection_lines_update BEFORE UPDATE ON administration_rejection_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_rejection_lines_update BEFORE UPDATE ON administration_rejection_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_rejection_lines_delete AFTER DELETE ON administration_rejection_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
