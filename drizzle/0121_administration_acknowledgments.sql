CREATE TABLE administration_acknowledgments (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, request_id TEXT NOT NULL, notification_delivery_id TEXT NOT NULL,
 operator_open_id TEXT NOT NULL, operator_name TEXT NOT NULL, confirmed_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '',
 first_attempt_at TEXT NOT NULL DEFAULT '', external_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 destination_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,request_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id),
 FOREIGN KEY(account_group_id,notification_delivery_id) REFERENCES administration_deliveries(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_acknowledgment_queue ON administration_acknowledgments(account_group_id,status,available_at,lease_until);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_acknowledgments_insert AFTER INSERT ON administration_acknowledgments
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_acknowledgments_insert BEFORE INSERT ON administration_acknowledgments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_acknowledgments_insert BEFORE INSERT ON administration_acknowledgments WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_acknowledgments_update AFTER UPDATE ON administration_acknowledgments
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_acknowledgments_update BEFORE UPDATE ON administration_acknowledgments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_acknowledgments_update BEFORE UPDATE ON administration_acknowledgments WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_acknowledgments_delete AFTER DELETE ON administration_acknowledgments
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;

