CREATE TABLE project_deliverable_comparisons (
 id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL,
 group_id TEXT NOT NULL, baseline_id TEXT NOT NULL, target_id TEXT NOT NULL, group_revision INTEGER NOT NULL,
 snapshot_json TEXT NOT NULL, input_digest TEXT NOT NULL, created_by TEXT NOT NULL, request_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued', revision INTEGER NOT NULL DEFAULT 1, attempt INTEGER NOT NULL DEFAULT 1,
 error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(account_group_id,id), UNIQUE(account_group_id,created_by,request_key),
 FOREIGN KEY(account_group_id,project_id) REFERENCES project_hubs(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_deliverable_comparison_attempts (
 id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL,
 comparison_id TEXT NOT NULL, actor_id TEXT NOT NULL, attempt INTEGER NOT NULL, central_run_id TEXT NOT NULL DEFAULT '', input_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued', provider_calls INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(account_group_id,comparison_id,attempt),
 FOREIGN KEY(account_group_id,comparison_id) REFERENCES project_deliverable_comparisons(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_acceptance_checks (
 id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, comparison_id TEXT NOT NULL,
 comment_id TEXT NOT NULL, source_deliverable_id TEXT NOT NULL, comment_revision INTEGER NOT NULL, comment_content TEXT NOT NULL, comment_author TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', ai_verdict TEXT, evidence_json TEXT NOT NULL DEFAULT '[]', ai_reason TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
 final_verdict TEXT, revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
 UNIQUE(account_group_id,id), UNIQUE(account_group_id,comparison_id,comment_id),
 FOREIGN KEY(account_group_id,comparison_id) REFERENCES project_deliverable_comparisons(account_group_id,id) ON DELETE CASCADE
);
CREATE TABLE project_acceptance_check_events (
 id TEXT PRIMARY KEY, account_group_id TEXT NOT NULL REFERENCES account_groups(id), project_id TEXT NOT NULL, comparison_id TEXT NOT NULL,
 check_id TEXT NOT NULL, verdict TEXT NOT NULL, reason TEXT NOT NULL, actor_id TEXT NOT NULL, actor_label TEXT NOT NULL, revision INTEGER NOT NULL,
 request_key TEXT NOT NULL, input_digest TEXT NOT NULL, created_at TEXT NOT NULL,
 UNIQUE(account_group_id,actor_id,request_key),
 FOREIGN KEY(account_group_id,comparison_id) REFERENCES project_deliverable_comparisons(account_group_id,id) ON DELETE CASCADE
);
CREATE INDEX project_comparison_group ON project_deliverable_comparisons(account_group_id,group_id,created_at);
CREATE INDEX project_comparison_attempt_run ON project_deliverable_comparison_attempts(account_group_id,central_run_id);
--> statement-breakpoint
CREATE TRIGGER project_comparison_central_status AFTER UPDATE OF status ON forge_ai_runs
WHEN NEW.surface='project-deliverable-lens' AND NEW.status<>OLD.status
BEGIN
 UPDATE project_deliverable_comparison_attempts SET status=NEW.status,updated_at=NEW.updated_at WHERE account_group_id=NEW.account_group_id AND central_run_id=NEW.id;
 UPDATE project_deliverable_comparisons SET status=iif(NEW.status='succeeded','completed',iif(NEW.status='canceling','canceled',NEW.status)),
 revision=revision+1,updated_at=NEW.updated_at,error=iif(NEW.status='failed','核对未完成，请重试或人工确认。','')
 WHERE account_group_id=NEW.account_group_id AND id=NEW.source_id AND EXISTS(SELECT 1 FROM project_deliverable_comparison_attempts a
 WHERE a.account_group_id=NEW.account_group_id AND a.comparison_id=project_deliverable_comparisons.id AND a.attempt=project_deliverable_comparisons.attempt AND a.central_run_id=NEW.id)
 AND status IN ('queued','running');
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_comparisons_insert BEFORE INSERT ON project_deliverable_comparisons
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_comparisons_insert BEFORE INSERT ON project_deliverable_comparisons
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_comparisons_update BEFORE UPDATE ON project_deliverable_comparisons
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_comparisons_update BEFORE UPDATE ON project_deliverable_comparisons
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparisons_insert AFTER INSERT ON project_deliverable_comparisons
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparisons_update AFTER UPDATE ON project_deliverable_comparisons
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparisons_delete AFTER DELETE ON project_deliverable_comparisons
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;


--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_comparison_attempts_insert BEFORE INSERT ON project_deliverable_comparison_attempts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_comparison_attempts_insert BEFORE INSERT ON project_deliverable_comparison_attempts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_deliverable_comparison_attempts_update BEFORE UPDATE ON project_deliverable_comparison_attempts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverable_comparison_attempts_update BEFORE UPDATE ON project_deliverable_comparison_attempts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparison_attempts_insert AFTER INSERT ON project_deliverable_comparison_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparison_attempts_update AFTER UPDATE ON project_deliverable_comparison_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_deliverable_comparison_attempts_delete AFTER DELETE ON project_deliverable_comparison_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;


--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checks_insert BEFORE INSERT ON project_acceptance_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checks_insert BEFORE INSERT ON project_acceptance_checks
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_checks_update BEFORE UPDATE ON project_acceptance_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_checks_update BEFORE UPDATE ON project_acceptance_checks
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checks_insert AFTER INSERT ON project_acceptance_checks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checks_update AFTER UPDATE ON project_acceptance_checks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_checks_delete AFTER DELETE ON project_acceptance_checks
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;


--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_check_events_insert BEFORE INSERT ON project_acceptance_check_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_check_events_insert BEFORE INSERT ON project_acceptance_check_events
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_acceptance_check_events_update BEFORE UPDATE ON project_acceptance_check_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_acceptance_check_events_update BEFORE UPDATE ON project_acceptance_check_events
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_check_events_insert AFTER INSERT ON project_acceptance_check_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_check_events_update AFTER UPDATE ON project_acceptance_check_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_acceptance_check_events_delete AFTER DELETE ON project_acceptance_check_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
