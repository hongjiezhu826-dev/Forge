-- Stakeholder goals: the support level a manager wants to reach, and why today's score is where it is.
CREATE TABLE project_stakeholder_goals (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, stakeholder_id TEXT NOT NULL,
  target_support INTEGER NOT NULL CHECK(target_support BETWEEN 0 AND 10),
  current_reason TEXT NOT NULL DEFAULT '' CHECK(length(current_reason)<=2000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,stakeholder_id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE,
  FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_stakeholder_goals_person ON project_stakeholder_goals(account_group_id,project_id,stakeholder_id);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_goals_insert AFTER INSERT ON project_stakeholder_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_goals_insert BEFORE INSERT ON project_stakeholder_goals
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_goals_insert BEFORE INSERT ON project_stakeholder_goals
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_goals_update AFTER UPDATE ON project_stakeholder_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_goals_update BEFORE UPDATE ON project_stakeholder_goals
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_goals_update BEFORE UPDATE ON project_stakeholder_goals
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_goals_delete AFTER DELETE ON project_stakeholder_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
