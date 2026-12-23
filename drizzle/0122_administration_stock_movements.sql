-- Existing balances are retained without fabricating historical inbound events.
CREATE TABLE administration_stock_movements (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 item_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('inbound','adjustment','archive','metadata')),
 delta INTEGER NOT NULL CHECK(typeof(delta)='integer' AND delta BETWEEN -99999999 AND 99999999),
 stock_before INTEGER CHECK(stock_before IS NULL OR (typeof(stock_before)='integer' AND stock_before BETWEEN 0 AND 99999999)),
 stock_after INTEGER CHECK(stock_after IS NULL OR (typeof(stock_after)='integer' AND stock_after BETWEEN 0 AND 99999999)),
 item_name TEXT NOT NULL, specification TEXT NOT NULL, unit TEXT NOT NULL,
 occurred_at TEXT NOT NULL, operator_id TEXT NOT NULL, operator_name TEXT NOT NULL, operator_username TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '', request_json TEXT NOT NULL CHECK(json_valid(request_json)),
 status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','failed','none')),
 attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '',
 first_attempt_at TEXT NOT NULL DEFAULT '', external_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 destination_json TEXT NOT NULL CHECK(json_valid(destination_json)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), FOREIGN KEY(account_group_id,item_id) REFERENCES administration_items(account_group_id,id),
 CHECK((kind='inbound' AND delta>0 AND stock_after IS NOT NULL AND stock_after=COALESCE(stock_before,0)+delta AND status<>'none')
 OR (kind='adjustment' AND delta<=0 AND stock_after IS NOT NULL AND stock_after=COALESCE(stock_before,0)+delta AND status='none')
 OR (kind IN ('archive','metadata') AND delta=0 AND stock_after IS stock_before AND status='none'))
);
--> statement-breakpoint
CREATE INDEX administration_stock_movement_history ON administration_stock_movements(account_group_id,item_id,occurred_at DESC,id DESC);
--> statement-breakpoint
CREATE INDEX administration_stock_movement_queue ON administration_stock_movements(account_group_id,status,available_at,lease_until);
--> statement-breakpoint
CREATE UNIQUE INDEX administration_stock_movement_archive ON administration_stock_movements(account_group_id,item_id) WHERE kind='archive';
--> statement-breakpoint
CREATE TRIGGER administration_stock_movement_immutable BEFORE UPDATE ON administration_stock_movements
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.item_id IS NOT OLD.item_id OR NEW.kind IS NOT OLD.kind
 OR NEW.delta IS NOT OLD.delta OR NEW.stock_before IS NOT OLD.stock_before OR NEW.stock_after IS NOT OLD.stock_after
 OR NEW.item_name IS NOT OLD.item_name OR NEW.specification IS NOT OLD.specification OR NEW.unit IS NOT OLD.unit
 OR NEW.occurred_at IS NOT OLD.occurred_at OR NEW.operator_id IS NOT OLD.operator_id OR NEW.operator_name IS NOT OLD.operator_name
 OR NEW.operator_username IS NOT OLD.operator_username OR NEW.note IS NOT OLD.note OR NEW.request_json IS NOT OLD.request_json
 OR NEW.destination_json IS NOT OLD.destination_json OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT,'SUPPLY_MOVEMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_movements_insert AFTER INSERT ON administration_stock_movements
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stock_movements_insert BEFORE INSERT ON administration_stock_movements
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stock_movements_insert BEFORE INSERT ON administration_stock_movements WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_movements_update AFTER UPDATE ON administration_stock_movements
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stock_movements_update BEFORE UPDATE ON administration_stock_movements
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stock_movements_update BEFORE UPDATE ON administration_stock_movements WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_movements_delete AFTER DELETE ON administration_stock_movements
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
