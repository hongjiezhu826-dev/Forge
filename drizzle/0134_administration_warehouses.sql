-- Warehouse is a business boundary; changing display language never rewrites existing records.
CREATE TABLE administration_warehouses (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL CHECK(id IN ('cn','th')),
 name TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 base_app_token TEXT NOT NULL DEFAULT '',inventory_table_id TEXT NOT NULL DEFAULT '',
 inbound_table_id TEXT NOT NULL DEFAULT '',outbound_table_id TEXT NOT NULL DEFAULT '',base_url TEXT NOT NULL DEFAULT '',
 ledger_kind TEXT NOT NULL DEFAULT 'legacy' CHECK(ledger_kind IN ('legacy','linked')),
 field_mapping_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(field_mapping_json)),version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
INSERT INTO administration_warehouses(account_group_id,id,name,created_at,updated_at)
 SELECT id,'cn','中国物资库',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM account_groups;
--> statement-breakpoint
INSERT INTO administration_warehouses(account_group_id,id,name,base_app_token,inventory_table_id,inbound_table_id,outbound_table_id,base_url,ledger_kind,field_mapping_json,created_at,updated_at)
 SELECT id,'th','泰国物资库','','','','','','linked','{"inventory":{"safety":"สต็อกขั้นต่ำ / 安全库存","key":"FORGE物品编号","code":"รหัสสินค้า / 物料编码","name":"ชื่อสินค้า / 物资名称","stock":"จำนวนสต็อก / 库存数量","remaining":"สต็อกคงเหลือ / 库存余数","unit":"หน่วยนับ / 单位","specification":"ข้อมูลจำเพาะ / 规格","category":"ประเภทสินค้า / 物资类别"},"inbound":{"key":"FORGE流水号","date":"วันที่รับเข้า / 入库日期","item":"รหัสสินค้าที่รับเข้า / 入库物料编码","quantity":"จำนวนรับเข้า / 入库数量","note":"FORGE备注","person":"FORGE操作人"},"outbound":{"key":"FORGE流水号","date":"วันที่เบิกออก / 出库日期","item":"รหัสสินค้าที่เบิกออก / 出库物料编码","quantity":"จำนวนเบิกออก / 出库数量","note":"FORGE用途","person":"FORGE领用人"}}',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM account_groups WHERE id='ag_example';
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_items_warehouse_scope ON administration_items(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_items_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_items
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_requests_warehouse_scope ON administration_requests(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_requests_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_requests
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_stock_movements ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_stock_movements_warehouse_scope ON administration_stock_movements(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_stock_movements_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_stock_movements
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_request_batches ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_request_batches_warehouse_scope ON administration_request_batches(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_request_batches_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_request_batches
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_purchase_requests ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_purchase_requests_warehouse_scope ON administration_purchase_requests(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_purchase_requests_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_purchase_requests
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_stocktakes ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_stocktakes_warehouse_scope ON administration_stocktakes(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_stocktakes_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_stocktakes
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_monthly_limits ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_monthly_limits_warehouse_scope ON administration_monthly_limits(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_monthly_limits_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_monthly_limits
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_statistics_resets ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_statistics_resets_warehouse_scope ON administration_statistics_resets(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_statistics_resets_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_statistics_resets
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_cleanup_operations ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th'));
--> statement-breakpoint
CREATE INDEX administration_cleanup_operations_warehouse_scope ON administration_cleanup_operations(account_group_id,warehouse_id);
--> statement-breakpoint
CREATE TRIGGER administration_cleanup_operations_warehouse_immutable BEFORE UPDATE OF warehouse_id ON administration_cleanup_operations
 WHEN NEW.warehouse_id<>OLD.warehouse_id BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_IMMUTABLE'); END;
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN source_record_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN source_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN translations_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(translations_json));
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN translations_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(translations_json));
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN external_stock_quantity INTEGER;
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN source_sync_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX administration_external_item ON administration_items(account_group_id,warehouse_id,source_record_id) WHERE source_record_id<>'';
--> statement-breakpoint
CREATE TRIGGER administration_requests_warehouse_item_insert BEFORE INSERT ON administration_requests
 WHEN NOT EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=NEW.account_group_id AND i.id=NEW.item_id AND i.warehouse_id=NEW.warehouse_id)
 BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_MISMATCH'); END;
--> statement-breakpoint
CREATE TRIGGER administration_stock_movements_warehouse_item_insert BEFORE INSERT ON administration_stock_movements
 WHEN NOT EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=NEW.account_group_id AND i.id=NEW.item_id AND i.warehouse_id=NEW.warehouse_id)
 BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_MISMATCH'); END;
--> statement-breakpoint
CREATE TRIGGER administration_batch_warehouse_lines BEFORE INSERT ON administration_request_batch_lines
 WHEN NOT EXISTS(SELECT 1 FROM administration_request_batches b JOIN administration_requests r ON r.account_group_id=b.account_group_id AND r.id=NEW.request_id AND r.warehouse_id=b.warehouse_id WHERE b.account_group_id=NEW.account_group_id AND b.id=NEW.batch_id)
 BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_MISMATCH'); END;
--> statement-breakpoint
CREATE TRIGGER administration_stocktake_warehouse_lines BEFORE INSERT ON administration_stocktake_lines
 WHEN NOT EXISTS(SELECT 1 FROM administration_stocktakes s JOIN administration_items i ON i.account_group_id=s.account_group_id AND i.id=NEW.item_id AND i.warehouse_id=s.warehouse_id WHERE s.account_group_id=NEW.account_group_id AND s.id=NEW.stocktake_id)
 BEGIN SELECT RAISE(ABORT,'SUPPLY_WAREHOUSE_MISMATCH'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouses_insert AFTER INSERT ON administration_warehouses BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_warehouses_insert BEFORE INSERT ON administration_warehouses WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_warehouses_insert BEFORE INSERT ON administration_warehouses WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouses_update AFTER UPDATE ON administration_warehouses BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_warehouses_update BEFORE UPDATE ON administration_warehouses WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_warehouses_update BEFORE UPDATE ON administration_warehouses WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_warehouses_delete AFTER DELETE ON administration_warehouses BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;


--> statement-breakpoint
CREATE TABLE administration_monthly_limits_rebuild (
 warehouse_id TEXT NOT NULL DEFAULT 'cn' CHECK(warehouse_id IN ('cn','th')),
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('person','department')),
 subject_id TEXT NOT NULL, subject_name TEXT NOT NULL,
 monthly_limit INTEGER NOT NULL CHECK(typeof(monthly_limit)='integer' AND monthly_limit BETWEEN 0 AND 99999999),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version>0),
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, request_json TEXT NOT NULL CHECK(json_valid(request_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,warehouse_id,scope,subject_id,version)
);

--> statement-breakpoint
INSERT INTO administration_monthly_limits_rebuild(account_group_id,id,scope,subject_id,subject_name,monthly_limit,version,actor_id,actor_name,request_json,created_at,warehouse_id) SELECT account_group_id,id,scope,subject_id,subject_name,monthly_limit,version,actor_id,actor_name,request_json,created_at,warehouse_id FROM administration_monthly_limits;
--> statement-breakpoint
DROP TABLE administration_monthly_limits;
--> statement-breakpoint
ALTER TABLE administration_monthly_limits_rebuild RENAME TO administration_monthly_limits;
--> statement-breakpoint
CREATE INDEX administration_monthly_limit_latest ON administration_monthly_limits(account_group_id,warehouse_id,scope,subject_id,version DESC);
--> statement-breakpoint
CREATE TRIGGER administration_monthly_limit_immutable BEFORE UPDATE ON administration_monthly_limits
WHEN NEW.warehouse_id IS NOT OLD.warehouse_id OR NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.scope IS NOT OLD.scope
 OR NEW.subject_id IS NOT OLD.subject_id OR NEW.subject_name IS NOT OLD.subject_name
 OR NEW.monthly_limit IS NOT OLD.monthly_limit OR NEW.version IS NOT OLD.version
 OR NEW.actor_id IS NOT OLD.actor_id OR NEW.actor_name IS NOT OLD.actor_name
 OR NEW.request_json IS NOT OLD.request_json OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT,'SUPPLY_MONTHLY_LIMIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_monthly_limits_insert AFTER INSERT ON administration_monthly_limits
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_monthly_limits_insert BEFORE INSERT ON administration_monthly_limits
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_monthly_limits_insert BEFORE INSERT ON administration_monthly_limits WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_monthly_limits_update AFTER UPDATE ON administration_monthly_limits
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_monthly_limits_update BEFORE UPDATE ON administration_monthly_limits
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_monthly_limits_update BEFORE UPDATE ON administration_monthly_limits WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_monthly_limits_delete AFTER DELETE ON administration_monthly_limits
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER administration_item_source_immutable BEFORE UPDATE OF source_record_id,source_code ON administration_items
 WHEN OLD.source_record_id<>'' AND (NEW.source_record_id<>OLD.source_record_id OR NEW.source_code<>OLD.source_code)
 BEGIN SELECT RAISE(ABORT,'SUPPLY_SOURCE_IMMUTABLE'); END;

--> statement-breakpoint
ALTER TABLE administration_warehouses ADD COLUMN source_sync_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_warehouses ADD COLUMN source_error_code TEXT NOT NULL DEFAULT '';
