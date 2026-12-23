-- No business records or identity bindings are inferred or seeded.
CREATE TABLE employee_account_bindings (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 employee_id TEXT NOT NULL, user_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,employee_id), UNIQUE(account_group_id,user_id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE talent_values_models (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), status TEXT NOT NULL CHECK(status IN ('draft','published')),
 content_json TEXT NOT NULL CHECK(json_valid(content_json)), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,id,version)
);
--> statement-breakpoint
CREATE TRIGGER talent_values_model_immutable BEFORE UPDATE ON talent_values_models
 WHEN OLD.status='published' OR NEW.account_group_id<>OLD.account_group_id OR NEW.id<>OLD.id
 BEGIN SELECT RAISE(ABORT,'TALENT_MODEL_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE talent_values_assignments (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), task_id TEXT NOT NULL,
 employee_id TEXT NOT NULL, cycle_id TEXT NOT NULL, model_id TEXT NOT NULL, model_version INTEGER NOT NULL,
 binding_version INTEGER NOT NULL CHECK(binding_version>0), due_date TEXT NOT NULL,
 PRIMARY KEY(account_group_id,task_id), UNIQUE(account_group_id,employee_id,cycle_id,model_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,model_id,model_version) REFERENCES talent_values_models(account_group_id,id,version)
);
--> statement-breakpoint
CREATE TRIGGER talent_values_assignment_immutable BEFORE UPDATE ON talent_values_assignments
 BEGIN SELECT RAISE(ABORT,'TALENT_ASSIGNMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE talent_governance_events (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 actor_user_id TEXT NOT NULL, request_id TEXT NOT NULL,
 command_json TEXT NOT NULL CHECK(json_valid(command_json)), result_json TEXT NOT NULL CHECK(json_valid(result_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,actor_user_id,request_id)
);
--> statement-breakpoint
CREATE TRIGGER talent_governance_event_immutable BEFORE UPDATE ON talent_governance_events
 BEGIN SELECT RAISE(ABORT,'TALENT_EVENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER employee_account_binding_tenant_immutable BEFORE UPDATE OF account_group_id,employee_id ON employee_account_bindings
 WHEN NEW.account_group_id<>OLD.account_group_id OR NEW.employee_id<>OLD.employee_id
 BEGIN SELECT RAISE(ABORT,'EMPLOYEE_BINDING_CONTEXT_IMMUTABLE'); END;
