CREATE TABLE weekly_report_plans (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), owner_id TEXT NOT NULL,
  start_day INTEGER NOT NULL CHECK(start_day BETWEEN 1 AND 7), start_time TEXT NOT NULL,
  end_day INTEGER NOT NULL CHECK(end_day BETWEEN 1 AND 7), end_time TEXT NOT NULL,
  recipients_json TEXT NOT NULL CHECK(json_valid(recipients_json) AND json_type(recipients_json)='array'),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), version INTEGER NOT NULL DEFAULT 1, next_run_at INTEGER NOT NULL,
  PRIMARY KEY(account_group_id,owner_id)
);
--> statement-breakpoint
CREATE INDEX weekly_report_plans_due ON weekly_report_plans(account_group_id,next_run_at) WHERE enabled=1;
--> statement-breakpoint
CREATE TABLE weekly_reports (
  account_group_id TEXT NOT NULL, id TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  owner_id TEXT NOT NULL, author_id TEXT NOT NULL, owner_name TEXT NOT NULL, author_name TEXT NOT NULL,
  week TEXT NOT NULL, opens_at INTEGER NOT NULL, due_at INTEGER NOT NULL CHECK(due_at>opens_at),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','submitted','reviewed')),
  answers_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(answers_json) AND json_type(answers_json)='object'),
  feedback TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, submitted_at INTEGER, reviewed_at INTEGER,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,owner_id,author_id,week),
  FOREIGN KEY(account_group_id,owner_id) REFERENCES weekly_report_plans(account_group_id,owner_id)
);
--> statement-breakpoint
CREATE INDEX weekly_reports_inbox ON weekly_reports(account_group_id,owner_id,week,status);
--> statement-breakpoint
CREATE TABLE weekly_report_deliveries (
  account_group_id TEXT NOT NULL, report_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('invite','submission','feedback')),
  uuid TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','uncertain','expired')),
  available_at INTEGER NOT NULL DEFAULT 0, lease_token TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0,
  first_send_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, destination TEXT NOT NULL DEFAULT '', message_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_group_id,report_id,kind),
  FOREIGN KEY(account_group_id,report_id) REFERENCES weekly_reports(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX weekly_report_deliveries_ready ON weekly_report_deliveries(account_group_id,status,available_at,lease_until);
--> statement-breakpoint
CREATE TRIGGER weekly_report_invitation AFTER INSERT ON weekly_reports
BEGIN INSERT INTO weekly_report_deliveries(account_group_id,report_id,kind,available_at)
  VALUES(NEW.account_group_id,NEW.id,'invite',NEW.opens_at); END;
--> statement-breakpoint
CREATE TRIGGER weekly_report_status_notice AFTER UPDATE OF status ON weekly_reports
WHEN NEW.status IN ('submitted','reviewed') AND NEW.status<>OLD.status
BEGIN INSERT INTO weekly_report_deliveries(account_group_id,report_id,kind,available_at)
  VALUES(NEW.account_group_id,NEW.id,CASE NEW.status WHEN 'submitted' THEN 'submission' ELSE 'feedback' END,
    CASE NEW.status WHEN 'submitted' THEN NEW.submitted_at ELSE NEW.reviewed_at END); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_plans_insert AFTER INSERT ON weekly_report_plans
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_report_plans_insert BEFORE INSERT ON weekly_report_plans
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_report_plans_insert BEFORE INSERT ON weekly_report_plans WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_plans_update AFTER UPDATE ON weekly_report_plans
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_report_plans_update BEFORE UPDATE ON weekly_report_plans
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_report_plans_update BEFORE UPDATE ON weekly_report_plans WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_plans_delete AFTER DELETE ON weekly_report_plans
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_reports_insert AFTER INSERT ON weekly_reports
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_reports_insert BEFORE INSERT ON weekly_reports
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_reports_insert BEFORE INSERT ON weekly_reports WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_reports_update AFTER UPDATE ON weekly_reports
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_reports_update BEFORE UPDATE ON weekly_reports
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_reports_update BEFORE UPDATE ON weekly_reports WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_reports_delete AFTER DELETE ON weekly_reports
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_deliveries_insert AFTER INSERT ON weekly_report_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_report_deliveries_insert BEFORE INSERT ON weekly_report_deliveries
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_report_deliveries_insert BEFORE INSERT ON weekly_report_deliveries WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_deliveries_update AFTER UPDATE ON weekly_report_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_weekly_report_deliveries_update BEFORE UPDATE ON weekly_report_deliveries
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_weekly_report_deliveries_update BEFORE UPDATE ON weekly_report_deliveries WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_weekly_report_deliveries_delete AFTER DELETE ON weekly_report_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
