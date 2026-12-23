-- Project review meetings: the weekly retro slot, its attendees, its todos and its minutes.
CREATE TABLE project_review_meetings (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL,
  meeting_no INTEGER NOT NULL CHECK(meeting_no>=1), title TEXT NOT NULL CHECK(length(title)<=200),
  starts_at TEXT NOT NULL CHECK(length(starts_at)<=32), duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK(duration_minutes BETWEEN 1 AND 720),
  milestone_id TEXT NOT NULL DEFAULT '' CHECK(length(milestone_id)<=120),
  attendees TEXT NOT NULL DEFAULT '[]' CHECK(length(attendees)<=4000), todos TEXT NOT NULL DEFAULT '[]' CHECK(length(todos)<=12000),
  minutes TEXT NOT NULL DEFAULT '' CHECK(length(minutes)<=8000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  feishu_event_id TEXT NOT NULL DEFAULT '' CHECK(length(feishu_event_id)<=200),
  feishu_synced_at TEXT NOT NULL DEFAULT '' CHECK(length(feishu_synced_at)<=40),
  feishu_error TEXT NOT NULL DEFAULT '' CHECK(length(feishu_error)<=300),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_group_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_review_meetings_project ON project_review_meetings(account_group_id,project_id,deleted_at,starts_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meetings_insert AFTER INSERT ON project_review_meetings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_review_meetings_insert BEFORE INSERT ON project_review_meetings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_review_meetings_insert BEFORE INSERT ON project_review_meetings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meetings_update AFTER UPDATE ON project_review_meetings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_review_meetings_update BEFORE UPDATE ON project_review_meetings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_review_meetings_update BEFORE UPDATE ON project_review_meetings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meetings_delete AFTER DELETE ON project_review_meetings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
-- Minutes attachments: meeting_id is the owning row, so a meeting can only disappear with its files.
CREATE TABLE project_review_meeting_files (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, meeting_id TEXT NOT NULL,
  file_name TEXT NOT NULL CHECK(length(file_name)<=200), content_type TEXT NOT NULL CHECK(length(content_type)<=120),
  size INTEGER NOT NULL CHECK(size>=0 AND size<=104857600), object_key TEXT NOT NULL CHECK(length(object_key)<=400),
  uploaded_by TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,object_key),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE,
  FOREIGN KEY(account_group_id,meeting_id) REFERENCES project_review_meetings(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_review_meeting_files_meeting ON project_review_meeting_files(account_group_id,project_id,meeting_id,deleted_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meeting_files_insert AFTER INSERT ON project_review_meeting_files
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_review_meeting_files_insert BEFORE INSERT ON project_review_meeting_files
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_review_meeting_files_insert BEFORE INSERT ON project_review_meeting_files
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meeting_files_update AFTER UPDATE ON project_review_meeting_files
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_review_meeting_files_update BEFORE UPDATE ON project_review_meeting_files
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_review_meeting_files_update BEFORE UPDATE ON project_review_meeting_files
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_review_meeting_files_delete AFTER DELETE ON project_review_meeting_files
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
