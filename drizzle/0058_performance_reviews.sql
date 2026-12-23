-- Tenant performance rule, review, feedback and result records. No production seeds.
CREATE TABLE performance_rules (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,rule_key TEXT NOT NULL,name TEXT NOT NULL,
 lifecycle TEXT NOT NULL CHECK(lifecycle IN ('draft','published','archived')),version INTEGER NOT NULL CHECK(version>0),
 grades_json TEXT NOT NULL CHECK(json_valid(grades_json)),weights_json TEXT NOT NULL CHECK(json_valid(weights_json)),
 anchors_json TEXT NOT NULL CHECK(json_valid(anchors_json)),schedule_json TEXT NOT NULL CHECK(json_valid(schedule_json)),
 anonymous_minimum INTEGER NOT NULL CHECK(anonymous_minimum>=0 AND anonymous_minimum<=100),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,rule_key,version),UNIQUE(account_group_id,id,version)
);
--> statement-breakpoint
CREATE INDEX performance_rules_key ON performance_rules(account_group_id,rule_key,lifecycle,version DESC);
--> statement-breakpoint
CREATE TRIGGER performance_rule_published_payload_immutable BEFORE UPDATE ON performance_rules
WHEN OLD.lifecycle IN ('published','archived') AND (NEW.rule_key<>OLD.rule_key OR NEW.name<>OLD.name OR NEW.version<>OLD.version
 OR NEW.grades_json<>OLD.grades_json OR NEW.weights_json<>OLD.weights_json OR NEW.anchors_json<>OLD.anchors_json
 OR NEW.schedule_json<>OLD.schedule_json OR NEW.anonymous_minimum<>OLD.anonymous_minimum)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_RULE_PUBLISHED_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_rule_lifecycle_forward_only BEFORE UPDATE ON performance_rules
WHEN (OLD.lifecycle='published' AND NEW.lifecycle NOT IN ('published','archived'))
 OR (OLD.lifecycle='archived' AND NEW.lifecycle<>'archived')
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_RULE_LIFECYCLE_FORWARD_ONLY'); END;
--> statement-breakpoint
CREATE TABLE performance_cycles (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,rule_id TEXT NOT NULL,rule_version INTEGER NOT NULL CHECK(rule_version>0),
 scope_type TEXT NOT NULL CHECK(scope_type IN ('company','org','employee')),center_id TEXT,department_id TEXT,employee_id TEXT,
 period TEXT NOT NULL,start_at TEXT NOT NULL,end_at TEXT NOT NULL,self_deadline TEXT NOT NULL,manager_deadline TEXT NOT NULL,
 feedback_deadline TEXT NOT NULL,calibration_deadline TEXT NOT NULL,requires_360 INTEGER NOT NULL CHECK(requires_360 IN (0,1)),
 rule_snapshot_json TEXT NOT NULL CHECK(json_valid(rule_snapshot_json)),participant_snapshot_json TEXT NOT NULL CHECK(json_valid(participant_snapshot_json)),
 state TEXT NOT NULL CHECK(state IN ('draft','active','calibrating','closed','archived')),activated_at TEXT,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,id,version),
 FOREIGN KEY(account_group_id,rule_id,rule_version) REFERENCES performance_rules(account_group_id,id,version),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 CHECK((scope_type='company' AND center_id IS NULL AND department_id IS NULL AND employee_id IS NULL)
  OR (scope_type='org' AND center_id IS NOT NULL AND employee_id IS NULL)
  OR (scope_type='employee' AND center_id IS NULL AND department_id IS NULL AND employee_id IS NOT NULL)),
 CHECK(start_at<=self_deadline AND self_deadline<=manager_deadline AND manager_deadline<=calibration_deadline AND calibration_deadline<=end_at),
 CHECK(start_at<=feedback_deadline AND feedback_deadline<=calibration_deadline)
);
--> statement-breakpoint
CREATE INDEX performance_cycles_scope ON performance_cycles(account_group_id,scope_type,employee_id,center_id,department_id,state,start_at DESC);
--> statement-breakpoint
CREATE TRIGGER performance_cycle_active_snapshot_immutable BEFORE UPDATE ON performance_cycles
WHEN OLD.state<>'draft' AND (NEW.rule_id<>OLD.rule_id OR NEW.rule_version<>OLD.rule_version OR NEW.scope_type<>OLD.scope_type
 OR NEW.center_id IS NOT OLD.center_id OR NEW.department_id IS NOT OLD.department_id OR NEW.employee_id IS NOT OLD.employee_id
 OR NEW.period<>OLD.period OR NEW.start_at<>OLD.start_at OR NEW.end_at<>OLD.end_at OR NEW.self_deadline<>OLD.self_deadline
 OR NEW.manager_deadline<>OLD.manager_deadline OR NEW.feedback_deadline<>OLD.feedback_deadline
 OR NEW.calibration_deadline<>OLD.calibration_deadline OR NEW.requires_360<>OLD.requires_360
 OR NEW.rule_snapshot_json<>OLD.rule_snapshot_json OR NEW.participant_snapshot_json<>OLD.participant_snapshot_json)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_CYCLE_SNAPSHOT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_cycle_state_forward_only BEFORE UPDATE ON performance_cycles
