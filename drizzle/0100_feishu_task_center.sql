CREATE TABLE feishu_task_links (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, action_item_id TEXT NOT NULL,
 app_id TEXT NOT NULL, tenant_key TEXT NOT NULL, binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL DEFAULT '',
 actor_user_id TEXT NOT NULL DEFAULT '', open_id TEXT NOT NULL, generation INTEGER NOT NULL, is_current INTEGER NOT NULL DEFAULT 1,
 remote_guid TEXT NOT NULL DEFAULT '', create_payload TEXT NOT NULL, client_token TEXT NOT NULL, first_sent_at TEXT NOT NULL DEFAULT '',
 source_version INTEGER NOT NULL, synced_version INTEGER NOT NULL DEFAULT 0, target_hash TEXT NOT NULL DEFAULT '', synced_hash TEXT NOT NULL DEFAULT '',
 observed_hash TEXT NOT NULL DEFAULT '', observed_at TEXT NOT NULL DEFAULT '', observed_payload TEXT NOT NULL DEFAULT '{}',
 state TEXT NOT NULL DEFAULT 'pending', error_code TEXT NOT NULL DEFAULT '', retry_at TEXT NOT NULL DEFAULT '',
 lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '', needs_reconcile INTEGER NOT NULL DEFAULT 0,
 last_event_id TEXT NOT NULL DEFAULT '', last_checked_at TEXT NOT NULL DEFAULT '', selected_at TEXT NOT NULL,
 selected_by TEXT NOT NULL DEFAULT '', remote_mode TEXT NOT NULL DEFAULT '', removed_member INTEGER NOT NULL DEFAULT 0,
 tombstoned_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,action_item_id,app_id,tenant_key,generation)
);
--> statement-breakpoint
CREATE UNIQUE INDEX feishu_task_current ON feishu_task_links(account_group_id,action_item_id,app_id,tenant_key) WHERE is_current=1;
--> statement-breakpoint
CREATE UNIQUE INDEX feishu_task_remote ON feishu_task_links(app_id,tenant_key,remote_guid) WHERE remote_guid<>'';
--> statement-breakpoint
CREATE INDEX feishu_task_work ON feishu_task_links(account_group_id,app_id,tenant_key,state,retry_at,last_checked_at);
--> statement-breakpoint
CREATE TABLE feishu_task_status_candidates (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, link_id TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', site_version INTEGER NOT NULL, binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL,
 remote_hash TEXT NOT NULL, remote_updated_at TEXT NOT NULL, remote_done INTEGER NOT NULL, expires_at TEXT NOT NULL,
 processed_by TEXT NOT NULL DEFAULT '', processed_at TEXT NOT NULL DEFAULT '', applied_version INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,link_id,remote_hash), FOREIGN KEY(account_group_id,link_id) REFERENCES feishu_task_links(account_group_id,id)
);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_links_insert AFTER INSERT ON feishu_task_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_links_insert BEFORE INSERT ON feishu_task_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_links_insert BEFORE INSERT ON feishu_task_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.create_payload) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.observed_payload) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_links_update AFTER UPDATE ON feishu_task_links
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_links_update BEFORE UPDATE ON feishu_task_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_links_update BEFORE UPDATE ON feishu_task_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.create_payload) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.observed_payload) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_links_delete AFTER DELETE ON feishu_task_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_status_candidates_insert AFTER INSERT ON feishu_task_status_candidates
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_status_candidates_insert BEFORE INSERT ON feishu_task_status_candidates
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_status_candidates_insert BEFORE INSERT ON feishu_task_status_candidates
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_status_candidates_update AFTER UPDATE ON feishu_task_status_candidates
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_status_candidates_update BEFORE UPDATE ON feishu_task_status_candidates
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_status_candidates_update BEFORE UPDATE ON feishu_task_status_candidates
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_status_candidates_delete AFTER DELETE ON feishu_task_status_candidates
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TABLE feishu_task_dispatch(account_group_id TEXT NOT NULL REFERENCES account_groups(id),app_id TEXT NOT NULL,tenant_key TEXT NOT NULL,lease_token TEXT NOT NULL,lease_until TEXT NOT NULL,PRIMARY KEY(account_group_id,app_id,tenant_key));

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_dispatch_insert AFTER INSERT ON feishu_task_dispatch
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_dispatch_insert BEFORE INSERT ON feishu_task_dispatch
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_dispatch_insert BEFORE INSERT ON feishu_task_dispatch
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_dispatch_update AFTER UPDATE ON feishu_task_dispatch
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_task_dispatch_update BEFORE UPDATE ON feishu_task_dispatch
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_task_dispatch_update BEFORE UPDATE ON feishu_task_dispatch
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_task_dispatch_delete AFTER DELETE ON feishu_task_dispatch
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
