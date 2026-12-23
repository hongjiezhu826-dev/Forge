CREATE TABLE administration_purchase_decisions (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,request_id TEXT NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN('accepted','rejected')),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 300),
 operator_id TEXT NOT NULL,operator_name TEXT NOT NULL,decided_at TEXT NOT NULL,
 notice_text TEXT NOT NULL CHECK(length(notice_text)<=2000),destination_json TEXT NOT NULL CHECK(json_valid(destination_json)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(typeof(attempts)='integer' AND attempts BETWEEN 0 AND 8),
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',
 external_id TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,request_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_purchase_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_purchase_decisions_pending ON administration_purchase_decisions(account_group_id,status,available_at);
--> statement-breakpoint
CREATE TRIGGER administration_purchase_decisions_immutable BEFORE UPDATE ON administration_purchase_decisions WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.request_id<>NEW.request_id OR OLD.decision<>NEW.decision OR OLD.reason<>NEW.reason OR OLD.operator_id<>NEW.operator_id OR OLD.operator_name<>NEW.operator_name OR OLD.decided_at<>NEW.decided_at OR OLD.notice_text<>NEW.notice_text OR OLD.destination_json<>NEW.destination_json OR OLD.created_at<>NEW.created_at BEGIN SELECT RAISE(ABORT,'SUPPLY_PURCHASE_DECISION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_decisions_insert AFTER INSERT ON administration_purchase_decisions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_decisions_insert BEFORE INSERT ON administration_purchase_decisions WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_decisions_insert BEFORE INSERT ON administration_purchase_decisions WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_decisions_update AFTER UPDATE ON administration_purchase_decisions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_decisions_update BEFORE UPDATE ON administration_purchase_decisions WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_decisions_update BEFORE UPDATE ON administration_purchase_decisions WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_decisions_delete AFTER DELETE ON administration_purchase_decisions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
