-- Tenant business data only. No production seeds or object storage keys.
CREATE TABLE performance_goals (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 level TEXT NOT NULL CHECK(level IN ('company','org','personal')),
 employee_id TEXT, center_id TEXT, department_id TEXT, owner_user_id TEXT, manager_user_id TEXT,
 title TEXT NOT NULL, description TEXT NOT NULL, goal_type TEXT NOT NULL CHECK(goal_type IN ('KPI','OKR','behavior','project')),
 bsc_dimension TEXT CHECK(bsc_dimension IN ('financial','customer','internal_process','learning_growth')),
 period TEXT NOT NULL, start_date TEXT, end_date TEXT, parent_id TEXT,
 align_type TEXT NOT NULL CHECK(align_type IN ('direct','support')), cross_level INTEGER NOT NULL CHECK(cross_level IN (0,1)),
 weight REAL NOT NULL CHECK(weight>=0 AND weight<=100), lifecycle TEXT NOT NULL CHECK(lifecycle IN ('draft','pending_approval','published','archived')),
 progress REAL CHECK(progress>=0 AND progress<=100), health TEXT NOT NULL CHECK(health IN ('on_track','at_risk','off_track','done','dropped')),
 drop_reason TEXT NOT NULL, return_reason TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL CHECK(version>0), created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,owner_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,manager_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,parent_id) REFERENCES performance_goals(account_group_id,id),
 CHECK((level='company' AND employee_id IS NULL AND center_id IS NULL AND department_id IS NULL) OR (level='org' AND employee_id IS NULL AND center_id IS NOT NULL) OR (level='personal' AND employee_id IS NOT NULL AND center_id IS NULL AND department_id IS NULL)),
 CHECK(health<>'dropped' OR length(trim(drop_reason))>0)
);
--> statement-breakpoint
CREATE INDEX performance_goals_scope ON performance_goals(account_group_id,employee_id,center_id,department_id,lifecycle,id);
--> statement-breakpoint
CREATE INDEX performance_goals_parent ON performance_goals(account_group_id,parent_id);
--> statement-breakpoint
CREATE TABLE performance_goal_metrics (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), goal_id TEXT NOT NULL, id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('numeric','milestone','binary')), unit TEXT NOT NULL, baseline REAL, target REAL, current REAL,
 direction TEXT NOT NULL CHECK(direction IN ('increase','decrease')), calculation_basis TEXT NOT NULL,
 additive INTEGER NOT NULL CHECK(additive IN (0,1)), weight REAL NOT NULL CHECK(weight>=0 AND weight<=100),
 deliverable TEXT NOT NULL, acceptance TEXT NOT NULL, done INTEGER CHECK(done IN (0,1)),
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,goal_id,id), FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE performance_goal_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, goal_id TEXT NOT NULL,
 actor_user_id TEXT NOT NULL, request_id TEXT NOT NULL, before_version INTEGER NOT NULL, after_version INTEGER NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,goal_id,after_version),
 FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id)
);
--> statement-breakpoint
CREATE TRIGGER performance_goal_revision_immutable BEFORE UPDATE ON performance_goal_revisions BEGIN SELECT RAISE(ABORT,'PERFORMANCE_REVISION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_commands (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),actor_user_id TEXT NOT NULL,request_id TEXT NOT NULL,
 command_json TEXT NOT NULL CHECK(json_valid(command_json)),result_json TEXT NOT NULL CHECK(json_valid(result_json)),created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,actor_user_id,request_id)
);
--> statement-breakpoint
CREATE TRIGGER performance_command_immutable BEFORE UPDATE ON performance_commands BEGIN SELECT RAISE(ABORT,'PERFORMANCE_COMMAND_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_grants (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,user_id TEXT NOT NULL,action TEXT NOT NULL,
 scope_type TEXT NOT NULL CHECK(scope_type IN ('company','center','department')),center_id TEXT,department_id TEXT,
 active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 CHECK((scope_type='company' AND center_id IS NULL AND department_id IS NULL) OR (scope_type='center' AND center_id IS NOT NULL AND department_id IS NULL) OR (scope_type='department' AND center_id IS NOT NULL AND department_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX performance_grants_actor ON performance_grants(account_group_id,user_id,action,active);
