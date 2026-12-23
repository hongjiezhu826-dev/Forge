ALTER TABLE project_hubs ADD COLUMN lifecycle TEXT NOT NULL DEFAULT 'active' CHECK(lifecycle IN ('active','paused','completed','archived'));
--> statement-breakpoint
CREATE TABLE project_comments(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,id TEXT NOT NULL,
 target_type TEXT NOT NULL CHECK(target_type IN ('task','milestone')),target_id TEXT NOT NULL,author TEXT NOT NULL,content TEXT NOT NULL,
 mentions_json TEXT NOT NULL DEFAULT '[]',request_key TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,project_id,id),UNIQUE(account_group_id,project_id,author,request_key),
 FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE INDEX project_comments_target ON project_comments(account_group_id,project_id,target_type,target_id,created_at);
--> statement-breakpoint
CREATE TABLE project_collaboration_settings(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1,days_json TEXT NOT NULL DEFAULT '[2,1,0]',overdue INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(account_group_id,project_id),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE TABLE project_subscriptions(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,username TEXT NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('member','submission','acceptance')),created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,project_id,username,event_type),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE TABLE project_collaboration_events(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,id TEXT NOT NULL,
 event_type TEXT NOT NULL,actor TEXT NOT NULL,subject_id TEXT NOT NULL,created_at TEXT NOT NULL,processed_at TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE INDEX project_collaboration_events_pending ON project_collaboration_events(processed_at,account_group_id,project_id);
--> statement-breakpoint
CREATE TRIGGER collaboration_member_insert AFTER INSERT ON project_members
 BEGIN INSERT INTO project_collaboration_events(account_group_id,project_id,id,event_type,actor,subject_id,created_at)
 SELECT NEW.account_group_id,NEW.project_id,lower(hex(randomblob(16))),'member','',NEW.username,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_member_update AFTER UPDATE ON project_members WHEN NEW.project_role<>OLD.project_role OR NEW.status<>OLD.status
 BEGIN INSERT INTO project_collaboration_events(account_group_id,project_id,id,event_type,actor,subject_id,created_at)
 SELECT NEW.account_group_id,NEW.project_id,lower(hex(randomblob(16))),'member','',NEW.username,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_member_delete AFTER DELETE ON project_members
 BEGIN INSERT INTO project_collaboration_events(account_group_id,project_id,id,event_type,actor,subject_id,created_at)
 SELECT OLD.account_group_id,OLD.project_id,lower(hex(randomblob(16))),'member','',OLD.username,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_deliverable_insert AFTER INSERT ON project_deliverables
 BEGIN INSERT INTO project_collaboration_events(account_group_id,project_id,id,event_type,actor,subject_id,created_at)
 VALUES(NEW.account_group_id,NEW.project_id,lower(hex(randomblob(16))),'submission',NEW.uploader_username,NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_deliverable_update AFTER UPDATE ON project_deliverables WHEN NEW.acceptance_status<>OLD.acceptance_status AND NEW.acceptance_status IN ('accepted','returned')
 BEGIN INSERT INTO project_collaboration_events(account_group_id,project_id,id,event_type,actor,subject_id,created_at)
 VALUES(NEW.account_group_id,NEW.project_id,lower(hex(randomblob(16))),'acceptance',NEW.decided_by,NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_comments_insert AFTER INSERT ON project_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_comments_insert BEFORE INSERT ON project_comments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_comments_insert BEFORE INSERT ON project_comments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_comments_update AFTER UPDATE ON project_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_comments_update BEFORE UPDATE ON project_comments
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_comments_update BEFORE UPDATE ON project_comments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_comments_delete AFTER DELETE ON project_comments
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_settings_insert AFTER INSERT ON project_collaboration_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_collaboration_settings_insert BEFORE INSERT ON project_collaboration_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_collaboration_settings_insert BEFORE INSERT ON project_collaboration_settings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_settings_update AFTER UPDATE ON project_collaboration_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_collaboration_settings_update BEFORE UPDATE ON project_collaboration_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_collaboration_settings_update BEFORE UPDATE ON project_collaboration_settings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_settings_delete AFTER DELETE ON project_collaboration_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_subscriptions_insert AFTER INSERT ON project_subscriptions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_subscriptions_insert BEFORE INSERT ON project_subscriptions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_subscriptions_insert BEFORE INSERT ON project_subscriptions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_subscriptions_update AFTER UPDATE ON project_subscriptions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_subscriptions_update BEFORE UPDATE ON project_subscriptions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_subscriptions_update BEFORE UPDATE ON project_subscriptions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_subscriptions_delete AFTER DELETE ON project_subscriptions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_events_insert AFTER INSERT ON project_collaboration_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_collaboration_events_insert BEFORE INSERT ON project_collaboration_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_collaboration_events_insert BEFORE INSERT ON project_collaboration_events
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_events_update AFTER UPDATE ON project_collaboration_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_collaboration_events_update BEFORE UPDATE ON project_collaboration_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_collaboration_events_update BEFORE UPDATE ON project_collaboration_events
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_collaboration_events_delete AFTER DELETE ON project_collaboration_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_members_insert BEFORE INSERT ON project_members WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_members_update BEFORE UPDATE ON project_members WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_members_delete BEFORE DELETE ON project_members WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverables_insert BEFORE INSERT ON project_deliverables WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverables_update BEFORE UPDATE ON project_deliverables WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverables_delete BEFORE DELETE ON project_deliverables WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_action_items_insert BEFORE INSERT ON forge_action_items WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_action_items_update BEFORE UPDATE ON forge_action_items WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_action_items_delete BEFORE DELETE ON forge_action_items WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholders_insert BEFORE INSERT ON project_stakeholders WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholders_update BEFORE UPDATE ON project_stakeholders WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholders_delete BEFORE DELETE ON project_stakeholders WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_contacts_insert BEFORE INSERT ON project_stakeholder_contacts WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_contacts_update BEFORE UPDATE ON project_stakeholder_contacts WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_contacts_delete BEFORE DELETE ON project_stakeholder_contacts WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_plans_insert BEFORE INSERT ON project_stakeholder_plans WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_plans_update BEFORE UPDATE ON project_stakeholder_plans WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_plans_delete BEFORE DELETE ON project_stakeholder_plans WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_settings_insert BEFORE INSERT ON project_stakeholder_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_settings_update BEFORE UPDATE ON project_stakeholder_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_settings_delete BEFORE DELETE ON project_stakeholder_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_strategies_insert BEFORE INSERT ON project_stakeholder_strategies WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_strategies_update BEFORE UPDATE ON project_stakeholder_strategies WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_strategies_delete BEFORE DELETE ON project_stakeholder_strategies WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_tasks_insert BEFORE INSERT ON project_stakeholder_tasks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_tasks_update BEFORE UPDATE ON project_stakeholder_tasks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_tasks_delete BEFORE DELETE ON project_stakeholder_tasks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_comments_insert BEFORE INSERT ON project_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_comments_update BEFORE UPDATE ON project_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_comments_delete BEFORE DELETE ON project_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_collaboration_settings_insert BEFORE INSERT ON project_collaboration_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_collaboration_settings_update BEFORE UPDATE ON project_collaboration_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_collaboration_settings_delete BEFORE DELETE ON project_collaboration_settings WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_groups_insert BEFORE INSERT ON project_deliverable_groups WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_groups_update BEFORE UPDATE ON project_deliverable_groups WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_groups_delete BEFORE DELETE ON project_deliverable_groups WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_comments_insert BEFORE INSERT ON project_acceptance_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_comments_update BEFORE UPDATE ON project_acceptance_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_comments_delete BEFORE DELETE ON project_acceptance_comments WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checklists_insert BEFORE INSERT ON project_acceptance_checklists WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checklists_update BEFORE UPDATE ON project_acceptance_checklists WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checklists_delete BEFORE DELETE ON project_acceptance_checklists WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project BEFORE UPDATE ON project_hubs
 WHEN OLD.lifecycle='archived' AND (NEW.name<>OLD.name OR NEW.status<>OLD.status OR NEW.payload<>OLD.payload)
 BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_files_insert BEFORE INSERT ON forge_files WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_files_update BEFORE UPDATE ON forge_files WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_files_delete BEFORE DELETE ON forge_files WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_cycles_insert BEFORE INSERT ON forge_cycles WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_cycles_update BEFORE UPDATE ON forge_cycles WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_forge_cycles_delete BEFORE DELETE ON forge_cycles WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checks_insert BEFORE INSERT ON project_acceptance_checks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checks_update BEFORE UPDATE ON project_acceptance_checks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_checks_delete BEFORE DELETE ON project_acceptance_checks WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_check_events_insert BEFORE INSERT ON project_acceptance_check_events WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_check_events_update BEFORE UPDATE ON project_acceptance_check_events WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_acceptance_check_events_delete BEFORE DELETE ON project_acceptance_check_events WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_group_versions_insert BEFORE INSERT ON project_deliverable_group_versions WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_group_versions_update BEFORE UPDATE ON project_deliverable_group_versions WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_group_versions_delete BEFORE DELETE ON project_deliverable_group_versions WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_comparisons_insert BEFORE INSERT ON project_deliverable_comparisons WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_comparisons_update BEFORE UPDATE ON project_deliverable_comparisons WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_deliverable_comparisons_delete BEFORE DELETE ON project_deliverable_comparisons WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_insert BEFORE INSERT ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_update BEFORE UPDATE ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_delete BEFORE DELETE ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;

--> statement-breakpoint
CREATE TRIGGER collaboration_archive_running BEFORE UPDATE OF lifecycle ON project_hubs
WHEN NEW.lifecycle='archived' AND OLD.lifecycle<>'archived' AND (
 EXISTS(SELECT 1 FROM project_deliverable_comparisons WHERE account_group_id=OLD.account_group_id AND project_id=OLD.id AND status IN ('queued','running'))
 OR EXISTS(SELECT 1 FROM project_stakeholder_strategies WHERE account_group_id=OLD.account_group_id AND project_id=OLD.id AND status IN ('queued','running')))
BEGIN SELECT RAISE(ABORT,'PROJECT_AI_STILL_RUNNING'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_notification_summary AFTER INSERT ON project_notifications
WHEN NEW.notification_type IN ('project_comment','project_event') OR NEW.id LIKE 'due:%'
BEGIN UPDATE forge_user_summaries SET is_stale=1 WHERE account_group_id=NEW.account_group_id AND lower(username)=lower(NEW.recipient_username); END;
