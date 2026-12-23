CREATE TABLE probation_bot_bindings (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), app_id TEXT NOT NULL, tenant_key TEXT NOT NULL,
  user_id TEXT NOT NULL, binding_id TEXT NOT NULL, open_id TEXT, code_hash TEXT, expires_at TEXT,
  PRIMARY KEY (account_group_id, app_id, tenant_key, user_id),
  UNIQUE (account_group_id, app_id, tenant_key, open_id),
  UNIQUE (account_group_id, app_id, tenant_key, code_hash),
  CHECK ((code_hash IS NULL) = (expires_at IS NULL) AND (open_id IS NOT NULL OR code_hash IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_bindings_insert AFTER INSERT ON probation_bot_bindings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_bot_bindings_insert BEFORE INSERT ON probation_bot_bindings
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_bot_bindings_insert BEFORE INSERT ON probation_bot_bindings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_bindings_update AFTER UPDATE ON probation_bot_bindings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_bot_bindings_update BEFORE UPDATE ON probation_bot_bindings
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_bot_bindings_update BEFORE UPDATE ON probation_bot_bindings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_bindings_delete AFTER DELETE ON probation_bot_bindings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