WHEN (OLD.state='draft' AND NEW.state NOT IN ('draft','active'))
 OR (OLD.state='active' AND NEW.state NOT IN ('active','calibrating'))
 OR (OLD.state='calibrating' AND NEW.state NOT IN ('calibrating','closed'))
 OR (OLD.state='closed' AND NEW.state NOT IN ('closed','archived'))
 OR (OLD.state='archived' AND NEW.state<>'archived')
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_CYCLE_STATE_FORWARD_ONLY'); END;
--> statement-breakpoint
CREATE TABLE performance_reviews (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,cycle_id TEXT NOT NULL,cycle_version INTEGER NOT NULL CHECK(cycle_version>0),
 subject_key TEXT NOT NULL,employee_id TEXT NOT NULL,subject_user_id TEXT NOT NULL,assigned_manager_user_id TEXT NOT NULL,
 employee_snapshot_json TEXT NOT NULL CHECK(json_valid(employee_snapshot_json)),organization_snapshot_json TEXT NOT NULL CHECK(json_valid(organization_snapshot_json)),
 manager_snapshot_json TEXT NOT NULL CHECK(json_valid(manager_snapshot_json)),rule_snapshot_json TEXT NOT NULL CHECK(json_valid(rule_snapshot_json)),
 goals_snapshot_json TEXT NOT NULL CHECK(json_valid(goals_snapshot_json)),state TEXT NOT NULL CHECK(state IN ('self_pending','manager_pending','calibrating','completed','archived')),
 self_submitted_at TEXT,self_late INTEGER NOT NULL DEFAULT 0 CHECK(self_late IN (0,1)),manager_submitted_at TEXT,
 manager_late INTEGER NOT NULL DEFAULT 0 CHECK(manager_late IN (0,1)),calibrated_at TEXT,calibration_late INTEGER NOT NULL DEFAULT 0 CHECK(calibration_late IN (0,1)),
 final_grade_code TEXT,version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,cycle_id,subject_key),
 FOREIGN KEY(account_group_id,cycle_id) REFERENCES performance_cycles(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,subject_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,assigned_manager_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(subject_user_id<>assigned_manager_user_id)
);
--> statement-breakpoint
CREATE INDEX performance_reviews_actor ON performance_reviews(account_group_id,subject_user_id,assigned_manager_user_id,state,cycle_id);
--> statement-breakpoint
CREATE TABLE performance_review_items (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),review_id TEXT NOT NULL,id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('KPI','OKR','behavior')),source_goal_id TEXT,source_goal_version INTEGER,
 weight REAL NOT NULL CHECK(weight>=0 AND weight<=100),self_score REAL CHECK(self_score>=0 AND self_score<=100),
 manager_score REAL CHECK(manager_score>=0 AND manager_score<=100),evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 self_comment TEXT NOT NULL,manager_comment TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,review_id,id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,source_goal_id) REFERENCES performance_goals(account_group_id,id),
 CHECK((source_goal_id IS NULL AND source_goal_version IS NULL) OR (source_goal_id IS NOT NULL AND source_goal_version>0))
);
--> statement-breakpoint
CREATE TABLE performance_review_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
 action TEXT NOT NULL,before_version INTEGER NOT NULL CHECK(before_version>=0),after_version INTEGER NOT NULL CHECK(after_version>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),request_id TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,after_version),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,actor_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(after_version=before_version+1)
);
--> statement-breakpoint
CREATE TRIGGER performance_review_revision_immutable BEFORE UPDATE ON performance_review_revisions
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_REVIEW_REVISION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_360_invitations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,giver_user_id TEXT NOT NULL,inviter_user_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('invited','submitted','expired','cancelled')),closes_at TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,giver_user_id),UNIQUE(account_group_id,id,review_id,giver_user_id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,giver_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,inviter_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(giver_user_id<>inviter_user_id)
);
--> statement-breakpoint
CREATE INDEX performance_360_invitations_giver ON performance_360_invitations(account_group_id,giver_user_id,status,closes_at);
--> statement-breakpoint
CREATE TABLE performance_360_responses (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,invitation_id TEXT NOT NULL,review_id TEXT NOT NULL,giver_user_id TEXT NOT NULL,
 response_json TEXT NOT NULL CHECK(json_valid(response_json)),submitted_at TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,invitation_id),
 FOREIGN KEY(account_group_id,invitation_id,review_id,giver_user_id)
  REFERENCES performance_360_invitations(account_group_id,id,review_id,giver_user_id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,giver_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE INDEX performance_360_responses_review ON performance_360_responses(account_group_id,review_id,submitted_at);
--> statement-breakpoint
CREATE TRIGGER performance_360_response_immutable BEFORE UPDATE ON performance_360_responses
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_360_RESPONSE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_calibrations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
 before_grade_code TEXT,after_grade_code TEXT NOT NULL,reason TEXT NOT NULL,review_before_version INTEGER NOT NULL CHECK(review_before_version>0),
 review_after_version INTEGER NOT NULL CHECK(review_after_version>0),request_id TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,review_after_version),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,actor_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(review_after_version=review_before_version+1),CHECK(length(trim(reason))>0)
);
--> statement-breakpoint
CREATE TRIGGER performance_calibration_immutable BEFORE UPDATE ON performance_calibrations
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_CALIBRATION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_results (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,cycle_id TEXT NOT NULL,employee_id TEXT NOT NULL,
 review_version INTEGER NOT NULL CHECK(review_version>0),rule_version INTEGER NOT NULL CHECK(rule_version>0),grade_code TEXT NOT NULL,
 result_snapshot_json TEXT NOT NULL CHECK(json_valid(result_snapshot_json)),
 state TEXT NOT NULL CHECK(state IN ('published','acknowledged','closed','archived','superseded')),
 supersedes_result_id TEXT,correction_reason TEXT NOT NULL DEFAULT '',published_by TEXT NOT NULL,published_at TEXT NOT NULL,
 acknowledged_by TEXT,acknowledged_at TEXT,closed_at TEXT,archived_at TEXT,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,review_version),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,cycle_id) REFERENCES performance_cycles(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,published_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,acknowledged_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,supersedes_result_id) REFERENCES performance_results(account_group_id,id),
 CHECK(supersedes_result_id IS NULL OR supersedes_result_id<>id),
 CHECK((supersedes_result_id IS NULL AND correction_reason='') OR (supersedes_result_id IS NOT NULL AND length(trim(correction_reason))>0)),
 CHECK((state='published' AND acknowledged_at IS NULL) OR state<>'published'),
 CHECK((acknowledged_at IS NULL AND acknowledged_by IS NULL) OR (acknowledged_at IS NOT NULL AND acknowledged_by IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX performance_results_employee ON performance_results(account_group_id,employee_id,state,published_at DESC);
--> statement-breakpoint
CREATE TRIGGER performance_result_existing_history BEFORE INSERT ON performance_results
WHEN NEW.supersedes_result_id IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM performance_results previous WHERE previous.account_group_id=NEW.account_group_id
 AND previous.id=NEW.supersedes_result_id AND previous.review_id=NEW.review_id AND previous.review_version<NEW.review_version
)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_RESULT_INVALID_HISTORY'); END;
--> statement-breakpoint
CREATE TRIGGER performance_result_payload_immutable BEFORE UPDATE ON performance_results
WHEN NEW.review_id<>OLD.review_id OR NEW.cycle_id<>OLD.cycle_id OR NEW.employee_id<>OLD.employee_id
 OR NEW.review_version<>OLD.review_version OR NEW.rule_version<>OLD.rule_version OR NEW.grade_code<>OLD.grade_code
 OR NEW.result_snapshot_json<>OLD.result_snapshot_json OR NEW.supersedes_result_id IS NOT OLD.supersedes_result_id
 OR NEW.correction_reason<>OLD.correction_reason OR NEW.published_by<>OLD.published_by OR NEW.published_at<>OLD.published_at
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_RESULT_PAYLOAD_IMMUTABLE'); END;
