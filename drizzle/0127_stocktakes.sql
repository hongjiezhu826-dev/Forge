-- Stocktake sheets and their item lines. Creating a sheet snapshots the book quantity;
-- submitting writes one adjustment movement per counted difference. Identity columns are
-- immutable, only counts, notes, status and the submit receipt may change.
CREATE TABLE administration_stocktakes (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'counting' CHECK(status IN ('counting','submitted')),
 note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300),
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, request_json TEXT NOT NULL CHECK(json_valid(request_json)),
 submit_id TEXT NOT NULL DEFAULT '', submit_request_json TEXT NOT NULL DEFAULT '',
 submitted_at TEXT NOT NULL DEFAULT '', submitted_by TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1 CHECK(typeof(version)='integer' AND version>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX administration_stocktake_status ON administration_stocktakes(account_group_id,status,created_at DESC);
--> statement-breakpoint
CREATE TABLE administration_stocktake_lines (
 account_group_id TEXT NOT NULL, stocktake_id TEXT NOT NULL, item_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 499),
 item_name TEXT NOT NULL, specification TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL,
 book_quantity INTEGER CHECK(book_quantity IS NULL OR (typeof(book_quantity)='integer' AND book_quantity BETWEEN 0 AND 99999999)),
 book_version INTEGER NOT NULL CHECK(typeof(book_version)='integer' AND book_version>=1),
 counted_quantity INTEGER CHECK(counted_quantity IS NULL OR (typeof(counted_quantity)='integer' AND counted_quantity BETWEEN 0 AND 99999999)),
 note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=200),
 PRIMARY KEY(account_group_id,stocktake_id,item_id),
 FOREIGN KEY(account_group_id,stocktake_id) REFERENCES administration_stocktakes(account_group_id,id),
 FOREIGN KEY(account_group_id,item_id) REFERENCES administration_items(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER administration_stocktake_immutable BEFORE UPDATE ON administration_stocktakes
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.note IS NOT OLD.note
 OR NEW.actor_id IS NOT OLD.actor_id OR NEW.actor_name IS NOT OLD.actor_name
 OR NEW.request_json IS NOT OLD.request_json OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT,'SUPPLY_STOCKTAKE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_stocktake_submitted_guard BEFORE UPDATE OF status ON administration_stocktakes
WHEN OLD.status='submitted' AND NEW.status<>OLD.status
BEGIN SELECT RAISE(ABORT,'SUPPLY_STOCKTAKE_SUBMITTED'); END;
--> statement-breakpoint
CREATE TRIGGER administration_stocktake_line_immutable BEFORE UPDATE ON administration_stocktake_lines
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.stocktake_id IS NOT OLD.stocktake_id
 OR NEW.item_id IS NOT OLD.item_id OR NEW.position IS NOT OLD.position OR NEW.item_name IS NOT OLD.item_name
 OR NEW.specification IS NOT OLD.specification OR NEW.unit IS NOT OLD.unit
 OR NEW.book_quantity IS NOT OLD.book_quantity OR NEW.book_version IS NOT OLD.book_version
BEGIN SELECT RAISE(ABORT,'SUPPLY_STOCKTAKE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktakes_insert AFTER INSERT ON administration_stocktakes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktakes_insert BEFORE INSERT ON administration_stocktakes
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktakes_insert BEFORE INSERT ON administration_stocktakes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktakes_update AFTER UPDATE ON administration_stocktakes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktakes_update BEFORE UPDATE ON administration_stocktakes
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktakes_update BEFORE UPDATE ON administration_stocktakes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktakes_delete AFTER DELETE ON administration_stocktakes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_lines_insert AFTER INSERT ON administration_stocktake_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktake_lines_insert BEFORE INSERT ON administration_stocktake_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktake_lines_insert BEFORE INSERT ON administration_stocktake_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_lines_update AFTER UPDATE ON administration_stocktake_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktake_lines_update BEFORE UPDATE ON administration_stocktake_lines
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktake_lines_update BEFORE UPDATE ON administration_stocktake_lines WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_lines_delete AFTER DELETE ON administration_stocktake_lines
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
