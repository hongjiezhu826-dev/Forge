CREATE TABLE probation_cases (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, employee_id TEXT NOT NULL,
 employee_user_id TEXT NOT NULL, binding_version INTEGER NOT NULL CHECK(binding_version>0), manager_id TEXT NOT NULL,
 approver_id TEXT NOT NULL, revision INTEGER NOT NULL, stage TEXT NOT NULL, ends_on TEXT NOT NULL,
 record_json TEXT NOT NULL CHECK(json_valid(record_json)), PRIMARY KEY(account_group_id,id),
 CHECK(revision=json_extract(record_json,'$.revision') AND stage=json_extract(record_json,'$.stage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX probation_open_employee ON probation_cases(account_group_id,employee_id) WHERE stage<>'archived';
--> statement-breakpoint
-- An issued version remains independently verifiable across transfers and later revisions.
CREATE TRIGGER probation_signed_versions_immutable BEFORE UPDATE OF record_json ON probation_cases
WHEN EXISTS (
 SELECT 1 FROM json_each(OLD.record_json,'$.versions') prior
 WHERE json_type(prior.value,'$.manager')='object' AND NOT EXISTS (
  SELECT 1 FROM json_each(NEW.record_json,'$.versions') next
  WHERE json_extract(next.value,'$.number')=json_extract(prior.value,'$.number')
  AND json_extract(next.value,'$.items')=json_extract(prior.value,'$.items')
  AND json_extract(next.value,'$.reason')=json_extract(prior.value,'$.reason')
  AND json_extract(next.value,'$.offeredTo') IS json_extract(prior.value,'$.offeredTo')
  AND json_extract(next.value,'$.manager')=json_extract(prior.value,'$.manager')
  AND (json_type(prior.value,'$.employee')='null' OR
       json_extract(next.value,'$.employee')=json_extract(prior.value,'$.employee'))
 ))
BEGIN SELECT RAISE(ABORT,'PROBATION_SIGNED_VERSION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE INDEX probation_cases_end ON probation_cases(account_group_id,ends_on,id);
--> statement-breakpoint
CREATE TABLE probation_requests (
 account_group_id TEXT NOT NULL, actor_id TEXT NOT NULL, request_id TEXT NOT NULL, case_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL, result_json TEXT NOT NULL CHECK(json_valid(result_json)), PRIMARY KEY(account_group_id,actor_id,request_id),
 FOREIGN KEY(account_group_id,case_id) REFERENCES probation_cases(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER probation_requests_immutable BEFORE UPDATE ON probation_requests BEGIN SELECT RAISE(ABORT,'PROBATION_REQUEST_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE probation_files (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, case_id TEXT NOT NULL, object_key TEXT NOT NULL, name TEXT NOT NULL,
 media_type TEXT NOT NULL, size INTEGER NOT NULL CHECK(size>0), uploaded_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(object_key), FOREIGN KEY(account_group_id,case_id) REFERENCES probation_cases(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE probation_tasks (
 account_group_id TEXT NOT NULL, case_id TEXT NOT NULL, task_key TEXT NOT NULL, assignee_id TEXT NOT NULL, title TEXT NOT NULL,
 due_on TEXT NOT NULL, PRIMARY KEY(account_group_id,case_id,task_key,assignee_id),
 FOREIGN KEY(account_group_id,case_id) REFERENCES probation_cases(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX probation_tasks_owner ON probation_tasks(account_group_id,assignee_id,due_on);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_cases_insert AFTER INSERT ON probation_cases BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_cases_insert BEFORE INSERT ON probation_cases WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_cases_insert BEFORE INSERT ON probation_cases WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_cases_update AFTER UPDATE ON probation_cases BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_cases_update BEFORE UPDATE ON probation_cases WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_cases_update BEFORE UPDATE ON probation_cases WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_cases_delete AFTER DELETE ON probation_cases BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_requests_insert AFTER INSERT ON probation_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_requests_insert BEFORE INSERT ON probation_requests WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_requests_insert BEFORE INSERT ON probation_requests WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_requests_update AFTER UPDATE ON probation_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_requests_update BEFORE UPDATE ON probation_requests WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_requests_update BEFORE UPDATE ON probation_requests WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_requests_delete AFTER DELETE ON probation_requests BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_files_insert AFTER INSERT ON probation_files BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_files_insert BEFORE INSERT ON probation_files WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_files_insert BEFORE INSERT ON probation_files WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects WHERE reference_locked=1 AND object_key=NEW.object_key) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_files_update AFTER UPDATE ON probation_files BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_files_update BEFORE UPDATE ON probation_files WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_files_update BEFORE UPDATE ON probation_files WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects WHERE reference_locked=1 AND object_key=NEW.object_key) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_files_delete AFTER DELETE ON probation_files BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_tasks_insert AFTER INSERT ON probation_tasks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_tasks_insert BEFORE INSERT ON probation_tasks WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_tasks_insert BEFORE INSERT ON probation_tasks WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_tasks_update AFTER UPDATE ON probation_tasks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_tasks_update BEFORE UPDATE ON probation_tasks WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_tasks_update BEFORE UPDATE ON probation_tasks WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_tasks_delete AFTER DELETE ON probation_tasks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
