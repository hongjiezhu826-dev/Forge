CREATE TABLE feishu_bindings(account_group_id TEXT NOT NULL REFERENCES account_groups(id),user_id TEXT NOT NULL REFERENCES forge_users(id) ON DELETE CASCADE,id TEXT NOT NULL,app_id TEXT NOT NULL,tenant_key TEXT NOT NULL,open_id TEXT NOT NULL,display_name TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id,user_id),UNIQUE(app_id,tenant_key,open_id));
--> statement-breakpoint
CREATE TABLE feishu_oauth_states(account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES forge_users(id) ON DELETE CASCADE,token_version INTEGER NOT NULL,app_id TEXT NOT NULL,cookie_hash TEXT NOT NULL,consumed INTEGER NOT NULL DEFAULT 0,expires_at TEXT NOT NULL,PRIMARY KEY(account_group_id,id));
--> statement-breakpoint
CREATE TABLE feishu_notification_outbox(account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES forge_users(id) ON DELETE CASCADE,binding_id TEXT NOT NULL,source_type TEXT NOT NULL CHECK(source_type IN ('message','notification','task')),source_id TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','skipped','failed')),attempts INTEGER NOT NULL DEFAULT 0,available_at TEXT NOT NULL,lease_token TEXT NOT NULL DEFAULT '',lease_until TEXT NOT NULL DEFAULT '',first_attempt_at TEXT NOT NULL DEFAULT '',message_id TEXT NOT NULL DEFAULT '',coalesced_into TEXT NOT NULL DEFAULT '',error_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(account_group_id,id));
--> statement-breakpoint
CREATE INDEX feishu_delivery_queue ON feishu_notification_outbox(status,available_at,lease_until);
--> statement-breakpoint
CREATE INDEX feishu_delivery_person ON feishu_notification_outbox(account_group_id,user_id,created_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_bindings_insert AFTER INSERT ON feishu_bindings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_bindings_insert BEFORE INSERT ON feishu_bindings WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_bindings_insert BEFORE INSERT ON feishu_bindings WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_bindings_update AFTER UPDATE ON feishu_bindings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_bindings_update BEFORE UPDATE ON feishu_bindings WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_bindings_update BEFORE UPDATE ON feishu_bindings WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_bindings_delete AFTER DELETE ON feishu_bindings BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_oauth_states_insert AFTER INSERT ON feishu_oauth_states BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_oauth_states_insert BEFORE INSERT ON feishu_oauth_states WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_oauth_states_insert BEFORE INSERT ON feishu_oauth_states WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_oauth_states_update AFTER UPDATE ON feishu_oauth_states BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_oauth_states_update BEFORE UPDATE ON feishu_oauth_states WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_oauth_states_update BEFORE UPDATE ON feishu_oauth_states WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_oauth_states_delete AFTER DELETE ON feishu_oauth_states BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_notification_outbox_insert AFTER INSERT ON feishu_notification_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_notification_outbox_insert BEFORE INSERT ON feishu_notification_outbox WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id ) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_notification_outbox_insert BEFORE INSERT ON feishu_notification_outbox WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_notification_outbox_update AFTER UPDATE ON feishu_notification_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_notification_outbox_update BEFORE UPDATE ON feishu_notification_outbox WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_notification_outbox_update BEFORE UPDATE ON feishu_notification_outbox WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_notification_outbox_delete AFTER DELETE ON feishu_notification_outbox BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER feishu_message_new AFTER INSERT ON forge_messages WHEN NEW.recipient_deleted=0 AND NEW.read_at='' BEGIN INSERT INTO feishu_notification_outbox(account_group_id,id,user_id,binding_id,source_type,source_id,available_at,created_at,updated_at) SELECT b.account_group_id,lower(hex(randomblob(16))),b.user_id,b.id,'message',NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=NEW.account_group_id AND b.enabled=1 AND u.status='active' AND lower(u.username)=lower(NEW.recipient_username); END;
--> statement-breakpoint
CREATE TRIGGER feishu_notification_new AFTER INSERT ON project_notifications WHEN NEW.read_at='' BEGIN INSERT INTO feishu_notification_outbox(account_group_id,id,user_id,binding_id,source_type,source_id,available_at,created_at,updated_at) SELECT b.account_group_id,lower(hex(randomblob(16))),b.user_id,b.id,'notification',NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=NEW.account_group_id AND b.enabled=1 AND u.status='active' AND lower(u.username)=lower(NEW.recipient_username); END;
--> statement-breakpoint
CREATE TRIGGER feishu_task_new AFTER INSERT ON forge_action_items WHEN NEW.deleted_at='' AND NEW.status IN ('pending','rejected') BEGIN INSERT INTO feishu_notification_outbox(account_group_id,id,user_id,binding_id,source_type,source_id,available_at,created_at,updated_at) SELECT b.account_group_id,lower(hex(randomblob(16))),b.user_id,b.id,'task',NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=NEW.account_group_id AND b.enabled=1 AND u.status='active' AND lower(u.username)=lower(NEW.assigned_to); END;
--> statement-breakpoint
CREATE TRIGGER feishu_task_reassigned AFTER UPDATE OF assigned_to ON forge_action_items WHEN NEW.deleted_at='' AND NEW.status IN ('pending','rejected') AND lower(NEW.assigned_to)<>lower(OLD.assigned_to) BEGIN UPDATE feishu_notification_outbox SET status='skipped',error_code='TASK_REASSIGNED' WHERE account_group_id=NEW.account_group_id AND source_type='task' AND source_id=NEW.id AND status IN ('pending','sending'); INSERT INTO feishu_notification_outbox(account_group_id,id,user_id,binding_id,source_type,source_id,available_at,created_at,updated_at) SELECT b.account_group_id,lower(hex(randomblob(16))),b.user_id,b.id,'task',NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id WHERE b.account_group_id=NEW.account_group_id AND b.enabled=1 AND u.status='active' AND lower(u.username)=lower(NEW.assigned_to); END;
