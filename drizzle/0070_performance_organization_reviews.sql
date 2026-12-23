-- Tenant organization performance reviews. Explicit center/department subjects only; no employee synthesis or production seeds.
CREATE TABLE performance_organization_cycles (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,rule_id TEXT NOT NULL,rule_version INTEGER NOT NULL CHECK(rule_version>0),
 period TEXT NOT NULL,start_at TEXT NOT NULL,review_deadline TEXT NOT NULL,calibration_deadline TEXT NOT NULL,end_at TEXT NOT NULL,
 rule_snapshot_json TEXT NOT NULL CHECK(json_valid(rule_snapshot_json)),state TEXT NOT NULL CHECK(state IN ('draft','active','calibrating','closed','archived')),
 activated_at TEXT,closed_at TEXT,archived_at TEXT,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,id,version),
 FOREIGN KEY(account_group_id,rule_id,rule_version) REFERENCES performance_rules(account_group_id,id,version),
 CHECK(start_at<=review_deadline AND review_deadline<=calibration_deadline AND calibration_deadline<=end_at)
);
--> statement-breakpoint
CREATE INDEX performance_organization_cycles_state ON performance_organization_cycles(account_group_id,state,start_at DESC);
--> statement-breakpoint
CREATE INDEX performance_organization_cycles_period ON performance_organization_cycles(account_group_id,period,state);
--> statement-breakpoint
CREATE TRIGGER performance_organization_cycle_snapshot_immutable BEFORE UPDATE ON performance_organization_cycles
WHEN OLD.state<>'draft' AND (NEW.rule_id<>OLD.rule_id OR NEW.rule_version<>OLD.rule_version OR NEW.period<>OLD.period
 OR NEW.start_at<>OLD.start_at OR NEW.review_deadline<>OLD.review_deadline OR NEW.calibration_deadline<>OLD.calibration_deadline
 OR NEW.end_at<>OLD.end_at OR NEW.rule_snapshot_json<>OLD.rule_snapshot_json)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_CYCLE_SNAPSHOT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_organization_cycle_state_forward_only BEFORE UPDATE ON performance_organization_cycles
