CREATE TABLE performance_applications (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('idp','pip','compensation','strategy_budget','department_bonus')),
 source_type TEXT NOT NULL CHECK(source_type IN ('employee_result','organization_result')),
 result_id TEXT NOT NULL,result_version INTEGER NOT NULL CHECK(result_version>0),subject_type TEXT NOT NULL CHECK(subject_type IN ('employee','org')),employee_id TEXT,
 center_id TEXT,department_id TEXT,payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
 state TEXT NOT NULL CHECK(state IN ('draft','hr_review','communicated','active','closed','cancelled')),
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,created_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,updated_by) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK((kind IN ('idp','pip','compensation') AND source_type='employee_result' AND subject_type='employee' AND employee_id IS NOT NULL AND center_id IS NULL AND department_id IS NULL)
  OR (kind IN ('strategy_budget','department_bonus') AND source_type='organization_result' AND subject_type='org' AND employee_id IS NULL AND center_id IS NOT NULL AND (kind<>'department_bonus' OR department_id IS NOT NULL)))
);
--> statement-breakpoint
CREATE INDEX performance_applications_employee ON performance_applications(account_group_id,employee_id,kind,state,updated_at DESC);
--> statement-breakpoint
CREATE TRIGGER performance_application_exact_source_insert BEFORE INSERT ON performance_applications
WHEN NEW.source_type='employee_result' AND NOT EXISTS(SELECT 1 FROM performance_results r WHERE r.account_group_id=NEW.account_group_id AND r.id=NEW.result_id AND r.version=NEW.result_version AND r.employee_id=NEW.employee_id AND r.state IN ('published','acknowledged','closed','archived'))
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_APPLICATION_STALE_SOURCE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_application_source_immutable BEFORE UPDATE ON performance_applications
WHEN NEW.source_type<>OLD.source_type OR NEW.result_id<>OLD.result_id OR NEW.result_version<>OLD.result_version OR NEW.subject_type<>OLD.subject_type OR NEW.employee_id IS NOT OLD.employee_id OR NEW.center_id IS NOT OLD.center_id OR NEW.department_id IS NOT OLD.department_id OR NEW.kind<>OLD.kind
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_APPLICATION_SOURCE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_result_application_reference_delete BEFORE DELETE ON performance_results
WHEN EXISTS(SELECT 1 FROM performance_applications a WHERE a.account_group_id=OLD.account_group_id AND a.source_type='employee_result' AND a.result_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_RESULT_IN_USE'); END;
--> statement-breakpoint
CREATE TABLE performance_application_events (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,application_id TEXT NOT NULL,application_version INTEGER NOT NULL CHECK(application_version>0),
 event_type TEXT NOT NULL CHECK(event_type IN ('review','checkpoint','communication','closure','progress')),
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),actor_user_id TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,application_id) REFERENCES performance_applications(account_group_id,id),
 FOREIGN KEY(account_group_id,actor_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE INDEX performance_application_events_application ON performance_application_events(account_group_id,application_id,created_at,id);
--> statement-breakpoint
CREATE TABLE performance_surveys (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,subject_type TEXT NOT NULL CHECK(subject_type IN ('company','org','employee')),
 center_id TEXT,department_id TEXT,employee_id TEXT,questions_json TEXT NOT NULL CHECK(json_valid(questions_json)),
 participant_snapshot_json TEXT NOT NULL CHECK(json_valid(participant_snapshot_json)),minimum_responses INTEGER NOT NULL CHECK(minimum_responses>=3),
 opens_at TEXT NOT NULL,closes_at TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('draft','open','closed','archived')),
 version INTEGER NOT NULL CHECK(version>0),created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,created_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,updated_by) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK((subject_type='company' AND center_id IS NULL AND department_id IS NULL AND employee_id IS NULL)
  OR (subject_type='org' AND center_id IS NOT NULL AND employee_id IS NULL)
  OR (subject_type='employee' AND employee_id IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE performance_survey_responses (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,survey_id TEXT NOT NULL,participant_user_id TEXT NOT NULL,
 survey_version INTEGER NOT NULL CHECK(survey_version>0),answers_json TEXT NOT NULL CHECK(json_valid(answers_json)),submitted_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),UNIQUE(account_group_id,survey_id,participant_user_id),
 FOREIGN KEY(account_group_id,survey_id) REFERENCES performance_surveys(account_group_id,id),
 FOREIGN KEY(account_group_id,participant_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE performance_ai_drafts (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,feature TEXT NOT NULL CHECK(feature IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14')),target_type TEXT NOT NULL,target_id TEXT NOT NULL,target_version INTEGER NOT NULL CHECK(target_version>0),
 input_refs_json TEXT NOT NULL CHECK(json_valid(input_refs_json)),user_input_json TEXT NOT NULL CHECK(json_valid(user_input_json)),
 current_revision INTEGER NOT NULL CHECK(current_revision>0),selected_candidate_id TEXT,run_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('draft','running','ready','adopted','cancelled','failed')),
 creator_user_id TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,creator_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,run_id) REFERENCES forge_ai_runs(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE performance_analyses (
 account_group_id TEXT NOT NULL,id TEXT NOT NULL,feature TEXT NOT NULL CHECK(feature IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14')),target_type TEXT NOT NULL,target_id TEXT NOT NULL,target_version INTEGER NOT NULL CHECK(target_version>0),
 source_refs_json TEXT NOT NULL CHECK(json_valid(source_refs_json)),source_hash TEXT NOT NULL,result_json TEXT NOT NULL CHECK(json_valid(result_json)),
 reviewed_by TEXT,reviewed_at TEXT,created_by TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),FOREIGN KEY(account_group_id,created_by) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,reviewed_by) REFERENCES account_group_memberships(account_group_id,user_id),
 CHECK((reviewed_by IS NULL AND reviewed_at IS NULL) OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
