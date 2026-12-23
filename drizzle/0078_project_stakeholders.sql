-- Stakeholder records are independent from the project payload and remain tenant/project scoped.
CREATE TABLE project_stakeholders (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name)<=100), org_role TEXT NOT NULL DEFAULT '' CHECK(length(org_role)<=200), member_user_id TEXT NOT NULL DEFAULT '',
  power INTEGER NOT NULL DEFAULT 5 CHECK(power BETWEEN 0 AND 10), support INTEGER NOT NULL DEFAULT 5 CHECK(support BETWEEN 0 AND 10),
  positioned INTEGER NOT NULL DEFAULT 0 CHECK(positioned IN (0,1)), concern TEXT NOT NULL DEFAULT '' CHECK(length(concern)<=2000),
  details_visibility TEXT NOT NULL DEFAULT 'managers' CHECK(details_visibility IN ('managers','project')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_stakeholders_project_active ON project_stakeholders(account_group_id,project_id,deleted_at,name,id);
--> statement-breakpoint
CREATE TABLE project_stakeholder_score_history (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, stakeholder_id TEXT NOT NULL,
  before_power INTEGER NOT NULL CHECK(before_power BETWEEN 0 AND 10), before_support INTEGER NOT NULL CHECK(before_support BETWEEN 0 AND 10), before_positioned INTEGER NOT NULL CHECK(before_positioned IN (0,1)),
  after_power INTEGER NOT NULL CHECK(after_power BETWEEN 0 AND 10), after_support INTEGER NOT NULL CHECK(after_support BETWEEN 0 AND 10), after_positioned INTEGER NOT NULL CHECK(after_positioned IN (0,1)),
  source TEXT NOT NULL CHECK(source IN ('manual','contact_log')), actor_id TEXT NOT NULL, actor_username TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,stakeholder_id,id),
  FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_stakeholder_history_page ON project_stakeholder_score_history(account_group_id,project_id,stakeholder_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE TABLE project_stakeholder_contacts (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, stakeholder_id TEXT NOT NULL,
  contact_date TEXT NOT NULL, method TEXT NOT NULL CHECK(length(method)<=100), summary TEXT NOT NULL CHECK(length(summary)<=2000), reaction TEXT NOT NULL DEFAULT '' CHECK(length(reaction)<=1000),
  post_power INTEGER CHECK(post_power IS NULL OR post_power BETWEEN 0 AND 10), post_support INTEGER CHECK(post_support IS NULL OR post_support BETWEEN 0 AND 10),
  details_visibility TEXT NOT NULL DEFAULT 'managers' CHECK(details_visibility IN ('managers','project')), actor_id TEXT NOT NULL, actor_username TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,stakeholder_id,id),
  CHECK((post_power IS NULL)=(post_support IS NULL)),
  FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX project_stakeholder_contacts_page ON project_stakeholder_contacts(account_group_id,project_id,stakeholder_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE TABLE project_stakeholder_settings (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, threshold_days INTEGER NOT NULL DEFAULT 14 CHECK(threshold_days BETWEEN 1 AND 365),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0), updated_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,project_id), FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE project_stakeholder_requests (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL, request_key TEXT NOT NULL,
  input_digest TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,actor_id,action,request_key),
  FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholders_insert AFTER INSERT ON project_stakeholders
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholders_insert BEFORE INSERT ON project_stakeholders
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholders_insert BEFORE INSERT ON project_stakeholders
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholders_update AFTER UPDATE ON project_stakeholders
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholders_update BEFORE UPDATE ON project_stakeholders
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholders_update BEFORE UPDATE ON project_stakeholders
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholders_delete AFTER DELETE ON project_stakeholders
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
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
CREATE TRIGGER deletion_revision_project_stakeholder_contacts_insert AFTER INSERT ON project_stakeholder_contacts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_contacts_insert BEFORE INSERT ON project_stakeholder_contacts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_contacts_insert BEFORE INSERT ON project_stakeholder_contacts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_contacts_update AFTER UPDATE ON project_stakeholder_contacts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_contacts_update BEFORE UPDATE ON project_stakeholder_contacts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_contacts_update BEFORE UPDATE ON project_stakeholder_contacts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_contacts_delete AFTER DELETE ON project_stakeholder_contacts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_settings_insert AFTER INSERT ON project_stakeholder_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_settings_insert BEFORE INSERT ON project_stakeholder_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_settings_insert BEFORE INSERT ON project_stakeholder_settings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_settings_update AFTER UPDATE ON project_stakeholder_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_settings_update BEFORE UPDATE ON project_stakeholder_settings
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_settings_update BEFORE UPDATE ON project_stakeholder_settings
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_settings_delete AFTER DELETE ON project_stakeholder_settings
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_requests_insert AFTER INSERT ON project_stakeholder_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_requests_insert BEFORE INSERT ON project_stakeholder_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_requests_insert BEFORE INSERT ON project_stakeholder_requests
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_requests_update AFTER UPDATE ON project_stakeholder_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_requests_update BEFORE UPDATE ON project_stakeholder_requests
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_requests_update BEFORE UPDATE ON project_stakeholder_requests
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_requests_delete AFTER DELETE ON project_stakeholder_requests
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
