CREATE TABLE recruitment_interview_calendar (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), interview_id TEXT NOT NULL,
 app_id TEXT NOT NULL, tenant_key TEXT NOT NULL, calendar_id TEXT NOT NULL DEFAULT '', event_id TEXT NOT NULL DEFAULT '',
 idempotency_key TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','syncing','synced','unbound','failed','uncertain','cancelled')),
 source_hash TEXT NOT NULL DEFAULT '', synced_at TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '', create_started_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,interview_id)
);
--> statement-breakpoint
CREATE INDEX recruitment_interview_calendar_work ON recruitment_interview_calendar(account_group_id,updated_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_calendar_insert AFTER INSERT ON recruitment_interview_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_interview_calendar_insert BEFORE INSERT ON recruitment_interview_calendar WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_calendar_insert BEFORE INSERT ON recruitment_interview_calendar WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_calendar_update AFTER UPDATE ON recruitment_interview_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_interview_calendar_update BEFORE UPDATE ON recruitment_interview_calendar WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_calendar_update BEFORE UPDATE ON recruitment_interview_calendar WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_calendar_delete AFTER DELETE ON recruitment_interview_calendar BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
