CREATE TABLE feishu_assistant_requests (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 work_id TEXT NOT NULL, actor_user_id TEXT NOT NULL, binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL,
 query TEXT NOT NULL, central_run_id TEXT NOT NULL DEFAULT '', source_refs TEXT NOT NULL DEFAULT '[]',
 input_digest TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT '',
 background_refs TEXT NOT NULL DEFAULT '[]', retry_of_request_id TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,work_id)
);
--> statement-breakpoint
CREATE INDEX feishu_assistant_actor ON feishu_assistant_requests(account_group_id,actor_user_id,created_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_assistant_requests_insert AFTER INSERT ON feishu_assistant_requests
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_assistant_requests_insert BEFORE INSERT ON feishu_assistant_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_assistant_requests_insert BEFORE INSERT ON feishu_assistant_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.source_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.background_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.query) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_assistant_requests_update AFTER UPDATE ON feishu_assistant_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_assistant_requests_update BEFORE UPDATE ON feishu_assistant_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_assistant_requests_update BEFORE UPDATE ON feishu_assistant_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.source_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.background_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom FROM json_tree(NEW.query) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_assistant_requests_delete AFTER DELETE ON feishu_assistant_requests
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
