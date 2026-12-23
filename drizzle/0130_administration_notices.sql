CREATE TABLE administration_fulfillment_notices (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,request_id TEXT NOT NULL,
 notice_text TEXT NOT NULL CHECK(length(notice_text)<=4000),destination_json TEXT NOT NULL CHECK(json_valid(destination_json)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(typeof(attempts)='integer' AND attempts BETWEEN 0 AND 8),
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',
 external_id TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,request_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_purchase_requests (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,actor_id TEXT NOT NULL,request_key TEXT NOT NULL,
 request_json TEXT NOT NULL CHECK(json_valid(request_json) AND length(request_json)<=4000),
 notice_text TEXT NOT NULL CHECK(length(notice_text)<=4000),destination_json TEXT NOT NULL CHECK(json_valid(destination_json)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(typeof(attempts)='integer' AND attempts BETWEEN 0 AND 8),
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',
 external_id TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,request_key)
);
--> statement-breakpoint
CREATE INDEX administration_fulfillment_notices_pending ON administration_fulfillment_notices(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER administration_fulfillment_notices_immutable BEFORE UPDATE ON administration_fulfillment_notices WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.created_at<>NEW.created_at OR OLD.request_id<>NEW.request_id OR OLD.notice_text<>NEW.notice_text OR OLD.destination_json<>NEW.destination_json BEGIN SELECT RAISE(ABORT,'SUPPLY_NOTICE_IDENTITY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_fulfillment_notices_insert AFTER INSERT ON administration_fulfillment_notices BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_fulfillment_notices_insert BEFORE INSERT ON administration_fulfillment_notices WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_fulfillment_notices_insert BEFORE INSERT ON administration_fulfillment_notices WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_fulfillment_notices_update AFTER UPDATE ON administration_fulfillment_notices BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_fulfillment_notices_update BEFORE UPDATE ON administration_fulfillment_notices WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_fulfillment_notices_update BEFORE UPDATE ON administration_fulfillment_notices WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_fulfillment_notices_delete AFTER DELETE ON administration_fulfillment_notices BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE INDEX administration_purchase_requests_pending ON administration_purchase_requests(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER administration_purchase_requests_immutable BEFORE UPDATE ON administration_purchase_requests WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.created_at<>NEW.created_at OR OLD.actor_id<>NEW.actor_id OR OLD.request_key<>NEW.request_key OR OLD.request_json<>NEW.request_json OR OLD.notice_text<>NEW.notice_text OR OLD.destination_json<>NEW.destination_json BEGIN SELECT RAISE(ABORT,'SUPPLY_NOTICE_IDENTITY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_requests_insert AFTER INSERT ON administration_purchase_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_requests_insert BEFORE INSERT ON administration_purchase_requests WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_requests_insert BEFORE INSERT ON administration_purchase_requests WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_requests_update AFTER UPDATE ON administration_purchase_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_requests_update BEFORE UPDATE ON administration_purchase_requests WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_requests_update BEFORE UPDATE ON administration_purchase_requests WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_requests_delete AFTER DELETE ON administration_purchase_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
