CREATE TABLE feishu_calendar(account_group_id TEXT NOT NULL REFERENCES account_groups(id),calendar_id TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id));
--> statement-breakpoint
CREATE TABLE feishu_calendar_events(account_group_id TEXT NOT NULL REFERENCES account_groups(id),task_id TEXT NOT NULL,event_id TEXT NOT NULL,content TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id,task_id));
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_insert AFTER INSERT ON feishu_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_calendar_insert BEFORE INSERT ON feishu_calendar WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_calendar_insert BEFORE INSERT ON feishu_calendar WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_update AFTER UPDATE ON feishu_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_calendar_update BEFORE UPDATE ON feishu_calendar WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_calendar_update BEFORE UPDATE ON feishu_calendar WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_delete AFTER DELETE ON feishu_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_events_insert AFTER INSERT ON feishu_calendar_events BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_calendar_events_insert BEFORE INSERT ON feishu_calendar_events WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_calendar_events_insert BEFORE INSERT ON feishu_calendar_events WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_events_update AFTER UPDATE ON feishu_calendar_events BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_calendar_events_update BEFORE UPDATE ON feishu_calendar_events WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_calendar_events_update BEFORE UPDATE ON feishu_calendar_events WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_calendar_events_delete AFTER DELETE ON feishu_calendar_events BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
