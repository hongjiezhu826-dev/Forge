-- Expansion assigns existing rows once; all new writers must supply an explicit enterprise.
CREATE TABLE account_groups (
 id TEXT PRIMARY KEY NOT NULL,
 code TEXT NOT NULL UNIQUE CHECK (length(trim(code)) > 0),
 name TEXT NOT NULL CHECK (length(trim(name)) > 0),
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
 version INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE account_group_memberships (
 id TEXT PRIMARY KEY NOT NULL,
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 user_id TEXT NOT NULL UNIQUE REFERENCES forge_users(id),
 role TEXT NOT NULL CHECK (role IN ('owner','hrvp','compensation_performance','department_manager','hrbp','admin','member','visitor')),
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','disabled','removed')),
 version INTEGER NOT NULL DEFAULT 1,
 assigned_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(account_group_id,user_id)
);
--> statement-breakpoint
CREATE INDEX account_group_memberships_group_idx ON account_group_memberships(account_group_id,status,role);
--> statement-breakpoint
CREATE TABLE account_group_audit_events (
 id TEXT PRIMARY KEY NOT NULL,
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 actor_user_id TEXT NOT NULL,
 actor_username TEXT NOT NULL,
 actor_platform_role TEXT NOT NULL,
 action TEXT NOT NULL,
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL DEFAULT '',
 before_snapshot TEXT NOT NULL DEFAULT '{}',
 after_snapshot TEXT NOT NULL DEFAULT '{}',
 correlation_id TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_group_audit_events_group_idx ON account_group_audit_events(account_group_id,created_at,id);
--> statement-breakpoint
CREATE TABLE account_group_rollout (
 id TEXT PRIMARY KEY NOT NULL CHECK (id='singleton'),
 mode TEXT NOT NULL CHECK (mode IN ('expanding','enforced')),
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO account_group_rollout(id,mode,updated_at) VALUES ('singleton','expanding',CURRENT_TIMESTAMP);
--> statement-breakpoint
ALTER TABLE forge_users ADD COLUMN platform_role TEXT NOT NULL DEFAULT 'standard' CHECK (platform_role IN ('standard','platform_owner'));
--> statement-breakpoint
INSERT INTO account_groups(id,code,name,status,created_by,created_at,updated_at)
 VALUES ('ag_example','example-tenant','Example Organization','active','system-migration',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
--> statement-breakpoint
UPDATE forge_users SET platform_role='platform_owner'
 WHERE role='owner' AND status='active'
 AND (SELECT count(*) FROM forge_users WHERE role='owner' AND status='active')=1;
--> statement-breakpoint
INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
 SELECT 'agm_'||id,'ag_example',id,role,
 CASE status WHEN 'deleted' THEN 'removed' ELSE status END,
 'system-migration',created_at,updated_at FROM forge_users;
--> statement-breakpoint
CREATE TRIGGER account_groups_identity_immutable BEFORE UPDATE OF id,code ON account_groups
 WHEN NEW.id IS NOT OLD.id OR NEW.code IS NOT OLD.code
 BEGIN SELECT RAISE(ABORT,'account_group_identity_immutable'); END;
--> statement-breakpoint
ALTER TABLE compensation_analysis_runs_v2 ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE compensation_analysis_runs_v2 SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX compensation_analysis_runs_v2_account_group_idx ON compensation_analysis_runs_v2(account_group_id);
--> statement-breakpoint
ALTER TABLE compensation_intelligence_files ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE compensation_intelligence_files SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX compensation_intelligence_files_account_group_idx ON compensation_intelligence_files(account_group_id);
--> statement-breakpoint
ALTER TABLE compensation_models ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE compensation_models SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX compensation_models_account_group_idx ON compensation_models(account_group_id);
--> statement-breakpoint
ALTER TABLE compensation_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE compensation_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX compensation_runs_account_group_idx ON compensation_runs(account_group_id);
--> statement-breakpoint
ALTER TABLE employee_audit_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE employee_audit_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX employee_audit_events_account_group_idx ON employee_audit_events(account_group_id);
--> statement-breakpoint
ALTER TABLE employee_change_requests ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE employee_change_requests SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX employee_change_requests_account_group_idx ON employee_change_requests(account_group_id);
--> statement-breakpoint
ALTER TABLE employee_hrbp_scopes ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE employee_hrbp_scopes SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX employee_hrbp_scopes_account_group_idx ON employee_hrbp_scopes(account_group_id);
--> statement-breakpoint
ALTER TABLE employee_manager_scopes ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE employee_manager_scopes SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX employee_manager_scopes_account_group_idx ON employee_manager_scopes(account_group_id);
--> statement-breakpoint
ALTER TABLE employee_records ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE employee_records SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX employee_records_account_group_idx ON employee_records(account_group_id);
--> statement-breakpoint
ALTER TABLE file_storage_compensations ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE file_storage_compensations SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX file_storage_compensations_account_group_idx ON file_storage_compensations(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_action_items ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_action_items SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_action_items_account_group_idx ON forge_action_items(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_activity_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_activity_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_activity_events_account_group_idx ON forge_activity_events(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_activity_tombstones ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_activity_tombstones SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_activity_tombstones_account_group_idx ON forge_activity_tombstones(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_ai_apply_receipts ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_ai_apply_receipts SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_ai_apply_receipts_account_group_idx ON forge_ai_apply_receipts(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_ai_run_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_ai_run_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_ai_run_events_account_group_idx ON forge_ai_run_events(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_ai_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_ai_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_ai_runs_account_group_idx ON forge_ai_runs(account_group_id);
--> statement-breakpoint
-- Historical rows stay readable but cannot execute without a newly authorized retry.
ALTER TABLE forge_ai_runs ADD COLUMN execution_scope TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_ai_analysis_runs ADD COLUMN execution_scope TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE forge_ai_apply_receipts ADD COLUMN execution_scope TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DROP INDEX forge_ai_apply_receipts_idempotency_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX forge_ai_apply_receipts_idempotency_idx
  ON forge_ai_apply_receipts(account_group_id,idempotency_key);
--> statement-breakpoint
ALTER TABLE forge_approval_decision_claims ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_approval_decision_claims SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_approval_decision_claims_account_group_idx ON forge_approval_decision_claims(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_approvals ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_approvals SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_approvals_account_group_idx ON forge_approvals(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_automation_rules ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_automation_rules SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_automation_rules_account_group_idx ON forge_automation_rules(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_automation_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_automation_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_automation_runs_account_group_idx ON forge_automation_runs(account_group_id);
--> statement-breakpoint
DROP INDEX IF EXISTS forge_automation_runs_event_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX forge_automation_runs_group_event_idx ON forge_automation_runs(account_group_id,rule_id,trigger_event_id);
--> statement-breakpoint
ALTER TABLE forge_continuity_sessions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_continuity_sessions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_continuity_sessions_account_group_idx ON forge_continuity_sessions(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_cycle_occurrence_keys ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_cycle_occurrence_keys SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_cycle_occurrence_keys_account_group_idx ON forge_cycle_occurrence_keys(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_cycles ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_cycles SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_cycles_account_group_idx ON forge_cycles(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_entity_revisions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_entity_revisions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_entity_revisions_account_group_idx ON forge_entity_revisions(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_event_deliveries ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_event_deliveries SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_event_deliveries_account_group_idx ON forge_event_deliveries(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_event_outbox ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_event_outbox SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_event_outbox_account_group_idx ON forge_event_outbox(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_files ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_files SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_files_account_group_idx ON forge_files(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_import_batches ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_import_batches SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_import_batches_account_group_idx ON forge_import_batches(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_import_idempotency ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_import_idempotency SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_import_idempotency_account_group_idx ON forge_import_idempotency(account_group_id);
--> statement-breakpoint
DROP INDEX forge_import_idempotency_actor_key_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX forge_import_idempotency_group_actor_key_idx ON forge_import_idempotency(account_group_id,actor_id,idempotency_key);
--> statement-breakpoint
ALTER TABLE forge_messages ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_messages SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_messages_account_group_idx ON forge_messages(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_organization_options ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_organization_options SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_organization_options_account_group_idx ON forge_organization_options(account_group_id);
--> statement-breakpoint
DROP INDEX forge_organization_option_scope_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX forge_organization_option_scope_idx ON forge_organization_options(account_group_id,kind,label,center_id,department_id);
--> statement-breakpoint
ALTER TABLE forge_performance_metrics ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_performance_metrics SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_performance_metrics_account_group_idx ON forge_performance_metrics(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_projects ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_projects SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_projects_account_group_idx ON forge_projects(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_purge_jobs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_purge_jobs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_purge_jobs_account_group_idx ON forge_purge_jobs(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_relations ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_relations SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_relations_account_group_idx ON forge_relations(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_runtime_state ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_runtime_state SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_runtime_state_account_group_idx ON forge_runtime_state(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_saved_views ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_saved_views SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_saved_views_account_group_idx ON forge_saved_views(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_search_documents ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_search_documents SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_search_documents_account_group_idx ON forge_search_documents(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_templates ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_templates SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_templates_account_group_idx ON forge_templates(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_user_summaries ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_user_summaries SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_user_summaries_account_group_idx ON forge_user_summaries(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_workspace_members ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_workspace_members SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_workspace_members_account_group_idx ON forge_workspace_members(account_group_id);
--> statement-breakpoint
ALTER TABLE forge_workspaces ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE forge_workspaces SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX forge_workspaces_account_group_idx ON forge_workspaces(account_group_id);
--> statement-breakpoint
ALTER TABLE job_grade_frameworks ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE job_grade_frameworks SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX job_grade_frameworks_account_group_idx ON job_grade_frameworks(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_candidates ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_candidates SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_candidates_account_group_idx ON knowledge_candidates(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_comments ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_comments SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_comments_account_group_idx ON knowledge_comments(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_item_tombstones ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_item_tombstones SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_item_tombstones_account_group_idx ON knowledge_item_tombstones(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_items ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_items SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_items_account_group_idx ON knowledge_items(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_revisions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_revisions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_revisions_account_group_idx ON knowledge_revisions(account_group_id);
--> statement-breakpoint
ALTER TABLE knowledge_usage_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE knowledge_usage_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX knowledge_usage_events_account_group_idx ON knowledge_usage_events(account_group_id);
--> statement-breakpoint
ALTER TABLE mascot_conversation_turns ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE mascot_conversation_turns SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX mascot_conversation_turns_account_group_idx ON mascot_conversation_turns(account_group_id);
--> statement-breakpoint
ALTER TABLE mascot_user_language_profiles ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE mascot_user_language_profiles SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX mascot_user_language_profiles_account_group_idx ON mascot_user_language_profiles(account_group_id);
--> statement-breakpoint
ALTER TABLE message_attachments ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE message_attachments SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX message_attachments_account_group_idx ON message_attachments(account_group_id);
--> statement-breakpoint
ALTER TABLE project_deliverables ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE project_deliverables SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX project_deliverables_account_group_idx ON project_deliverables(account_group_id);
--> statement-breakpoint
ALTER TABLE project_feedback ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE project_feedback SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX project_feedback_account_group_idx ON project_feedback(account_group_id);
--> statement-breakpoint
ALTER TABLE project_hubs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE project_hubs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX project_hubs_account_group_idx ON project_hubs(account_group_id);
--> statement-breakpoint
ALTER TABLE project_members ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE project_members SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX project_members_account_group_idx ON project_members(account_group_id);
--> statement-breakpoint
ALTER TABLE project_notifications ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE project_notifications SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX project_notifications_account_group_idx ON project_notifications(account_group_id);
--> statement-breakpoint
ALTER TABLE qualification_review_assignments ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE qualification_review_assignments SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX qualification_review_assignments_account_group_idx ON qualification_review_assignments(account_group_id);
--> statement-breakpoint
ALTER TABLE qualification_review_audit_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE qualification_review_audit_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX qualification_review_audit_events_account_group_idx ON qualification_review_audit_events(account_group_id);
--> statement-breakpoint
ALTER TABLE qualification_review_cases ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE qualification_review_cases SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX qualification_review_cases_account_group_idx ON qualification_review_cases(account_group_id);
--> statement-breakpoint
ALTER TABLE qualification_reviewer_pool ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE qualification_reviewer_pool SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX qualification_reviewer_pool_account_group_idx ON qualification_reviewer_pool(account_group_id);
--> statement-breakpoint
ALTER TABLE qualification_workspaces ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE qualification_workspaces SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX qualification_workspaces_account_group_idx ON qualification_workspaces(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_ai_analysis_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_ai_analysis_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_ai_analysis_runs_account_group_idx ON recruitment_ai_analysis_runs(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_applications ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_applications SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_applications_account_group_idx ON recruitment_applications(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_assignments ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_assignments SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_assignments_account_group_idx ON recruitment_assignments(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_audit_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_audit_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_audit_events_account_group_idx ON recruitment_audit_events(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_candidate_archives ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_candidate_archives SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_candidate_archives_account_group_idx ON recruitment_candidate_archives(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_candidates ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_candidates SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_candidates_account_group_idx ON recruitment_candidates(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_decisions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_decisions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_decisions_account_group_idx ON recruitment_decisions(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_documents ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_documents SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_documents_account_group_idx ON recruitment_documents(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_extraction_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_extraction_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_extraction_runs_account_group_idx ON recruitment_extraction_runs(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_interview_feedback ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_interview_feedback SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_interview_feedback_account_group_idx ON recruitment_interview_feedback(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_interviews ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_interviews SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_interviews_account_group_idx ON recruitment_interviews(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_job_profile_versions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_job_profile_versions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_job_profile_versions_account_group_idx ON recruitment_job_profile_versions(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_legacy_id_map ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_legacy_id_map SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_legacy_id_map_account_group_idx ON recruitment_legacy_id_map(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_library_records ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_library_records SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_library_records_account_group_idx ON recruitment_library_records(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_mail_analyses ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_mail_analyses SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_mail_analyses_account_group_idx ON recruitment_mail_analyses(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_mail_connections ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_mail_connections SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_mail_connections_account_group_idx ON recruitment_mail_connections(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_mail_inbox ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_mail_inbox SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_mail_inbox_account_group_idx ON recruitment_mail_inbox(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_mail_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_mail_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_mail_runs_account_group_idx ON recruitment_mail_runs(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_memberships ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_memberships SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_memberships_account_group_idx ON recruitment_memberships(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_migration_runs ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_migration_runs SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_migration_runs_account_group_idx ON recruitment_migration_runs(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_openings ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_openings SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_openings_account_group_idx ON recruitment_openings(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_participants ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_participants SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_participants_account_group_idx ON recruitment_participants(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_position_requisitions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_position_requisitions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_position_requisitions_account_group_idx ON recruitment_position_requisitions(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_positions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_positions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_positions_account_group_idx ON recruitment_positions(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_recycle_items ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_recycle_items SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_recycle_items_account_group_idx ON recruitment_recycle_items(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_requisitions ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_requisitions SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_requisitions_account_group_idx ON recruitment_requisitions(account_group_id);
--> statement-breakpoint
ALTER TABLE recruitment_stage_events ADD COLUMN account_group_id TEXT REFERENCES account_groups(id);
--> statement-breakpoint
UPDATE recruitment_stage_events SET account_group_id='ag_example';
--> statement-breakpoint
CREATE INDEX recruitment_stage_events_account_group_idx ON recruitment_stage_events(account_group_id);
--> statement-breakpoint
DROP INDEX employee_records_employee_no_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX employee_records_employee_no_idx ON employee_records(account_group_id,employee_no) WHERE employee_no<>'';
--> statement-breakpoint
DROP INDEX employee_records_candidate_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX employee_records_candidate_idx ON employee_records(account_group_id,source_candidate_id) WHERE source_candidate_id<>'';
--> statement-breakpoint
DROP INDEX employee_records_application_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX employee_records_application_idx ON employee_records(account_group_id,source_application_id) WHERE source_application_id<>'';
--> statement-breakpoint
DROP INDEX employee_records_qualification_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX employee_records_qualification_idx ON employee_records(account_group_id,qualification_employee_id) WHERE qualification_employee_id<>'';
--> statement-breakpoint
-- A platform Owner can have one workspace in each selected enterprise. Preserve payloads and versions.
CREATE TABLE qualification_workspaces_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  username TEXT NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,username)
);
--> statement-breakpoint
INSERT INTO qualification_workspaces_scoped(account_group_id,username,payload,version,updated_at)
  SELECT account_group_id,username,payload,version,updated_at FROM qualification_workspaces;
--> statement-breakpoint
DROP TABLE qualification_workspaces;
--> statement-breakpoint
ALTER TABLE qualification_workspaces_scoped RENAME TO qualification_workspaces;
--> statement-breakpoint
CREATE TABLE qualification_material_uploads (
  id TEXT PRIMARY KEY NOT NULL,
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  object_key TEXT NOT NULL UNIQUE,
  owner_username TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('standard','employee','review_case')),
  entity_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  expected_size INTEGER NOT NULL,
  upload_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('uploading','ready','deleting','deleted','failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX qualification_material_uploads_account_group_idx
  ON qualification_material_uploads(account_group_id,owner_username,status);
--> statement-breakpoint
-- User drafts and derived workspace/cache keys must not collide when a platform Owner switches enterprises.
CREATE TABLE forge_continuity_sessions_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  username TEXT NOT NULL, surface TEXT NOT NULL, payload TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,username,surface)
);
--> statement-breakpoint
INSERT INTO forge_continuity_sessions_scoped(account_group_id,username,surface,payload,summary,updated_at)
  SELECT account_group_id,username,surface,payload,summary,updated_at FROM forge_continuity_sessions;
--> statement-breakpoint
DROP TABLE forge_continuity_sessions;
--> statement-breakpoint
ALTER TABLE forge_continuity_sessions_scoped RENAME TO forge_continuity_sessions;
--> statement-breakpoint
CREATE INDEX forge_continuity_sessions_account_group_idx ON forge_continuity_sessions(account_group_id);
--> statement-breakpoint
CREATE TABLE forge_workspaces_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
INSERT INTO forge_workspaces_scoped(account_group_id,id,name,status,created_by,created_at,updated_at)
  SELECT account_group_id,id,name,status,created_by,created_at,updated_at FROM forge_workspaces;
--> statement-breakpoint
DROP TABLE forge_workspaces;
--> statement-breakpoint
ALTER TABLE forge_workspaces_scoped RENAME TO forge_workspaces;
--> statement-breakpoint
CREATE INDEX forge_workspaces_account_group_idx ON forge_workspaces(account_group_id);
--> statement-breakpoint
CREATE TABLE forge_workspace_members_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  workspace_id TEXT NOT NULL, username TEXT NOT NULL, workspace_role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,workspace_id,username)
);
--> statement-breakpoint
INSERT INTO forge_workspace_members_scoped(account_group_id,workspace_id,username,workspace_role,status,created_at,updated_at)
  SELECT account_group_id,workspace_id,username,workspace_role,status,created_at,updated_at FROM forge_workspace_members;
--> statement-breakpoint
DROP TABLE forge_workspace_members;
--> statement-breakpoint
ALTER TABLE forge_workspace_members_scoped RENAME TO forge_workspace_members;
--> statement-breakpoint
CREATE INDEX forge_workspace_members_account_group_idx ON forge_workspace_members(account_group_id);
--> statement-breakpoint
CREATE INDEX forge_workspace_members_user_idx ON forge_workspace_members(account_group_id,username,status,updated_at);
--> statement-breakpoint
CREATE TABLE forge_runtime_state_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,key)
);
--> statement-breakpoint
INSERT INTO forge_runtime_state_scoped(account_group_id,key,value,updated_at)
  SELECT account_group_id,key,value,updated_at FROM forge_runtime_state;
--> statement-breakpoint
DROP TABLE forge_runtime_state;
--> statement-breakpoint
ALTER TABLE forge_runtime_state_scoped RENAME TO forge_runtime_state;
--> statement-breakpoint
CREATE INDEX forge_runtime_state_account_group_idx ON forge_runtime_state(account_group_id);
--> statement-breakpoint
-- Derived summaries cannot use a global (workspace,username) cache key for a cross-enterprise Owner.
CREATE TABLE forge_user_summaries_scoped (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  workspace_id TEXT NOT NULL,
  username TEXT NOT NULL,
  pending_count INTEGER NOT NULL DEFAULT 0,
  unread_count INTEGER NOT NULL DEFAULT 0,
  message_unread_count INTEGER NOT NULL DEFAULT 0,
  approval_count INTEGER NOT NULL DEFAULT 0,
  risk_count INTEGER NOT NULL DEFAULT 0,
  due_today_count INTEGER NOT NULL DEFAULT 0,
  projection_role TEXT NOT NULL DEFAULT '',
  projection_version INTEGER NOT NULL DEFAULT 0,
  is_stale INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,workspace_id,username)
);
--> statement-breakpoint
INSERT INTO forge_user_summaries_scoped(account_group_id,workspace_id,username,pending_count,unread_count,message_unread_count,
  approval_count,risk_count,due_today_count,projection_role,projection_version,is_stale,updated_at)
  SELECT account_group_id,workspace_id,username,pending_count,unread_count,message_unread_count,
    approval_count,risk_count,due_today_count,projection_role,projection_version,1,updated_at FROM forge_user_summaries;
--> statement-breakpoint
DROP TABLE forge_user_summaries;
--> statement-breakpoint
ALTER TABLE forge_user_summaries_scoped RENAME TO forge_user_summaries;
--> statement-breakpoint
CREATE INDEX forge_user_summaries_account_group_idx ON forge_user_summaries(account_group_id);
--> statement-breakpoint
CREATE INDEX forge_user_summaries_stale_idx ON forge_user_summaries(account_group_id,is_stale,updated_at);
--> statement-breakpoint
-- Old jobs did not capture their initiating authority. Do not silently execute them
-- with newly inferred permissions; retain snapshots and make an explicit retry possible.
INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at)
  SELECT account_group_id,lower(hex(randomblob(16))),'generic',id,'tenant_context_refresh_required',status,'failed',
    'system:tenant-migration','{"reason":"AI_CONTEXT_REFRESH_REQUIRED"}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM forge_ai_runs WHERE execution_scope='' AND status IN ('queued','running','canceling');
--> statement-breakpoint
UPDATE forge_ai_runs SET status='failed',error_code='AI_CONTEXT_REFRESH_REQUIRED',
  error_message='企业权限模型已升级，原始输入已保留，请重新发起。',error_detail='',progress_phase='failed',progress_percent=100,
  lease_token='',lease_expires_at='',completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE execution_scope='' AND status IN ('queued','running','canceling');
--> statement-breakpoint
INSERT INTO forge_ai_run_events(account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at)
  SELECT account_group_id,lower(hex(randomblob(16))),'recruitment',id,'tenant_context_refresh_required',status,'failed',
    'system:tenant-migration','{"reason":"AI_CONTEXT_REFRESH_REQUIRED"}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM recruitment_ai_analysis_runs WHERE execution_scope='' AND status IN ('queued','running','canceling');
--> statement-breakpoint
UPDATE recruitment_ai_analysis_runs SET status='failed',error_code='AI_CONTEXT_REFRESH_REQUIRED',
  error_message='企业权限模型已升级，原始输入已保留，请重新发起。',progress_phase='failed',progress_percent=100,
  lease_token='',lease_expires_at='',completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE execution_scope='' AND status IN ('queued','running','canceling');
--> statement-breakpoint
UPDATE forge_ai_apply_receipts SET status='failed',error_code='AI_CONTEXT_REFRESH_REQUIRED',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE execution_scope='' AND status='pending';
--> statement-breakpoint
-- Enterprise-local recruitment uniqueness. Runtime schema fallback must not recreate the old indexes.
DROP INDEX recruitment_mail_inbox_source_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_mail_inbox_source_idx ON recruitment_mail_inbox(account_group_id,connection_id,provider_message_id,attachment_id);
--> statement-breakpoint
DROP INDEX recruitment_membership_unique_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_membership_unique_idx ON recruitment_memberships(account_group_id,username,role,business_unit);
--> statement-breakpoint
DROP INDEX recruitment_requisition_legacy_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_requisition_legacy_idx ON recruitment_requisitions(account_group_id,legacy_id) WHERE legacy_id <> '';
--> statement-breakpoint
DROP INDEX recruitment_job_profile_version_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_job_profile_version_idx ON recruitment_job_profile_versions(account_group_id,requisition_id,version);
--> statement-breakpoint
DROP INDEX recruitment_participant_unique_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_participant_unique_idx ON recruitment_participants(account_group_id,requisition_id,username,participant_role);
--> statement-breakpoint
DROP INDEX recruitment_assignment_unique_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_assignment_unique_idx ON recruitment_assignments(account_group_id,requisition_id,username,assignment_role);
--> statement-breakpoint
DROP INDEX recruitment_candidate_legacy_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_candidate_legacy_idx ON recruitment_candidates(account_group_id,legacy_id) WHERE legacy_id <> '';
--> statement-breakpoint
DROP INDEX recruitment_application_legacy_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_application_legacy_idx ON recruitment_applications(account_group_id,legacy_id) WHERE legacy_id <> '';
--> statement-breakpoint
DROP INDEX recruitment_application_pair_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_application_pair_idx ON recruitment_applications(account_group_id,candidate_id,requisition_id) WHERE deleted_at = '';
--> statement-breakpoint
DROP INDEX recruitment_stage_event_idempotency_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_stage_event_idempotency_idx ON recruitment_stage_events(account_group_id,idempotency_key) WHERE idempotency_key <> '';
--> statement-breakpoint
DROP INDEX recruitment_feedback_version_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_feedback_version_idx ON recruitment_interview_feedback(account_group_id,interview_id,reviewer_username,version);
--> statement-breakpoint
DROP INDEX recruitment_decision_version_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_decision_version_idx ON recruitment_decisions(account_group_id,application_id,version);
--> statement-breakpoint
DROP INDEX recruitment_ai_legacy_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_ai_legacy_idx ON recruitment_ai_analysis_runs(account_group_id,legacy_id) WHERE legacy_id <> '';
--> statement-breakpoint
DROP INDEX recruitment_ai_version_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_ai_version_idx ON recruitment_ai_analysis_runs(account_group_id,analysis_type,subject_type,subject_id,version);
--> statement-breakpoint
DROP INDEX recruitment_legacy_map_unique_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_legacy_map_unique_idx ON recruitment_legacy_id_map(account_group_id,legacy_type,legacy_id,target_type);
--> statement-breakpoint
DROP INDEX recruitment_position_requisition_unique_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_position_requisition_unique_idx ON recruitment_position_requisitions(account_group_id,requisition_id);
--> statement-breakpoint
DROP INDEX recruitment_recycle_active_entity_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_recycle_active_entity_idx ON recruitment_recycle_items(account_group_id,entity_type,entity_id) WHERE status = 'active';
