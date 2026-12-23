-- Performance 0056 joins the deletion write fence and data revision inventory.
CREATE TRIGGER deletion_revision_performance_goals_insert AFTER INSERT ON performance_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goals_insert BEFORE INSERT ON performance_goals
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goals_update AFTER UPDATE ON performance_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goals_update BEFORE UPDATE ON performance_goals
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goals_delete AFTER DELETE ON performance_goals
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_metrics_insert AFTER INSERT ON performance_goal_metrics
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goal_metrics_insert BEFORE INSERT ON performance_goal_metrics
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_metrics_update AFTER UPDATE ON performance_goal_metrics
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goal_metrics_update BEFORE UPDATE ON performance_goal_metrics
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_metrics_delete AFTER DELETE ON performance_goal_metrics
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_revisions_insert AFTER INSERT ON performance_goal_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goal_revisions_insert BEFORE INSERT ON performance_goal_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_revisions_update AFTER UPDATE ON performance_goal_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_goal_revisions_update BEFORE UPDATE ON performance_goal_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_goal_revisions_delete AFTER DELETE ON performance_goal_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_commands_insert AFTER INSERT ON performance_commands
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_commands_insert BEFORE INSERT ON performance_commands
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_commands_update AFTER UPDATE ON performance_commands
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_commands_update BEFORE UPDATE ON performance_commands
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_commands_delete AFTER DELETE ON performance_commands
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_grants_insert AFTER INSERT ON performance_grants
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_grants_insert BEFORE INSERT ON performance_grants
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_grants_update AFTER UPDATE ON performance_grants
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_grants_update BEFORE UPDATE ON performance_grants
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_grants_delete AFTER DELETE ON performance_grants
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

