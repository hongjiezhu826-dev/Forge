CREATE TABLE project_stakeholder_interviews(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,id TEXT NOT NULL,proposal_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','ignored')),target_id TEXT NOT NULL DEFAULT '',target_revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,decided_at TEXT NOT NULL DEFAULT '',PRIMARY KEY(account_group_id,project_id,id),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE TABLE project_stakeholder_snapshots(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,id TEXT NOT NULL,stage TEXT NOT NULL,project_version INTEGER NOT NULL,points_json TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(account_group_id,project_id,id),UNIQUE(account_group_id,project_id,project_version),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE TABLE project_stakeholder_assist_usage(account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,id TEXT NOT NULL,actor_id TEXT NOT NULL,kind TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(account_group_id,project_id,id),FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE INDEX stakeholder_assist_rate ON project_stakeholder_assist_usage(account_group_id,actor_id,created_at);
--> statement-breakpoint
CREATE INDEX stakeholder_snapshot_page ON project_stakeholder_snapshots(account_group_id,project_id,created_at);
--> statement-breakpoint
INSERT INTO project_stakeholder_snapshots(account_group_id,project_id,id,stage,project_version,points_json,created_at) SELECT p.account_group_id,p.id,lower(hex(randomblob(16))),CASE WHEN p.status IN ('framing','validating') THEN '立项' WHEN p.status='executing' THEN '实施' ELSE '收尾' END,p.version,(SELECT COALESCE(json_group_array(json_object('id',s.id,'name',s.name,'orgRole',s.org_role,'power',s.power,'support',s.support,'positioned',json(CASE WHEN s.positioned=1 THEN 'true' ELSE 'false' END))),'[]') FROM project_stakeholders s WHERE s.account_group_id=p.account_group_id AND s.project_id=p.id AND s.deleted_at=''),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM project_hubs p WHERE p.deleted_at='' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id);
--> statement-breakpoint
CREATE TRIGGER stakeholder_snapshot_created AFTER INSERT ON project_hubs WHEN NEW.deleted_at='' BEGIN INSERT INTO project_stakeholder_snapshots(account_group_id,project_id,id,stage,project_version,points_json,created_at) SELECT NEW.account_group_id,NEW.id,lower(hex(randomblob(16))),CASE WHEN NEW.status IN ('framing','validating') THEN '立项' WHEN NEW.status='executing' THEN '实施' ELSE '收尾' END,NEW.version,(SELECT COALESCE(json_group_array(json_object('id',s.id,'name',s.name,'orgRole',s.org_role,'power',s.power,'support',s.support,'positioned',json(CASE WHEN s.positioned=1 THEN 'true' ELSE 'false' END))),'[]') FROM project_stakeholders s WHERE s.account_group_id=NEW.account_group_id AND s.project_id=NEW.id AND s.deleted_at=''),strftime('%Y-%m-%dT%H:%M:%fZ','now'); END;
--> statement-breakpoint
CREATE TRIGGER stakeholder_snapshot_phase AFTER UPDATE OF status ON project_hubs WHEN NEW.deleted_at='' AND (CASE WHEN OLD.status IN ('framing','validating') THEN '立项' WHEN OLD.status='executing' THEN '实施' ELSE '收尾' END)<>(CASE WHEN NEW.status IN ('framing','validating') THEN '立项' WHEN NEW.status='executing' THEN '实施' ELSE '收尾' END) BEGIN INSERT INTO project_stakeholder_snapshots(account_group_id,project_id,id,stage,project_version,points_json,created_at) SELECT NEW.account_group_id,NEW.id,lower(hex(randomblob(16))),CASE WHEN NEW.status IN ('framing','validating') THEN '立项' WHEN NEW.status='executing' THEN '实施' ELSE '收尾' END,NEW.version,(SELECT COALESCE(json_group_array(json_object('id',s.id,'name',s.name,'orgRole',s.org_role,'power',s.power,'support',s.support,'positioned',json(CASE WHEN s.positioned=1 THEN 'true' ELSE 'false' END))),'[]') FROM project_stakeholders s WHERE s.account_group_id=NEW.account_group_id AND s.project_id=NEW.id AND s.deleted_at=''),strftime('%Y-%m-%dT%H:%M:%fZ','now'); END;
--> statement-breakpoint
CREATE TABLE stakeholder_history_upgrade (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, stakeholder_id TEXT NOT NULL,
  before_power INTEGER NOT NULL CHECK(before_power BETWEEN 0 AND 10), before_support INTEGER NOT NULL CHECK(before_support BETWEEN 0 AND 10), before_positioned INTEGER NOT NULL CHECK(before_positioned IN (0,1)),
  after_power INTEGER NOT NULL CHECK(after_power BETWEEN 0 AND 10), after_support INTEGER NOT NULL CHECK(after_support BETWEEN 0 AND 10), after_positioned INTEGER NOT NULL CHECK(after_positioned IN (0,1)),
  source TEXT NOT NULL CHECK(source IN ('manual','contact_log','ai_suggest')), actor_id TEXT NOT NULL, actor_username TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,stakeholder_id,id),
  FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO stakeholder_history_upgrade SELECT * FROM project_stakeholder_score_history;