WHEN (OLD.state='draft' AND NEW.state NOT IN ('draft','active'))
 OR (OLD.state='active' AND NEW.state NOT IN ('active','calibrating'))
 OR (OLD.state='calibrating' AND NEW.state NOT IN ('calibrating','closed'))
 OR (OLD.state='closed' AND NEW.state NOT IN ('closed','archived'))
 OR (OLD.state='archived' AND NEW.state<>'archived')
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_CYCLE_STATE_FORWARD_ONLY'); END;
--> statement-breakpoint
CREATE TABLE performance_organization_reviews (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,cycle_id TEXT NOT NULL,cycle_version INTEGER NOT NULL CHECK(cycle_version>0),
 rule_id TEXT NOT NULL,rule_version INTEGER NOT NULL CHECK(rule_version>0),subject_type TEXT NOT NULL CHECK(subject_type IN ('center','department')),
 subject_key TEXT NOT NULL,center_id TEXT NOT NULL,department_id TEXT,assigned_reviewer_user_id TEXT NOT NULL,
 assigned_reviewer_membership_version INTEGER NOT NULL CHECK(assigned_reviewer_membership_version>0),
 organization_snapshot_json TEXT NOT NULL CHECK(json_valid(organization_snapshot_json)),reviewer_snapshot_json TEXT NOT NULL CHECK(json_valid(reviewer_snapshot_json)),
 rule_snapshot_json TEXT NOT NULL CHECK(json_valid(rule_snapshot_json)),goals_snapshot_json TEXT NOT NULL CHECK(json_valid(goals_snapshot_json)),
 state TEXT NOT NULL CHECK(state IN ('draft','review_pending','calibrating','completed','archived')),
 review_submitted_at TEXT,review_late INTEGER NOT NULL DEFAULT 0 CHECK(review_late IN (0,1)),calibrated_at TEXT,
 calibration_late INTEGER NOT NULL DEFAULT 0 CHECK(calibration_late IN (0,1)),final_grade_code TEXT,
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,cycle_id,subject_key),UNIQUE(account_group_id,id,version),
 FOREIGN KEY(account_group_id,cycle_id) REFERENCES performance_organization_cycles(account_group_id,id),
 FOREIGN KEY(account_group_id,rule_id,rule_version) REFERENCES performance_rules(account_group_id,id,version),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,assigned_reviewer_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK((subject_type='center' AND department_id IS NULL AND subject_key='center:'||center_id)
  OR (subject_type='department' AND department_id IS NOT NULL AND subject_key='department:'||department_id)),
 CHECK((state IN ('draft','review_pending') AND final_grade_code IS NULL) OR state='calibrating' OR (state IN ('completed','archived') AND final_grade_code IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX performance_organization_reviews_cycle ON performance_organization_reviews(account_group_id,cycle_id,state,subject_type,center_id,department_id);
--> statement-breakpoint
CREATE INDEX performance_organization_reviews_reviewer ON performance_organization_reviews(account_group_id,assigned_reviewer_user_id,state);
--> statement-breakpoint
CREATE TRIGGER performance_organization_review_snapshot_immutable BEFORE UPDATE ON performance_organization_reviews
WHEN OLD.state<>'draft' AND (NEW.cycle_id<>OLD.cycle_id OR NEW.cycle_version<>OLD.cycle_version OR NEW.rule_id<>OLD.rule_id
 OR NEW.rule_version<>OLD.rule_version OR NEW.subject_type<>OLD.subject_type OR NEW.subject_key<>OLD.subject_key
 OR NEW.center_id<>OLD.center_id OR NEW.department_id IS NOT OLD.department_id OR NEW.organization_snapshot_json<>OLD.organization_snapshot_json
 OR NEW.rule_snapshot_json<>OLD.rule_snapshot_json OR NEW.goals_snapshot_json<>OLD.goals_snapshot_json)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_REVIEW_SNAPSHOT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_organization_review_state_forward_only BEFORE UPDATE ON performance_organization_reviews
WHEN (OLD.state='draft' AND NEW.state NOT IN ('draft','review_pending'))
 OR (OLD.state='review_pending' AND NEW.state NOT IN ('review_pending','calibrating'))
 OR (OLD.state='calibrating' AND NEW.state NOT IN ('calibrating','completed'))
 OR (OLD.state='completed' AND NEW.state NOT IN ('completed','calibrating','archived'))
 OR (OLD.state='archived' AND NEW.state<>'archived')
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_REVIEW_STATE_FORWARD_ONLY'); END;
--> statement-breakpoint
CREATE TABLE performance_organization_review_items (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),review_id TEXT NOT NULL,id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('KPI','OKR','behavior')),source_goal_id TEXT NOT NULL,source_goal_version INTEGER NOT NULL CHECK(source_goal_version>0),
 source_progress_version INTEGER CHECK(source_progress_version IS NULL OR source_progress_version>0),
 source_progress_source_version INTEGER CHECK(source_progress_source_version IS NULL OR source_progress_source_version>=0),
 weight REAL NOT NULL CHECK(weight>=0 AND weight<=100),frozen_progress REAL CHECK(frozen_progress>=0 AND frozen_progress<=100),
 frozen_weight_total REAL NOT NULL CHECK(frozen_weight_total>=0),frozen_weight_valid INTEGER NOT NULL CHECK(frozen_weight_valid IN (0,1)),
 frozen_missing INTEGER NOT NULL CHECK(frozen_missing IN (0,1)),goal_snapshot_json TEXT NOT NULL CHECK(json_valid(goal_snapshot_json)),
 progress_snapshot_json TEXT NOT NULL CHECK(json_valid(progress_snapshot_json)),evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 reviewer_score REAL CHECK(reviewer_score>=0 AND reviewer_score<=100),reviewer_comment TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,review_id,id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_organization_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,source_goal_id) REFERENCES performance_goals(account_group_id,id),
 CHECK((source_progress_version IS NULL AND source_progress_source_version IS NULL)
  OR (source_progress_version IS NOT NULL AND source_progress_source_version IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX performance_organization_review_items_goal ON performance_organization_review_items(account_group_id,source_goal_id,source_goal_version);
--> statement-breakpoint
CREATE TRIGGER performance_organization_review_item_source_immutable BEFORE UPDATE ON performance_organization_review_items
WHEN NEW.kind<>OLD.kind OR NEW.source_goal_id<>OLD.source_goal_id OR NEW.source_goal_version<>OLD.source_goal_version
 OR NEW.source_progress_version IS NOT OLD.source_progress_version OR NEW.source_progress_source_version IS NOT OLD.source_progress_source_version
 OR NEW.weight<>OLD.weight OR NEW.frozen_progress IS NOT OLD.frozen_progress OR NEW.frozen_weight_total<>OLD.frozen_weight_total
 OR NEW.frozen_weight_valid<>OLD.frozen_weight_valid OR NEW.frozen_missing<>OLD.frozen_missing
 OR NEW.goal_snapshot_json<>OLD.goal_snapshot_json OR NEW.progress_snapshot_json<>OLD.progress_snapshot_json
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_REVIEW_ITEM_SOURCE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_organization_review_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('configure','activate','reassign','submit','calibrate','correct','archive')),reason TEXT NOT NULL DEFAULT '',
 before_version INTEGER NOT NULL CHECK(before_version>=0),after_version INTEGER NOT NULL CHECK(after_version>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),request_id TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,after_version),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_organization_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,actor_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK(after_version=before_version+1),CHECK(action NOT IN ('reassign','calibrate','correct') OR length(trim(reason))>0)
);
--> statement-breakpoint
CREATE INDEX performance_organization_review_revisions_review ON performance_organization_review_revisions(account_group_id,review_id,after_version DESC);
--> statement-breakpoint
CREATE TRIGGER performance_organization_review_revision_immutable BEFORE UPDATE ON performance_organization_review_revisions
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_REVIEW_REVISION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE performance_organization_results (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,review_id TEXT NOT NULL,cycle_id TEXT NOT NULL,
 subject_type TEXT NOT NULL CHECK(subject_type IN ('center','department')),subject_key TEXT NOT NULL,center_id TEXT NOT NULL,department_id TEXT,
 review_version INTEGER NOT NULL CHECK(review_version>0),rule_id TEXT NOT NULL,rule_version INTEGER NOT NULL CHECK(rule_version>0),grade_code TEXT NOT NULL,
 result_snapshot_json TEXT NOT NULL CHECK(json_valid(result_snapshot_json)),
 state TEXT NOT NULL CHECK(state IN ('published','acknowledged','closed','archived','superseded')),
 supersedes_result_id TEXT,correction_reason TEXT NOT NULL DEFAULT '',published_by TEXT NOT NULL,published_at TEXT NOT NULL,
 acknowledged_by TEXT,acknowledged_at TEXT,closed_at TEXT,archived_at TEXT,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,review_id,review_version),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_organization_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,cycle_id) REFERENCES performance_organization_cycles(account_group_id,id),
 FOREIGN KEY(account_group_id,rule_id,rule_version) REFERENCES performance_rules(account_group_id,id,version),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,published_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,acknowledged_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,supersedes_result_id) REFERENCES performance_organization_results(account_group_id,id),
 CHECK((subject_type='center' AND department_id IS NULL AND subject_key='center:'||center_id)
  OR (subject_type='department' AND department_id IS NOT NULL AND subject_key='department:'||department_id)),
 CHECK(supersedes_result_id IS NULL OR supersedes_result_id<>id),
 CHECK((supersedes_result_id IS NULL AND correction_reason='') OR (supersedes_result_id IS NOT NULL AND length(trim(correction_reason))>0)),
 CHECK((acknowledged_by IS NULL AND acknowledged_at IS NULL) OR (acknowledged_by IS NOT NULL AND acknowledged_at IS NOT NULL)),
 CHECK((state='published' AND acknowledged_at IS NULL) OR state<>'published')
);
--> statement-breakpoint
CREATE INDEX performance_organization_results_subject ON performance_organization_results(account_group_id,subject_type,center_id,department_id,state,published_at DESC);
--> statement-breakpoint
CREATE INDEX performance_organization_results_review ON performance_organization_results(account_group_id,review_id,state,review_version DESC);
--> statement-breakpoint
CREATE TRIGGER performance_organization_result_existing_history BEFORE INSERT ON performance_organization_results
WHEN NEW.supersedes_result_id IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM performance_organization_results previous WHERE previous.account_group_id=NEW.account_group_id
 AND previous.id=NEW.supersedes_result_id AND previous.review_id=NEW.review_id AND previous.review_version<NEW.review_version
)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_RESULT_INVALID_HISTORY'); END;
--> statement-breakpoint
CREATE TRIGGER performance_organization_result_payload_immutable BEFORE UPDATE ON performance_organization_results
WHEN NEW.review_id<>OLD.review_id OR NEW.cycle_id<>OLD.cycle_id OR NEW.subject_type<>OLD.subject_type OR NEW.subject_key<>OLD.subject_key
 OR NEW.center_id<>OLD.center_id OR NEW.department_id IS NOT OLD.department_id OR NEW.review_version<>OLD.review_version
 OR NEW.rule_id<>OLD.rule_id OR NEW.rule_version<>OLD.rule_version OR NEW.grade_code<>OLD.grade_code
 OR NEW.result_snapshot_json<>OLD.result_snapshot_json OR NEW.supersedes_result_id IS NOT OLD.supersedes_result_id
 OR NEW.correction_reason<>OLD.correction_reason OR NEW.published_by<>OLD.published_by OR NEW.published_at<>OLD.published_at
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_RESULT_PAYLOAD_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_organization_result_state_forward_only BEFORE UPDATE ON performance_organization_results
WHEN (OLD.state='published' AND NEW.state NOT IN ('published','acknowledged','superseded'))
 OR (OLD.state='acknowledged' AND NEW.state NOT IN ('acknowledged','closed','superseded'))
 OR (OLD.state='closed' AND NEW.state NOT IN ('closed','archived','superseded'))
 OR (OLD.state='archived' AND NEW.state NOT IN ('archived','superseded'))
 OR (OLD.state='superseded' AND NEW.state<>'superseded')
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_RESULT_STATE_FORWARD_ONLY'); END;
