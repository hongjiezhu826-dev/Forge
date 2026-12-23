-- Tenant performance process data only. Object bytes live below account-groups/<group>/performance/.
CREATE TABLE performance_updates (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,goal_id TEXT NOT NULL,goal_version INTEGER NOT NULL,
 source_version INTEGER NOT NULL CHECK(source_version>0),values_json TEXT NOT NULL CHECK(json_valid(values_json)),
 progress_snapshot REAL CHECK(progress_snapshot>=0 AND progress_snapshot<=100),progress_text TEXT NOT NULL,next_text TEXT NOT NULL,blocker_text TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,goal_id,source_version),
 FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX performance_updates_goal_timeline ON performance_updates(account_group_id,goal_id,source_version DESC);
--> statement-breakpoint
CREATE TRIGGER performance_update_immutable BEFORE UPDATE ON performance_updates BEGIN SELECT RAISE(ABORT,'PERFORMANCE_UPDATE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_coaching (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,goal_id TEXT,
 coaching_type TEXT NOT NULL CHECK(coaching_type IN ('strategy_review','org_review','one_to_one')),
 subject_type TEXT NOT NULL CHECK(subject_type IN ('company','org','employee')),center_id TEXT,department_id TEXT,employee_id TEXT,
 manager_user_id TEXT NOT NULL,meeting_date TEXT NOT NULL,topics_json TEXT NOT NULL CHECK(json_valid(topics_json)),notes TEXT NOT NULL,next_date TEXT,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,manager_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK((subject_type='company' AND center_id IS NULL AND department_id IS NULL AND employee_id IS NULL)
   OR (subject_type='org' AND center_id IS NOT NULL AND employee_id IS NULL)
   OR (subject_type='employee' AND center_id IS NULL AND department_id IS NULL AND employee_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX performance_coaching_subject ON performance_coaching(account_group_id,subject_type,employee_id,center_id,department_id,meeting_date DESC);
--> statement-breakpoint
CREATE TABLE performance_feedback (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,feedback_type TEXT NOT NULL CHECK(feedback_type IN ('praise','suggestion')),
 giver_user_id TEXT NOT NULL,receiver_employee_id TEXT NOT NULL,content TEXT NOT NULL,read_at TEXT,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,giver_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,receiver_employee_id) REFERENCES employee_records(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX performance_feedback_receiver ON performance_feedback(account_group_id,receiver_employee_id,created_at DESC);
--> statement-breakpoint
CREATE TABLE performance_action_links (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,source_type TEXT NOT NULL CHECK(source_type IN ('coaching','goal')),
 source_id TEXT NOT NULL,coaching_id TEXT,goal_id TEXT,action_item_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,action_item_id),
 FOREIGN KEY(account_group_id,coaching_id) REFERENCES performance_coaching(account_group_id,id),
 FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id),
 FOREIGN KEY(account_group_id,action_item_id) REFERENCES forge_action_items(account_group_id,id),
 CHECK((source_type='coaching' AND source_id=coaching_id AND coaching_id IS NOT NULL AND goal_id IS NULL)
   OR (source_type='goal' AND source_id=goal_id AND goal_id IS NOT NULL AND coaching_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX performance_action_links_source ON performance_action_links(account_group_id,source_type,source_id);
--> statement-breakpoint
CREATE TABLE performance_files (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,parent_type TEXT NOT NULL CHECK(parent_type IN ('goal','update','coaching','feedback')),
 parent_id TEXT NOT NULL,authorized_owner_user_id TEXT NOT NULL,object_key TEXT NOT NULL,original_name TEXT NOT NULL,content_type TEXT NOT NULL,size INTEGER NOT NULL CHECK(size>0),
 content_hash TEXT NOT NULL,upload_attempt_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('uploading','ready','failed')),
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,object_key),
 FOREIGN KEY(account_group_id,authorized_owner_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE INDEX performance_files_parent ON performance_files(account_group_id,parent_type,parent_id,status);
--> statement-breakpoint
CREATE TABLE performance_progress (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),goal_id TEXT NOT NULL,source_version INTEGER NOT NULL CHECK(source_version>=0),
 progress REAL CHECK(progress>=0 AND progress<=100),weight_total REAL NOT NULL CHECK(weight_total>=0),weight_valid INTEGER NOT NULL CHECK(weight_valid IN (0,1)),
 missing INTEGER NOT NULL CHECK(missing IN (0,1)),source_epoch TEXT NOT NULL,calculated_at TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,goal_id),FOREIGN KEY(account_group_id,goal_id) REFERENCES performance_goals(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX performance_progress_calculated ON performance_progress(account_group_id,calculated_at DESC);
