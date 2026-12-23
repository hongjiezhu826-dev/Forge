CREATE TABLE administration_purchase_submissions (
 account_group_id TEXT NOT NULL,
 submission_id TEXT NOT NULL,
 request_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 PRIMARY KEY(account_group_id,submission_id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_purchase_requests(account_group_id,id) ON DELETE CASCADE,
 CHECK((submission_id=request_id AND payload_hash='') OR
       (submission_id<>request_id AND length(payload_hash)=64 AND payload_hash NOT GLOB '*[^0-9a-f]*'))
);
--> statement-breakpoint
CREATE INDEX administration_purchase_submissions_request ON administration_purchase_submissions(account_group_id,request_id);
--> statement-breakpoint
-- The canonical row already contains its immutable requester, warehouse and full input.
INSERT INTO administration_purchase_submissions(account_group_id,submission_id,request_id,payload_hash)
SELECT account_group_id,id,id,'' FROM administration_purchase_requests;
--> statement-breakpoint
-- Covers writers from the previous release during a rolling update. A UUID already
-- bound to a different purchase aborts the insert instead of creating a second order.
CREATE TRIGGER administration_purchase_register_submission AFTER INSERT ON administration_purchase_requests
BEGIN INSERT INTO administration_purchase_submissions(account_group_id,submission_id,request_id,payload_hash)
 VALUES(NEW.account_group_id,NEW.id,NEW.id,''); END;
--> statement-breakpoint
CREATE TRIGGER administration_purchase_submission_immutable BEFORE UPDATE ON administration_purchase_submissions
BEGIN SELECT RAISE(ABORT,'SUPPLY_PURCHASE_SUBMISSION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_submissions_insert AFTER INSERT ON administration_purchase_submissions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_submissions_insert BEFORE INSERT ON administration_purchase_submissions WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_submissions_insert BEFORE INSERT ON administration_purchase_submissions WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_submissions_update AFTER UPDATE ON administration_purchase_submissions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_purchase_submissions_update BEFORE UPDATE ON administration_purchase_submissions WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_purchase_submissions_update BEFORE UPDATE ON administration_purchase_submissions WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_purchase_submissions_delete AFTER DELETE ON administration_purchase_submissions BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
