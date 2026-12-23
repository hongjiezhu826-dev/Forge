CREATE TABLE administration_safety_policies (
 account_group_id TEXT NOT NULL,item_id TEXT NOT NULL,
 safety_stock INTEGER NOT NULL CHECK(typeof(safety_stock)='integer' AND safety_stock BETWEEN 0 AND 99999999),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 low_state INTEGER NOT NULL DEFAULT 0 CHECK(low_state IN(0,1)),
 episode INTEGER NOT NULL DEFAULT 0 CHECK(typeof(episode)='integer' AND episode BETWEEN 0 AND 9007199254740991),
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,item_id),FOREIGN KEY(account_group_id,item_id) REFERENCES administration_items(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE administration_safety_changes (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,item_id TEXT NOT NULL,actor_id TEXT NOT NULL,
 request_json TEXT NOT NULL CHECK(json_valid(request_json) AND length(request_json)<=2000),
 result_version INTEGER NOT NULL CHECK(typeof(result_version)='integer' AND result_version>0),created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,item_id) REFERENCES administration_safety_policies(account_group_id,item_id)
);
--> statement-breakpoint
CREATE TABLE administration_stock_alerts (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,item_id TEXT NOT NULL,
 episode INTEGER NOT NULL CHECK(typeof(episode)='integer' AND episode>0),recipient_fingerprint TEXT NOT NULL,
 destination_json TEXT NOT NULL CHECK(json_valid(destination_json) AND length(destination_json)<=10000),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed','cancelled')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(typeof(attempts)='integer' AND attempts BETWEEN 0 AND 8),
 available_at TEXT NOT NULL,first_attempt_at TEXT NOT NULL DEFAULT '',lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',
 external_id TEXT NOT NULL DEFAULT '',sent_at TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,item_id,episode,recipient_fingerprint),
 FOREIGN KEY(account_group_id,item_id) REFERENCES administration_safety_policies(account_group_id,item_id)
);
--> statement-breakpoint
CREATE INDEX administration_stock_alerts_pending ON administration_stock_alerts(account_group_id,status,available_at);
--> statement-breakpoint
CREATE INDEX administration_safety_policies_low ON administration_safety_policies(account_group_id,low_state,item_id);
--> statement-breakpoint
CREATE TRIGGER administration_safety_policies_identity BEFORE UPDATE ON administration_safety_policies
 WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.item_id<>NEW.item_id OR OLD.created_at<>NEW.created_at
 BEGIN SELECT RAISE(ABORT,'SUPPLY_SAFETY_IDENTITY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_safety_changes_immutable BEFORE UPDATE ON administration_safety_changes
 BEGIN SELECT RAISE(ABORT,'SUPPLY_SAFETY_RECEIPT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_stock_alerts_core_immutable BEFORE UPDATE ON administration_stock_alerts
 WHEN OLD.account_group_id<>NEW.account_group_id OR OLD.id<>NEW.id OR OLD.item_id<>NEW.item_id OR OLD.episode<>NEW.episode
 OR OLD.recipient_fingerprint<>NEW.recipient_fingerprint OR OLD.destination_json<>NEW.destination_json OR OLD.created_at<>NEW.created_at
 BEGIN SELECT RAISE(ABORT,'SUPPLY_ALERT_IDENTITY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER administration_safety_policy_insert_evaluate AFTER INSERT ON administration_safety_policies BEGIN UPDATE administration_safety_policies SET low_state=EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')),episode=episode+CASE WHEN low_state=0 AND EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')) THEN 1 ELSE 0 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE account_group_id=NEW.account_group_id AND item_id=NEW.item_id AND low_state<>EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')); END;
--> statement-breakpoint
CREATE TRIGGER administration_safety_policy_threshold_evaluate AFTER UPDATE OF safety_stock ON administration_safety_policies BEGIN UPDATE administration_safety_policies SET low_state=EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')),episode=episode+CASE WHEN low_state=0 AND EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')) THEN 1 ELSE 0 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE account_group_id=NEW.account_group_id AND item_id=NEW.item_id AND low_state<>EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')); END;
--> statement-breakpoint
CREATE TRIGGER administration_safety_stock_transition AFTER UPDATE OF stock_quantity,enabled ON administration_items BEGIN UPDATE administration_safety_policies SET low_state=EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')),episode=episode+CASE WHEN low_state=0 AND EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')) THEN 1 ELSE 0 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE account_group_id=NEW.account_group_id AND item_id=NEW.id AND low_state<>EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=administration_safety_policies.account_group_id AND i.id=administration_safety_policies.item_id AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND safety_stock>0 AND i.stock_quantity<safety_stock AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_policies_insert AFTER INSERT ON administration_safety_policies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_safety_policies_insert BEFORE INSERT ON administration_safety_policies
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_safety_policies_insert BEFORE INSERT ON administration_safety_policies WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_policies_update AFTER UPDATE ON administration_safety_policies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_safety_policies_update BEFORE UPDATE ON administration_safety_policies
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_safety_policies_update BEFORE UPDATE ON administration_safety_policies WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_policies_delete AFTER DELETE ON administration_safety_policies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_changes_insert AFTER INSERT ON administration_safety_changes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_safety_changes_insert BEFORE INSERT ON administration_safety_changes
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_safety_changes_insert BEFORE INSERT ON administration_safety_changes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_changes_update AFTER UPDATE ON administration_safety_changes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_safety_changes_update BEFORE UPDATE ON administration_safety_changes
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_safety_changes_update BEFORE UPDATE ON administration_safety_changes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_safety_changes_delete AFTER DELETE ON administration_safety_changes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_alerts_insert AFTER INSERT ON administration_stock_alerts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stock_alerts_insert BEFORE INSERT ON administration_stock_alerts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stock_alerts_insert BEFORE INSERT ON administration_stock_alerts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_alerts_update AFTER UPDATE ON administration_stock_alerts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stock_alerts_update BEFORE UPDATE ON administration_stock_alerts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stock_alerts_update BEFORE UPDATE ON administration_stock_alerts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stock_alerts_delete AFTER DELETE ON administration_stock_alerts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
