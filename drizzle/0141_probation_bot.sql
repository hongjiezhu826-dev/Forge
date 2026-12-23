CREATE TABLE probation_bot_deliveries (
 account_group_id TEXT NOT NULL, id TEXT NOT NULL, case_id TEXT NOT NULL, task_key TEXT NOT NULL,
 assignee_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('assigned','near','due')),
 due_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','cancelled','expired','failed','uncertain')),
 created_at INTEGER NOT NULL, available_at INTEGER NOT NULL, lease_token TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0, destination_binding TEXT NOT NULL DEFAULT '', first_send_at INTEGER NOT NULL DEFAULT 0, external_id TEXT NOT NULL DEFAULT '',
 error_code TEXT NOT NULL DEFAULT '', PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,case_id) REFERENCES probation_cases(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX probation_bot_current_task ON probation_bot_deliveries(account_group_id,case_id,task_key,assignee_id,kind) WHERE active=1;
--> statement-breakpoint
CREATE INDEX probation_bot_queue ON probation_bot_deliveries(account_group_id,active,status,available_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_deliveries_insert AFTER INSERT ON probation_bot_deliveries BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_bot_deliveries_insert BEFORE INSERT ON probation_bot_deliveries WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_bot_deliveries_insert BEFORE INSERT ON probation_bot_deliveries WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_deliveries_update AFTER UPDATE ON probation_bot_deliveries BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_bot_deliveries_update BEFORE UPDATE ON probation_bot_deliveries WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_bot_deliveries_update BEFORE UPDATE ON probation_bot_deliveries WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_bot_deliveries_delete AFTER DELETE ON probation_bot_deliveries BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
-- Pick up tasks already present when this migration is applied, without seeding identities.
INSERT INTO probation_bot_deliveries(account_group_id,id,case_id,task_key,assignee_id,kind,due_on,created_at,available_at)
SELECT t.account_group_id,lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),t.case_id,t.task_key,t.assignee_id,k.kind,t.due_on,unixepoch()*1000,unixepoch()*1000
FROM probation_tasks t CROSS JOIN (SELECT 'assigned' AS kind UNION ALL SELECT 'near' UNION ALL SELECT 'due') k
WHERE (k.kind='assigned' OR t.due_on<>'') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=t.account_group_id);