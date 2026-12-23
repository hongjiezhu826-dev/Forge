CREATE TABLE feishu_document_grants (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), user_id TEXT NOT NULL REFERENCES forge_users(id),
 binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL, app_id TEXT NOT NULL, tenant_key TEXT NOT NULL, open_id TEXT NOT NULL,
 access_cipher TEXT NOT NULL, refresh_cipher TEXT NOT NULL, expires_at TEXT NOT NULL, refresh_expires_at TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, scopes TEXT NOT NULL, revoked_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
 refresh_lease TEXT NOT NULL DEFAULT '', refresh_lease_until TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE feishu_document_oauth_states (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES forge_users(id),
 state_hash TEXT NOT NULL UNIQUE, cookie_hash TEXT NOT NULL, binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL,
 app_id TEXT NOT NULL, grant_version INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, consumed_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE project_meeting_sources (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, meeting_id TEXT NOT NULL,
 meeting_revision INTEGER NOT NULL, imported_by TEXT NOT NULL REFERENCES forge_users(id), grant_version INTEGER NOT NULL,
 binding_id TEXT NOT NULL, binding_updated_at TEXT NOT NULL, document_token TEXT NOT NULL, revision TEXT NOT NULL,
 source_hash TEXT NOT NULL, snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,imported_by,project_id,meeting_id,document_token,revision,source_hash,grant_version,meeting_revision)
);
--> statement-breakpoint
CREATE TABLE project_meeting_extractions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, source_id TEXT NOT NULL, project_id TEXT NOT NULL,
 meeting_id TEXT NOT NULL, actor_user_id TEXT NOT NULL REFERENCES forge_users(id), request_key TEXT NOT NULL,
 request_digest TEXT NOT NULL, prompt_version TEXT NOT NULL, schema_version TEXT NOT NULL,
 central_run_id TEXT NOT NULL DEFAULT '', work_id TEXT NOT NULL DEFAULT '', input_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(input_json)),
 background_refs TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(background_refs)),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','running','ready','failed','canceled','superseded')),
 revision INTEGER NOT NULL DEFAULT 1, error_code TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,actor_user_id,request_key),
 FOREIGN KEY(account_group_id,source_id) REFERENCES project_meeting_sources(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE project_meeting_action_drafts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, extraction_id TEXT NOT NULL,
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)), fingerprint TEXT NOT NULL, confirmed_at TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,extraction_id) REFERENCES project_meeting_extractions(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE project_meeting_action_links (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), extraction_id TEXT NOT NULL, draft_id TEXT NOT NULL,
 source_id TEXT NOT NULL, project_id TEXT NOT NULL, document_token TEXT NOT NULL, fingerprint TEXT NOT NULL,
 task_id TEXT NOT NULL, confirmed_by TEXT NOT NULL REFERENCES forge_users(id), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,extraction_id,draft_id),
 FOREIGN KEY(account_group_id,draft_id) REFERENCES project_meeting_action_drafts(account_group_id,id),
 FOREIGN KEY(account_group_id,source_id) REFERENCES project_meeting_sources(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE project_meeting_action_receipts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 request_key TEXT NOT NULL, input_hash TEXT NOT NULL, input_json TEXT NOT NULL CHECK(json_valid(input_json)),
 result_json TEXT NOT NULL CHECK(json_valid(result_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,actor_user_id,request_key)
);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_grants_insert AFTER INSERT ON feishu_document_grants
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_document_grants_insert BEFORE INSERT ON feishu_document_grants
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_document_grants_insert BEFORE INSERT ON feishu_document_grants
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_grants_update AFTER UPDATE ON feishu_document_grants
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_document_grants_update BEFORE UPDATE ON feishu_document_grants
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_document_grants_update BEFORE UPDATE ON feishu_document_grants
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_grants_delete AFTER DELETE ON feishu_document_grants
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_oauth_states_insert AFTER INSERT ON feishu_document_oauth_states
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_document_oauth_states_insert BEFORE INSERT ON feishu_document_oauth_states
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_document_oauth_states_insert BEFORE INSERT ON feishu_document_oauth_states
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_oauth_states_update AFTER UPDATE ON feishu_document_oauth_states
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_feishu_document_oauth_states_update BEFORE UPDATE ON feishu_document_oauth_states
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_feishu_document_oauth_states_update BEFORE UPDATE ON feishu_document_oauth_states
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_feishu_document_oauth_states_delete AFTER DELETE ON feishu_document_oauth_states
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_sources_insert AFTER INSERT ON project_meeting_sources
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_sources_insert BEFORE INSERT ON project_meeting_sources
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_sources_insert BEFORE INSERT ON project_meeting_sources
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_sources_update AFTER UPDATE ON project_meeting_sources
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_sources_update BEFORE UPDATE ON project_meeting_sources
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_sources_update BEFORE UPDATE ON project_meeting_sources
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_sources_delete AFTER DELETE ON project_meeting_sources
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_extractions_insert AFTER INSERT ON project_meeting_extractions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_extractions_insert BEFORE INSERT ON project_meeting_extractions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_extractions_insert BEFORE INSERT ON project_meeting_extractions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.background_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_extractions_update AFTER UPDATE ON project_meeting_extractions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_extractions_update BEFORE UPDATE ON project_meeting_extractions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_extractions_update BEFORE UPDATE ON project_meeting_extractions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.background_refs) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_extractions_delete AFTER DELETE ON project_meeting_extractions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_drafts_insert AFTER INSERT ON project_meeting_action_drafts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_drafts_insert BEFORE INSERT ON project_meeting_action_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_drafts_insert BEFORE INSERT ON project_meeting_action_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.draft_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_drafts_update AFTER UPDATE ON project_meeting_action_drafts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_drafts_update BEFORE UPDATE ON project_meeting_action_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_drafts_update BEFORE UPDATE ON project_meeting_action_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.draft_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_drafts_delete AFTER DELETE ON project_meeting_action_drafts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_links_insert AFTER INSERT ON project_meeting_action_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_links_insert BEFORE INSERT ON project_meeting_action_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_links_insert BEFORE INSERT ON project_meeting_action_links
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_links_update AFTER UPDATE ON project_meeting_action_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_links_update BEFORE UPDATE ON project_meeting_action_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_links_update BEFORE UPDATE ON project_meeting_action_links
WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_links_delete AFTER DELETE ON project_meeting_action_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_receipts_insert AFTER INSERT ON project_meeting_action_receipts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_receipts_insert BEFORE INSERT ON project_meeting_action_receipts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_receipts_insert BEFORE INSERT ON project_meeting_action_receipts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.result_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_receipts_update AFTER UPDATE ON project_meeting_action_receipts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_meeting_action_receipts_update BEFORE UPDATE ON project_meeting_action_receipts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_meeting_action_receipts_update BEFORE UPDATE ON project_meeting_action_receipts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.result_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_meeting_action_receipts_delete AFTER DELETE ON project_meeting_action_receipts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
