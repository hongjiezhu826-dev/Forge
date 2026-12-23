CREATE TABLE feishu_group_outbox(account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,source_id TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','skipped','failed')),attempts INTEGER NOT NULL DEFAULT 0,available_at TEXT NOT NULL,lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',first_attempt_at TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id,id));
--> statement-breakpoint
CREATE INDEX feishu_group_queue ON feishu_group_outbox(status,available_at,lease_until);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_group_outbox_insert AFTER INSERT ON feishu_group_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_group_outbox_insert BEFORE INSERT ON feishu_group_outbox WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_group_outbox_insert BEFORE INSERT ON feishu_group_outbox WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_group_outbox_update AFTER UPDATE ON feishu_group_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_group_outbox_update BEFORE UPDATE ON feishu_group_outbox WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_group_outbox_update BEFORE UPDATE ON feishu_group_outbox WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_group_outbox_delete AFTER DELETE ON feishu_group_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER feishu_group_event_new AFTER INSERT ON project_collaboration_events WHEN NEW.processed_at='' BEGIN INSERT INTO feishu_group_outbox(account_group_id,id,source_id,status,attempts,available_at,created_at,updated_at) SELECT NEW.account_group_id,lower(hex(randomblob(16))),NEW.id,'pending',0,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id); END;
