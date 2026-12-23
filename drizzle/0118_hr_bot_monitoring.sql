CREATE TABLE hr_bot_logs (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 occurred_at TEXT NOT NULL, received_at TEXT NOT NULL, employee_key TEXT NOT NULL,
 employee_name TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '', chat_type TEXT NOT NULL CHECK(chat_type IN ('p2p','group')),
 question TEXT NOT NULL, answer TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('answered','no_knowledge','model_error','delivery_error','processing_error','service_unavailable','human_pending','human_replied','human_closed')),
 handoff_ticket_id TEXT NOT NULL DEFAULT '', message_role TEXT NOT NULL DEFAULT 'employee', handoff_state TEXT NOT NULL DEFAULT '',
 delivery TEXT NOT NULL CHECK(delivery IN ('sent','failed','unknown')), duration_ms INTEGER NOT NULL CHECK(duration_ms>=0),
 model TEXT NOT NULL DEFAULT '', source_titles_json TEXT NOT NULL DEFAULT '[]', error_code TEXT NOT NULL DEFAULT '', truncated INTEGER NOT NULL DEFAULT 0,
 review_state TEXT NOT NULL DEFAULT 'unreviewed' CHECK(review_state IN ('unreviewed','reviewed','follow_up','knowledge_gap')),
 review_note TEXT NOT NULL DEFAULT '', reviewed_by TEXT NOT NULL DEFAULT '', reviewed_at TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX hr_bot_logs_time ON hr_bot_logs(account_group_id,occurred_at DESC,id);
--> statement-breakpoint
CREATE INDEX hr_bot_logs_employee ON hr_bot_logs(account_group_id,employee_key,occurred_at DESC);
--> statement-breakpoint
CREATE INDEX hr_bot_logs_ticket ON hr_bot_logs(account_group_id,handoff_ticket_id,occurred_at);
--> statement-breakpoint
CREATE TABLE hr_bot_review_events (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, log_id TEXT NOT NULL,
 review_state TEXT NOT NULL, review_note TEXT NOT NULL DEFAULT '', actor_username TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), FOREIGN KEY(account_group_id,log_id) REFERENCES hr_bot_logs(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_logs_insert AFTER INSERT ON hr_bot_logs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_logs_insert BEFORE INSERT ON hr_bot_logs
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_logs_insert BEFORE INSERT ON hr_bot_logs WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_logs_update AFTER UPDATE ON hr_bot_logs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_logs_update BEFORE UPDATE ON hr_bot_logs
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_logs_update BEFORE UPDATE ON hr_bot_logs WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_logs_delete AFTER DELETE ON hr_bot_logs
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_review_events_insert AFTER INSERT ON hr_bot_review_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_review_events_insert BEFORE INSERT ON hr_bot_review_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_review_events_insert BEFORE INSERT ON hr_bot_review_events WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_review_events_update AFTER UPDATE ON hr_bot_review_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_review_events_update BEFORE UPDATE ON hr_bot_review_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_review_events_update BEFORE UPDATE ON hr_bot_review_events WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_review_events_delete AFTER DELETE ON hr_bot_review_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;  END;

