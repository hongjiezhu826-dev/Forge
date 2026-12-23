CREATE TABLE talent_development_authorizations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 grantee_user_id TEXT NOT NULL,
 capability TEXT NOT NULL CHECK(capability IN ('model_publish','task_govern','profile_publish','nine_box','development_link')),
 center_id TEXT,
 department_id TEXT,
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('active','revoked')),
 granted_by TEXT NOT NULL REFERENCES forge_users(id),
 reason TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK(department_id IS NULL OR center_id IS NOT NULL),
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,grantee_user_id) REFERENCES account_group_memberships(account_group_id,user_id),
 FOREIGN KEY(account_group_id,center_id) REFERENCES forge_organization_options(account_group_id,id),
 FOREIGN KEY(account_group_id,department_id) REFERENCES forge_organization_options(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_models (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 family_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('draft','published')),
 content_json TEXT NOT NULL CHECK(json_valid(content_json)),
 source_model_id TEXT,
 source_version INTEGER,
 created_by TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK((source_model_id IS NULL)=(source_version IS NULL)),
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,family_id,version),
 UNIQUE(account_group_id,id,version),
 UNIQUE(account_group_id,source_model_id,source_version,status)
);
--> statement-breakpoint
CREATE TABLE talent_development_tasks (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 employee_id TEXT NOT NULL,
 model_id TEXT NOT NULL,
 model_version INTEGER NOT NULL,
 subject_user_id TEXT,
 binding_version INTEGER,
 cycle_id TEXT NOT NULL,
 context TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('draft','collecting','reviewing','published','closed','cancelled')),
 version INTEGER NOT NULL CHECK(version>0),
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
 due_date TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK(status IN ('draft','cancelled') OR (subject_user_id IS NOT NULL AND binding_version>0)),
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,model_id,model_version) REFERENCES talent_development_models(account_group_id,id,version),
 FOREIGN KEY(account_group_id,subject_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE talent_development_dispatch_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_participants (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('self','manager','observer')),
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('active','revoked')),
 assigned_by TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,id,task_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE talent_development_observations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 participant_id TEXT NOT NULL,
 assignment_version INTEGER NOT NULL CHECK(assignment_version>0),
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('draft','submitted')),
 values_json TEXT NOT NULL CHECK(json_valid(values_json)),
 submitted_at TEXT,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,participant_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,participant_id,task_id) REFERENCES talent_development_participants(account_group_id,id,task_id)
);
--> statement-breakpoint
CREATE TABLE talent_development_observation_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 observation_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 action TEXT NOT NULL,
 values_json TEXT NOT NULL CHECK(json_valid(values_json)),
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 reason TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,observation_id,version),
 FOREIGN KEY(account_group_id,observation_id) REFERENCES talent_development_observations(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_scenario_responses (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 participant_id TEXT NOT NULL,
 assignment_version INTEGER NOT NULL CHECK(assignment_version>0),
 scenario_id TEXT NOT NULL,
 round INTEGER NOT NULL CHECK(round IN (1,2)),
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('draft','submitted')),
 response_json TEXT NOT NULL CHECK(json_valid(response_json)),
 submitted_at TEXT,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,participant_id,scenario_id,round),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,participant_id,task_id) REFERENCES talent_development_participants(account_group_id,id,task_id)
);
--> statement-breakpoint
CREATE TABLE talent_development_scenario_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 response_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 response_json TEXT NOT NULL CHECK(json_valid(response_json)),
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,response_id,version),
 FOREIGN KEY(account_group_id,response_id) REFERENCES talent_development_scenario_responses(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_evidence_sets (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json)),
 selected_by TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_files (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 uploader_user_id TEXT NOT NULL REFERENCES forge_users(id),
 object_key TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 name TEXT NOT NULL,
 content_type TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(size>=0),
 fingerprint TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('ready','unavailable')),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,object_key),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_evidence_refs (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 evidence_set_id TEXT NOT NULL,
 source_kind TEXT NOT NULL CHECK(source_kind IN ('qualification','project','performance','upload','observation')),
 source_id TEXT NOT NULL,
 source_version TEXT NOT NULL,
 employee_id TEXT NOT NULL,
 metadata_json TEXT NOT NULL CHECK(json_valid(metadata_json)),
 fingerprint TEXT NOT NULL,
 original_file_id TEXT,
 copied_file_id TEXT,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,evidence_set_id,fingerprint),
 FOREIGN KEY(account_group_id,evidence_set_id) REFERENCES talent_development_evidence_sets(account_group_id,id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,copied_file_id) REFERENCES talent_development_files(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_profiles (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 source_manifest_json TEXT NOT NULL CHECK(json_valid(source_manifest_json)),
 content_json TEXT NOT NULL CHECK(json_valid(content_json)),
 supersedes_id TEXT,
 published_by TEXT NOT NULL REFERENCES forge_users(id),
 published_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,version),
 UNIQUE(account_group_id,id,version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_profile_drafts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 source_manifest_json TEXT NOT NULL CHECK(json_valid(source_manifest_json)),
 content_json TEXT NOT NULL CHECK(json_valid(content_json)),
 supersedes_id TEXT,
 updated_by TEXT NOT NULL REFERENCES forge_users(id),
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,supersedes_id) REFERENCES talent_development_profiles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_review_requests (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 publication_id TEXT NOT NULL,
 subject_user_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('supplement','review')),
 content TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('open','resolved')),
 version INTEGER NOT NULL CHECK(version>0),
 response TEXT NOT NULL DEFAULT '',
 resolved_by TEXT REFERENCES forge_users(id),
 resolved_at TEXT,
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,publication_id) REFERENCES talent_development_profiles(account_group_id,id),
 FOREIGN KEY(account_group_id,subject_user_id) REFERENCES account_group_memberships(account_group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE talent_development_nine_box_revisions (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 publication_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 performance_band INTEGER NOT NULL CHECK(performance_band BETWEEN 1 AND 3),
 development_band INTEGER NOT NULL CHECK(development_band BETWEEN 1 AND 3),
 basis TEXT NOT NULL,
 source_refs_json TEXT NOT NULL CHECK(json_valid(source_refs_json)),
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,publication_id,version),
 FOREIGN KEY(account_group_id,publication_id) REFERENCES talent_development_profiles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_links (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 employee_id TEXT NOT NULL,
 publication_id TEXT NOT NULL,
 publication_version INTEGER NOT NULL,
 idp_id TEXT NOT NULL,
 idp_owner TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 selected_dimensions_json TEXT NOT NULL CHECK(json_valid(selected_dimensions_json)),
 kind TEXT NOT NULL CHECK(kind IN ('create','link')),
 created_by TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,publication_id,idp_id),
 FOREIGN KEY(account_group_id,employee_id) REFERENCES employee_records(account_group_id,id),
 FOREIGN KEY(account_group_id,publication_id,publication_version) REFERENCES talent_development_profiles(account_group_id,id,version)
);
--> statement-breakpoint
CREATE TABLE talent_development_ledger (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 publication_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 followup_task_id TEXT,
 observed_at TEXT NOT NULL,
 context TEXT NOT NULL,
 actual_behavior TEXT NOT NULL,
 alternative_explanation TEXT NOT NULL,
 human_correction TEXT NOT NULL,
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,publication_id,version),
 FOREIGN KEY(account_group_id,publication_id) REFERENCES talent_development_profiles(account_group_id,id),
 FOREIGN KEY(account_group_id,followup_task_id) REFERENCES talent_development_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_ai_candidates (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 run_id TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('evidence-map','idp-goals')),
 task_version INTEGER NOT NULL,
 evidence_set_version INTEGER NOT NULL,
 profile_draft_version INTEGER,
 version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('candidate','accepted','rejected','stale')),
 output_json TEXT NOT NULL CHECK(json_valid(output_json)),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,run_id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_development_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,run_id) REFERENCES forge_ai_runs(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_development_access_events (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 resource_kind TEXT NOT NULL,
 resource_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('read-sensitive','download')),
 actor_user_id TEXT NOT NULL REFERENCES forge_users(id),
 purpose TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX talent_development_authorization_active ON talent_development_authorizations(account_group_id,grantee_user_id,capability,COALESCE(center_id,''),COALESCE(department_id,'')) WHERE status='active';
--> statement-breakpoint
CREATE UNIQUE INDEX talent_development_participant_active ON talent_development_participants(account_group_id,task_id,user_id,kind) WHERE status='active';
--> statement-breakpoint
CREATE TRIGGER talent_development_dispatch_revisions_immutable BEFORE UPDATE ON talent_development_dispatch_revisions BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_observation_revisions_immutable BEFORE UPDATE ON talent_development_observation_revisions BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_scenario_revisions_immutable BEFORE UPDATE ON talent_development_scenario_revisions BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_evidence_sets_immutable BEFORE UPDATE ON talent_development_evidence_sets BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_profiles_immutable BEFORE UPDATE ON talent_development_profiles BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_nine_box_revisions_immutable BEFORE UPDATE ON talent_development_nine_box_revisions BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_ledger_immutable BEFORE UPDATE ON talent_development_ledger BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_access_events_immutable BEFORE UPDATE ON talent_development_access_events BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_models_immutable BEFORE UPDATE ON talent_development_models WHEN OLD.status='published' OR NEW.id<>OLD.id OR NEW.account_group_id<>OLD.account_group_id OR NEW.family_id<>OLD.family_id BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_MODEL_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_development_files_key_immutable BEFORE UPDATE ON talent_development_files WHEN NEW.id<>OLD.id OR NEW.account_group_id<>OLD.account_group_id OR NEW.object_key<>OLD.object_key OR NEW.task_id<>OLD.task_id BEGIN SELECT RAISE(ABORT,'TALENT_DEVELOPMENT_FILE_IMMUTABLE'); END;