--> statement-breakpoint
DROP TABLE project_stakeholder_score_history;
--> statement-breakpoint
ALTER TABLE stakeholder_history_upgrade RENAME TO project_stakeholder_score_history;
--> statement-breakpoint
CREATE INDEX project_stakeholder_history_page ON project_stakeholder_score_history(account_group_id,project_id,stakeholder_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_score_history_insert AFTER INSERT ON project_stakeholder_score_history
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_score_history_insert BEFORE INSERT ON project_stakeholder_score_history
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_score_history_insert BEFORE INSERT ON project_stakeholder_score_history
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_score_history_update AFTER UPDATE ON project_stakeholder_score_history
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_score_history_update BEFORE UPDATE ON project_stakeholder_score_history
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_score_history_update BEFORE UPDATE ON project_stakeholder_score_history
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_score_history_delete AFTER DELETE ON project_stakeholder_score_history
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_insert BEFORE INSERT ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_update BEFORE UPDATE ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived') OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER collaboration_archive_project_stakeholder_score_history_delete BEFORE DELETE ON project_stakeholder_score_history WHEN (EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=OLD.account_group_id AND p.id=OLD.project_id AND p.deleted_at='' AND p.lifecycle='archived')) AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_interviews_insert AFTER INSERT ON project_stakeholder_interviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_interviews_insert BEFORE INSERT ON project_stakeholder_interviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_interviews_insert BEFORE INSERT ON project_stakeholder_interviews
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_interviews_update AFTER UPDATE ON project_stakeholder_interviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_interviews_update BEFORE UPDATE ON project_stakeholder_interviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_interviews_update BEFORE UPDATE ON project_stakeholder_interviews
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_interviews_delete AFTER DELETE ON project_stakeholder_interviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_snapshots_insert AFTER INSERT ON project_stakeholder_snapshots
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_snapshots_insert BEFORE INSERT ON project_stakeholder_snapshots
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_snapshots_insert BEFORE INSERT ON project_stakeholder_snapshots
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_snapshots_update AFTER UPDATE ON project_stakeholder_snapshots
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_snapshots_update BEFORE UPDATE ON project_stakeholder_snapshots
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_snapshots_update BEFORE UPDATE ON project_stakeholder_snapshots
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_snapshots_delete AFTER DELETE ON project_stakeholder_snapshots
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_assist_usage_insert AFTER INSERT ON project_stakeholder_assist_usage
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_assist_usage_insert BEFORE INSERT ON project_stakeholder_assist_usage
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_assist_usage_insert BEFORE INSERT ON project_stakeholder_assist_usage
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_assist_usage_update AFTER UPDATE ON project_stakeholder_assist_usage
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_assist_usage_update BEFORE UPDATE ON project_stakeholder_assist_usage
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_assist_usage_update BEFORE UPDATE ON project_stakeholder_assist_usage
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_assist_usage_delete AFTER DELETE ON project_stakeholder_assist_usage
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
--> statement-breakpoint
CREATE TRIGGER archive_project_stakeholder_interviews_insert BEFORE INSERT ON project_stakeholder_interviews WHEN EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.lifecycle='archived') BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER archive_project_stakeholder_interviews_update BEFORE UPDATE ON project_stakeholder_interviews WHEN EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.lifecycle='archived') BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER archive_project_stakeholder_assist_usage_insert BEFORE INSERT ON project_stakeholder_assist_usage WHEN EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.lifecycle='archived') BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
--> statement-breakpoint
CREATE TRIGGER archive_project_stakeholder_assist_usage_update BEFORE UPDATE ON project_stakeholder_assist_usage WHEN EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=NEW.account_group_id AND p.id=NEW.project_id AND p.lifecycle='archived') BEGIN SELECT RAISE(ABORT,'PROJECT_ARCHIVED_READ_ONLY'); END;
