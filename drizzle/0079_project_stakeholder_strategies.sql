CREATE TABLE project_stakeholder_strategies (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, stakeholder_id TEXT NOT NULL,
 stakeholder_revision INTEGER NOT NULL, project_version INTEGER NOT NULL, snapshot_json TEXT NOT NULL, source_digest TEXT NOT NULL,
 request_digest TEXT NOT NULL, created_by TEXT NOT NULL, request_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','canceled')),
 revision INTEGER NOT NULL DEFAULT 1, attempt INTEGER NOT NULL DEFAULT 1,
 details_visibility TEXT NOT NULL DEFAULT 'managers' CHECK(details_visibility IN ('managers','project')),
 result_json TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,project_id,id), UNIQUE(account_group_id,created_by,request_key),
 FOREIGN KEY(account_group_id,project_id,stakeholder_id) REFERENCES project_stakeholders(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE project_stakeholder_strategy_attempts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, strategy_id TEXT NOT NULL,
 actor_id TEXT NOT NULL, attempt INTEGER NOT NULL, central_run_id TEXT NOT NULL DEFAULT '', input_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,strategy_id,attempt),
 FOREIGN KEY(account_group_id,project_id,strategy_id) REFERENCES project_stakeholder_strategies(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX stakeholder_strategy_central_binding ON project_stakeholder_strategy_attempts(account_group_id,central_run_id) WHERE central_run_id<>'';
--> statement-breakpoint
CREATE INDEX stakeholder_strategy_history ON project_stakeholder_strategies(account_group_id,project_id,stakeholder_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE TABLE project_stakeholder_strategy_invocations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, project_id TEXT NOT NULL, strategy_id TEXT NOT NULL,
 attempt_id TEXT NOT NULL, actor_id TEXT NOT NULL, invoked_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,project_id,strategy_id) REFERENCES project_stakeholder_strategies(account_group_id,project_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX stakeholder_strategy_invocation_budget ON project_stakeholder_strategy_invocations(account_group_id,actor_id,invoked_at);
--> statement-breakpoint
CREATE TRIGGER stakeholder_strategy_central_status AFTER UPDATE OF status ON forge_ai_runs
WHEN NEW.surface='project-stakeholder-strategy' AND NEW.status<>OLD.status
BEGIN
 UPDATE project_stakeholder_strategy_attempts SET status=NEW.status,updated_at=NEW.updated_at WHERE account_group_id=NEW.account_group_id AND central_run_id=NEW.id;
 UPDATE project_stakeholder_strategies SET status=iif(NEW.status='succeeded','completed',iif(NEW.status='canceling','canceled',NEW.status)),
 revision=revision+1,updated_at=NEW.updated_at,error=iif(NEW.status='failed','策略生成未完成，请重试。','')
 WHERE account_group_id=NEW.account_group_id AND id=NEW.source_id AND status IN ('queued','running')
 AND EXISTS(SELECT 1 FROM project_stakeholder_strategy_attempts a WHERE a.account_group_id=NEW.account_group_id AND a.strategy_id=project_stakeholder_strategies.id AND a.attempt=project_stakeholder_strategies.attempt AND a.central_run_id=NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategies_insert AFTER INSERT ON project_stakeholder_strategies
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategies_insert BEFORE INSERT ON project_stakeholder_strategies
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategies_insert BEFORE INSERT ON project_stakeholder_strategies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategies_update AFTER UPDATE ON project_stakeholder_strategies
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategies_update BEFORE UPDATE ON project_stakeholder_strategies
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategies_update BEFORE UPDATE ON project_stakeholder_strategies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategies_delete AFTER DELETE ON project_stakeholder_strategies
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_attempts_insert AFTER INSERT ON project_stakeholder_strategy_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategy_attempts_insert BEFORE INSERT ON project_stakeholder_strategy_attempts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategy_attempts_insert BEFORE INSERT ON project_stakeholder_strategy_attempts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_attempts_update AFTER UPDATE ON project_stakeholder_strategy_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategy_attempts_update BEFORE UPDATE ON project_stakeholder_strategy_attempts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategy_attempts_update BEFORE UPDATE ON project_stakeholder_strategy_attempts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_attempts_delete AFTER DELETE ON project_stakeholder_strategy_attempts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_invocations_insert AFTER INSERT ON project_stakeholder_strategy_invocations
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategy_invocations_insert BEFORE INSERT ON project_stakeholder_strategy_invocations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategy_invocations_insert BEFORE INSERT ON project_stakeholder_strategy_invocations
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_invocations_update AFTER UPDATE ON project_stakeholder_strategy_invocations
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_project_stakeholder_strategy_invocations_update BEFORE UPDATE ON project_stakeholder_strategy_invocations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_stakeholder_strategy_invocations_update BEFORE UPDATE ON project_stakeholder_strategy_invocations
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_project_stakeholder_strategy_invocations_delete AFTER DELETE ON project_stakeholder_strategy_invocations
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
