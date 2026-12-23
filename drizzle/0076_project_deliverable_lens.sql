-- Original deliverables and historical version/note fields remain unchanged.
CREATE TABLE project_deliverable_groups (
  id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, task_id TEXT NOT NULL,
  title TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT NOT NULL DEFAULT '',
  request_key TEXT NOT NULL, input_digest TEXT NOT NULL,
  UNIQUE(account_group_id,id), UNIQUE(account_group_id,created_by,request_key),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_deliverable_group_versions (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, group_id TEXT NOT NULL,
  deliverable_id TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal>0), linked_by TEXT NOT NULL, linked_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,deliverable_id), UNIQUE(account_group_id,group_id,ordinal),
  FOREIGN KEY(account_group_id,group_id) REFERENCES project_deliverable_groups(account_group_id,id) ON DELETE CASCADE
);
CREATE INDEX project_deliverable_group_task ON project_deliverable_groups(account_group_id,project_id,task_id);
CREATE TABLE project_acceptance_note_imports (
  id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, source_deliverable_id TEXT NOT NULL,
  source_fingerprint TEXT NOT NULL, source_snapshot TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(account_group_id,source_deliverable_id,source_fingerprint),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_acceptance_comments (
  id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, group_id TEXT NOT NULL,
  source_deliverable_id TEXT NOT NULL, content TEXT NOT NULL, author_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1, import_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, retired_at TEXT NOT NULL DEFAULT '',
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,group_id) REFERENCES project_deliverable_groups(account_group_id,id) ON DELETE CASCADE
);
CREATE INDEX project_acceptance_comment_source ON project_acceptance_comments(account_group_id,group_id,source_deliverable_id);
CREATE TABLE project_acceptance_checklists (
  id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, task_id TEXT NOT NULL,
  deliverable_id TEXT NOT NULL, standard_snapshot TEXT NOT NULL, items_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1, confirmed_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(account_group_id,deliverable_id), UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_acceptance_checklist_events (
  id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, deliverable_id TEXT NOT NULL,
  checklist_id TEXT NOT NULL, checklist_revision INTEGER NOT NULL, snapshot TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('accepted','returned')), decided_by TEXT NOT NULL, decided_at TEXT NOT NULL,
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_deliverable_lens_requests (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), actor_id TEXT NOT NULL, action TEXT NOT NULL, request_key TEXT NOT NULL,
  input_digest TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,actor_id,action,request_key)
);

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_groups_insert BEFORE INSERT ON project_deliverable_groups
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_groups_insert BEFORE INSERT ON project_deliverable_groups
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_groups_update BEFORE UPDATE ON project_deliverable_groups
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_groups_update BEFORE UPDATE ON project_deliverable_groups
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_groups_insert AFTER INSERT ON project_deliverable_groups
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_groups_update AFTER UPDATE ON project_deliverable_groups
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_groups_delete AFTER DELETE ON project_deliverable_groups
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_group_versions_insert BEFORE INSERT ON project_deliverable_group_versions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_group_versions_insert BEFORE INSERT ON project_deliverable_group_versions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_group_versions_update BEFORE UPDATE ON project_deliverable_group_versions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_group_versions_update BEFORE UPDATE ON project_deliverable_group_versions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_group_versions_insert AFTER INSERT ON project_deliverable_group_versions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_group_versions_update AFTER UPDATE ON project_deliverable_group_versions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_group_versions_delete AFTER DELETE ON project_deliverable_group_versions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_comments_insert BEFORE INSERT ON project_acceptance_comments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_comments_insert BEFORE INSERT ON project_acceptance_comments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_comments_update BEFORE UPDATE ON project_acceptance_comments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_comments_update BEFORE UPDATE ON project_acceptance_comments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_comments_insert AFTER INSERT ON project_acceptance_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_comments_update AFTER UPDATE ON project_acceptance_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_comments_delete AFTER DELETE ON project_acceptance_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_note_imports_insert BEFORE INSERT ON project_acceptance_note_imports
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_note_imports_insert BEFORE INSERT ON project_acceptance_note_imports
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.source_snapshot) THEN NEW.source_snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_note_imports_update BEFORE UPDATE ON project_acceptance_note_imports
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_note_imports_update BEFORE UPDATE ON project_acceptance_note_imports
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.source_snapshot) THEN NEW.source_snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_note_imports_insert AFTER INSERT ON project_acceptance_note_imports
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_note_imports_update AFTER UPDATE ON project_acceptance_note_imports
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_note_imports_delete AFTER DELETE ON project_acceptance_note_imports
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checklists_insert BEFORE INSERT ON project_acceptance_checklists
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checklists_insert BEFORE INSERT ON project_acceptance_checklists
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.standard_snapshot) THEN NEW.standard_snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.items_json) THEN NEW.items_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checklists_update BEFORE UPDATE ON project_acceptance_checklists
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checklists_update BEFORE UPDATE ON project_acceptance_checklists
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.standard_snapshot) THEN NEW.standard_snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.items_json) THEN NEW.items_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklists_insert AFTER INSERT ON project_acceptance_checklists
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklists_update AFTER UPDATE ON project_acceptance_checklists
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklists_delete AFTER DELETE ON project_acceptance_checklists
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checklist_events_insert BEFORE INSERT ON project_acceptance_checklist_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checklist_events_insert BEFORE INSERT ON project_acceptance_checklist_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.snapshot) THEN NEW.snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checklist_events_update BEFORE UPDATE ON project_acceptance_checklist_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checklist_events_update BEFORE UPDATE ON project_acceptance_checklist_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.snapshot) THEN NEW.snapshot ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklist_events_insert AFTER INSERT ON project_acceptance_checklist_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklist_events_update AFTER UPDATE ON project_acceptance_checklist_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checklist_events_delete AFTER DELETE ON project_acceptance_checklist_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_lens_requests_insert BEFORE INSERT ON project_deliverable_lens_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_lens_requests_insert BEFORE INSERT ON project_deliverable_lens_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.result_json) THEN NEW.result_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_lens_requests_update BEFORE UPDATE ON project_deliverable_lens_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_lens_requests_update BEFORE UPDATE ON project_deliverable_lens_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW.result_json) THEN NEW.result_json ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_lens_requests_insert AFTER INSERT ON project_deliverable_lens_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_lens_requests_update AFTER UPDATE ON project_deliverable_lens_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_lens_requests_delete AFTER DELETE ON project_deliverable_lens_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
