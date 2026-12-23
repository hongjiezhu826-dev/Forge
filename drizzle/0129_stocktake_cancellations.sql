-- Cancel a draft without changing its counts, inventory, or existing movements.
CREATE TABLE administration_stocktake_cancellations (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,stocktake_id TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,stocktake_id),
 FOREIGN KEY(account_group_id,stocktake_id) REFERENCES administration_stocktakes(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER administration_stocktake_cancellation_immutable BEFORE UPDATE ON administration_stocktake_cancellations
BEGIN SELECT RAISE(ABORT,'SUPPLY_STOCKTAKE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_cancellations_insert AFTER INSERT ON administration_stocktake_cancellations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktake_cancellations_insert BEFORE INSERT ON administration_stocktake_cancellations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktake_cancellations_insert BEFORE INSERT ON administration_stocktake_cancellations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_cancellations_update AFTER UPDATE ON administration_stocktake_cancellations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_stocktake_cancellations_update BEFORE UPDATE ON administration_stocktake_cancellations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_stocktake_cancellations_update BEFORE UPDATE ON administration_stocktake_cancellations WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_stocktake_cancellations_delete AFTER DELETE ON administration_stocktake_cancellations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
