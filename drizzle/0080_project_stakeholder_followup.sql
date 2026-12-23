CREATE TABLE project_stakeholder_plans (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,stakeholder_id TEXT NOT NULL,
 frequency TEXT NOT NULL CHECK(length(frequency) BETWEEN 1 AND 100),channel TEXT NOT NULL CHECK(length(channel) BETWEEN 1 AND 100),
 content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 2000),assignee TEXT NOT NULL,source_score_revision INTEGER NOT NULL CHECK(source_score_revision>0),
 revision INTEGER NOT NULL CHECK(revision>0),updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,project_id,stakeholder_id),
 FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id)
);
--> statement-breakpoint
CREATE TABLE project_stakeholder_tasks (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,stakeholder_id TEXT NOT NULL,task_id TEXT NOT NULL,
 strategy_id TEXT NOT NULL,strategy_revision INTEGER NOT NULL,project_version INTEGER NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,project_id,task_id),
 FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id)
);
--> statement-breakpoint
CREATE TABLE project_stakeholder_alerts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),project_id TEXT NOT NULL,stakeholder_id TEXT NOT NULL,cycle TEXT NOT NULL,
 reference_date TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,project_id,stakeholder_id,cycle),
 FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_plans_insert AFTER INSERT ON project_stakeholder_plans
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_plans_insert BEFORE INSERT ON project_stakeholder_plans
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_plans_insert BEFORE INSERT ON project_stakeholder_plans
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_plans_update AFTER UPDATE ON project_stakeholder_plans
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_plans_update BEFORE UPDATE ON project_stakeholder_plans
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_plans_update BEFORE UPDATE ON project_stakeholder_plans
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_plans_delete AFTER DELETE ON project_stakeholder_plans
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

CREATE TRIGGER deletion_revision_project_stakeholder_tasks_insert AFTER INSERT ON project_stakeholder_tasks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_tasks_insert BEFORE INSERT ON project_stakeholder_tasks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_tasks_insert BEFORE INSERT ON project_stakeholder_tasks
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_tasks_update AFTER UPDATE ON project_stakeholder_tasks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_tasks_update BEFORE UPDATE ON project_stakeholder_tasks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_tasks_update BEFORE UPDATE ON project_stakeholder_tasks
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_tasks_delete AFTER DELETE ON project_stakeholder_tasks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

CREATE TRIGGER deletion_revision_project_stakeholder_alerts_insert AFTER INSERT ON project_stakeholder_alerts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_alerts_insert BEFORE INSERT ON project_stakeholder_alerts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_alerts_insert BEFORE INSERT ON project_stakeholder_alerts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_alerts_update AFTER UPDATE ON project_stakeholder_alerts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_alerts_update BEFORE UPDATE ON project_stakeholder_alerts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_alerts_update BEFORE UPDATE ON project_stakeholder_alerts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_alerts_delete AFTER DELETE ON project_stakeholder_alerts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
