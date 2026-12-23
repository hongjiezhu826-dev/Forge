-- Empty tenant storage only. No model, person or rating is seeded into production.
CREATE TABLE talent_values_tasks (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 employee_id TEXT NOT NULL,
 subject_user_id TEXT NOT NULL,
 manager_user_id TEXT NOT NULL,
 cycle_id TEXT NOT NULL CHECK(length(trim(cycle_id))>0),
 is_manager INTEGER NOT NULL CHECK(is_manager IN (0,1)),
 model_snapshot_json TEXT NOT NULL CHECK(json_valid(model_snapshot_json)),
 employee_snapshot_json TEXT NOT NULL CHECK(json_valid(employee_snapshot_json)),
 ratings_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(ratings_json)),
 summary_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(summary_json)),
 status TEXT NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','submitted','cancelled','published')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,subject_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,manager_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(subject_user_id<>manager_user_id)
);
--> statement-breakpoint
CREATE INDEX talent_values_tasks_manager ON talent_values_tasks(account_group_id,manager_user_id,status,updated_at);
--> statement-breakpoint
CREATE TABLE talent_values_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>1),
 actor_user_id TEXT NOT NULL,
 request_id TEXT NOT NULL,
 request_json TEXT NOT NULL CHECK(json_valid(request_json)),
 action TEXT NOT NULL CHECK(action IN ('save','submit')),
 ratings_json TEXT NOT NULL CHECK(json_valid(ratings_json)),
 summary_json TEXT NOT NULL CHECK(json_valid(summary_json)),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,version),
 UNIQUE(account_group_id,task_id,request_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER talent_values_task_context_immutable BEFORE UPDATE OF
 account_group_id,id,employee_id,subject_user_id,cycle_id,is_manager,model_snapshot_json,employee_snapshot_json,created_by,created_at
 ON talent_values_tasks
WHEN NEW.account_group_id<>OLD.account_group_id OR NEW.id<>OLD.id OR NEW.employee_id<>OLD.employee_id
 OR NEW.subject_user_id<>OLD.subject_user_id OR NEW.cycle_id<>OLD.cycle_id OR NEW.is_manager<>OLD.is_manager
 OR NEW.model_snapshot_json<>OLD.model_snapshot_json OR NEW.employee_snapshot_json<>OLD.employee_snapshot_json
 OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'TALENT_CONTEXT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_values_revision_immutable BEFORE UPDATE ON talent_values_revisions
BEGIN SELECT RAISE(ABORT,'TALENT_REVISION_IMMUTABLE'); END;
