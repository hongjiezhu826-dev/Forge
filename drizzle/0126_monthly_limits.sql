-- Append-only monthly claim caps. A row is one revision; the highest version per
-- (scope, subject) is the effective cap. Nothing is updated or deleted in place.
-- monthly_limit 0 records "no cap", which is also the default when no row exists.
CREATE TABLE administration_monthly_limits (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('person','department')),
 subject_id TEXT NOT NULL, subject_name TEXT NOT NULL,
 monthly_limit INTEGER NOT NULL CHECK(typeof(monthly_limit)='integer' AND monthly_limit BETWEEN 0 AND 99999999),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version>0),
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, request_json TEXT NOT NULL CHECK(json_valid(request_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,scope,subject_id,version)
);
--> statement-breakpoint
CREATE INDEX administration_monthly_limit_latest ON administration_monthly_limits(account_group_id,scope,subject_id,version DESC);
--> statement-breakpoint
CREATE TRIGGER administration_monthly_limit_immutable BEFORE UPDATE ON administration_monthly_limits
WHEN NEW.account_group_id IS NOT OLD.account_group_id OR NEW.id IS NOT OLD.id OR NEW.scope IS NOT OLD.scope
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
