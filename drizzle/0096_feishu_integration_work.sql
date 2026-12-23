CREATE TABLE feishu_inbound_work (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 app_id TEXT NOT NULL,
 tenant_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('assistant-query','meeting-extract','recruitment-decision','task-reconcile')),
 dedupe_key TEXT NOT NULL,
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 binding_id TEXT NOT NULL,
 binding_updated_at TEXT NOT NULL,
 open_id TEXT NOT NULL,
 actor_scope_json TEXT NOT NULL CHECK(json_valid(actor_scope_json)),
 resource_id TEXT NOT NULL,
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
 ai_run_ref TEXT NOT NULL DEFAULT '',
 result_ref TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','awaiting_confirmation','completed','failed','blocked','needs_review')),
 lease_token TEXT NOT NULL DEFAULT '',
 lease_until TEXT NOT NULL DEFAULT '',
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 available_at TEXT NOT NULL,
 error_code TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,app_id,tenant_key,kind,dedupe_key)
);
--> statement-breakpoint
CREATE INDEX feishu_inbound_queue ON feishu_inbound_work(status,available_at,lease_until);
--> statement-breakpoint
CREATE INDEX feishu_inbound_actor ON feishu_inbound_work(account_group_id,actor_user_id,created_at);
--> statement-breakpoint
CREATE TABLE feishu_result_outbox (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 work_id TEXT NOT NULL,
 resource_id TEXT NOT NULL,
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 binding_id TEXT NOT NULL,
 binding_updated_at TEXT NOT NULL,
 app_id TEXT NOT NULL,
 tenant_key TEXT NOT NULL,
 target_kind TEXT NOT NULL CHECK(target_kind IN ('p2p','project-group')),
 target_open_id TEXT NOT NULL DEFAULT '',
 target_chat_id TEXT NOT NULL DEFAULT '',
 target_project_id TEXT NOT NULL DEFAULT '',
 purpose TEXT NOT NULL CHECK(purpose IN ('ack','result','error')),
 card_json TEXT NOT NULL DEFAULT '' CHECK(card_json='' OR json_valid(card_json)),
 stable_uuid TEXT NOT NULL,
 message_id TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','skipped','failed','needs_review')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 first_attempt_at TEXT NOT NULL DEFAULT '',
 uncertain_at TEXT NOT NULL DEFAULT '',
 available_at TEXT NOT NULL,
 lease_token TEXT NOT NULL DEFAULT '',
 lease_until TEXT NOT NULL DEFAULT '',
 error_code TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,work_id,purpose),
 FOREIGN KEY(account_group_id,work_id) REFERENCES feishu_inbound_work(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX feishu_result_delivery_queue ON feishu_result_outbox(account_group_id,status,available_at,lease_until);
--> statement-breakpoint
CREATE TABLE feishu_feature_policy (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 feature TEXT NOT NULL CHECK(feature IN ('assistant','assistant-group','meeting-actions','recruitment-approval','task-center')),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 allowed_user_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(allowed_user_ids)),
 allowed_project_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(allowed_project_ids)),
 activated_at TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 updated_by TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,feature)
);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_inbound_work_insert AFTER INSERT ON feishu_inbound_work
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_inbound_work_insert BEFORE INSERT ON feishu_inbound_work
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_inbound_work_insert BEFORE INSERT ON feishu_inbound_work
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.actor_scope_json) THEN NEW.actor_scope_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.payload_json) THEN NEW.payload_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_inbound_work_update AFTER UPDATE ON feishu_inbound_work
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_inbound_work_update BEFORE UPDATE ON feishu_inbound_work
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_inbound_work_update BEFORE UPDATE ON feishu_inbound_work
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.actor_scope_json) THEN NEW.actor_scope_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.payload_json) THEN NEW.payload_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_inbound_work_delete AFTER DELETE ON feishu_inbound_work
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_result_outbox_insert AFTER INSERT ON feishu_result_outbox
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_result_outbox_insert BEFORE INSERT ON feishu_result_outbox
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_result_outbox_insert BEFORE INSERT ON feishu_result_outbox
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.card_json) THEN NEW.card_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_result_outbox_update AFTER UPDATE ON feishu_result_outbox
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_result_outbox_update BEFORE UPDATE ON feishu_result_outbox
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_result_outbox_update BEFORE UPDATE ON feishu_result_outbox
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.card_json) THEN NEW.card_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_result_outbox_delete AFTER DELETE ON feishu_result_outbox
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_feature_policy_insert AFTER INSERT ON feishu_feature_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_feature_policy_insert BEFORE INSERT ON feishu_feature_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_feature_policy_insert BEFORE INSERT ON feishu_feature_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.allowed_user_ids) THEN NEW.allowed_user_ids ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.allowed_project_ids) THEN NEW.allowed_project_ids ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_feature_policy_update AFTER UPDATE ON feishu_feature_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_feature_policy_update BEFORE UPDATE ON feishu_feature_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_feature_policy_update BEFORE UPDATE ON feishu_feature_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.allowed_user_ids) THEN NEW.allowed_user_ids ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(CASE WHEN json_valid(NEW.allowed_project_ids) THEN NEW.allowed_project_ids ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_feature_policy_delete AFTER DELETE ON feishu_feature_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
