CREATE TABLE administration_request_batches (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,requester_id TEXT NOT NULL,request_json TEXT NOT NULL CHECK(json_valid(request_json)),created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,id) REFERENCES administration_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_request_batch_lines (
 account_group_id TEXT NOT NULL,batch_id TEXT NOT NULL,request_id TEXT NOT NULL,position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 19),
 PRIMARY KEY(account_group_id,request_id),UNIQUE(account_group_id,batch_id,position),
 FOREIGN KEY(account_group_id,batch_id) REFERENCES administration_request_batches(account_group_id,id),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_request_visibility (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,request_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 deleted INTEGER NOT NULL CHECK(deleted IN(0,1)),action TEXT NOT NULL CHECK(action IN('trash_record','restore_record')),
 actor_id TEXT NOT NULL,request_json TEXT NOT NULL CHECK(json_valid(request_json)),deleted_at TEXT NOT NULL,deleted_by TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,request_id,version),
 FOREIGN KEY(account_group_id,request_id) REFERENCES administration_requests(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_visibility_latest ON administration_request_visibility(account_group_id,request_id,version DESC);
--> statement-breakpoint
CREATE TRIGGER administration_request_batches_immutable BEFORE UPDATE ON administration_request_batches BEGIN SELECT RAISE(ABORT,'SUPPLY_ASSOCIATION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batches_insert AFTER INSERT ON administration_request_batches
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_batches_insert BEFORE INSERT ON administration_request_batches
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_batches_insert BEFORE INSERT ON administration_request_batches WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batches_update AFTER UPDATE ON administration_request_batches
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_batches_update BEFORE UPDATE ON administration_request_batches
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_batches_update BEFORE UPDATE ON administration_request_batches WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batches_delete AFTER DELETE ON administration_request_batches
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER administration_request_batch_lines_immutable BEFORE UPDATE ON administration_request_batch_lines BEGIN SELECT RAISE(ABORT,'SUPPLY_ASSOCIATION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batch_lines_insert AFTER INSERT ON administration_request_batch_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_batch_lines_insert BEFORE INSERT ON administration_request_batch_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_batch_lines_insert BEFORE INSERT ON administration_request_batch_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batch_lines_update AFTER UPDATE ON administration_request_batch_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_batch_lines_update BEFORE UPDATE ON administration_request_batch_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_batch_lines_update BEFORE UPDATE ON administration_request_batch_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_batch_lines_delete AFTER DELETE ON administration_request_batch_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER administration_request_visibility_immutable BEFORE UPDATE ON administration_request_visibility BEGIN SELECT RAISE(ABORT,'SUPPLY_ASSOCIATION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_visibility_insert AFTER INSERT ON administration_request_visibility
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_visibility_insert BEFORE INSERT ON administration_request_visibility
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_visibility_insert BEFORE INSERT ON administration_request_visibility WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_visibility_update AFTER UPDATE ON administration_request_visibility
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_request_visibility_update BEFORE UPDATE ON administration_request_visibility
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_request_visibility_update BEFORE UPDATE ON administration_request_visibility WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_request_visibility_delete AFTER DELETE ON administration_request_visibility
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

