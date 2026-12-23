-- Strong isolation: preserve every row/rowid; no implicit enterprise adoption.
-- All statements must be applied atomically by the migration runner. Invalid legacy references abort the migration.
-- Rollout remains expanding until application, migration and release gates have passed.
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "compensation_runs" c WHERE NOT EXISTS(SELECT 1 FROM "compensation_models" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."model_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "employee_change_requests" c WHERE NOT EXISTS(SELECT 1 FROM "employee_records" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."employee_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "forge_approval_decision_claims" c WHERE NOT EXISTS(SELECT 1 FROM "forge_approvals" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."approval_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "forge_automation_runs" c WHERE NOT EXISTS(SELECT 1 FROM "forge_automation_rules" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."rule_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "forge_cycle_occurrence_keys" c WHERE NOT EXISTS(SELECT 1 FROM "forge_cycles" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."cycle_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "forge_event_deliveries" c WHERE NOT EXISTS(SELECT 1 FROM "forge_event_outbox" p WHERE p.account_group_id=c.account_group_id AND p."event_id"=c."event_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "forge_workspace_members" c WHERE NOT EXISTS(SELECT 1 FROM "forge_workspaces" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."workspace_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "project_members" c WHERE NOT EXISTS(SELECT 1 FROM "project_hubs" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."project_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "project_deliverables" c WHERE NOT EXISTS(SELECT 1 FROM "project_hubs" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."project_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "project_feedback" c WHERE NOT EXISTS(SELECT 1 FROM "project_hubs" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."project_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "project_notifications" c WHERE NOT EXISTS(SELECT 1 FROM "project_hubs" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."project_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "qualification_review_assignments" c WHERE NOT EXISTS(SELECT 1 FROM "qualification_review_cases" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."case_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "knowledge_comments" c WHERE NOT EXISTS(SELECT 1 FROM "knowledge_items" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."knowledge_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "knowledge_revisions" c WHERE NOT EXISTS(SELECT 1 FROM "knowledge_items" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."knowledge_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_applications" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_candidates" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."candidate_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_applications" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_assignments" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_candidate_archives" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_candidates" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."candidate_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_candidate_archives" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_applications" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."application_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_decisions" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_applications" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."application_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_extraction_runs" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_documents" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."document_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_interview_feedback" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_interviews" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."interview_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_interviews" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_applications" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."application_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_job_profile_versions" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_mail_analyses" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_mail_inbox" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."inbox_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_mail_inbox" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_mail_connections" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."connection_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_mail_runs" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_mail_connections" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."connection_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_openings" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_openings" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_job_profile_versions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."profile_version_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_participants" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_position_requisitions" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_positions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."position_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_position_requisitions" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_requisitions" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."requisition_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);
SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM "recruitment_stage_events" c WHERE NOT EXISTS(SELECT 1 FROM "recruitment_applications" p WHERE p.account_group_id=c.account_group_id AND p."id"=c."application_id")) THEN 'true' ELSE 'TENANT_FOREIGN_KEY_MIGRATION_ABORT' END);

PRAGMA defer_foreign_keys=ON;

CREATE TABLE "isolation_v1_compensation_analysis_runs_v2" (
  `id` text PRIMARY KEY NOT NULL,
  `analysis_type` text NOT NULL,
  `title` text NOT NULL,
  `status` text DEFAULT 'completed' NOT NULL,
  `primary_file_ids` text DEFAULT '[]' NOT NULL,
  `correction_file_ids` text DEFAULT '[]' NOT NULL,
  `input_summary` text DEFAULT '{}' NOT NULL,
  `result_payload` text DEFAULT '{}' NOT NULL,
  `skill_receipt` text DEFAULT '{}' NOT NULL,
  `employee_id` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, `center_id` text DEFAULT '' NOT NULL, `center_name` text DEFAULT '' NOT NULL, `department_id` text DEFAULT '' NOT NULL, `department_name` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_compensation_intelligence_files" (
  `id` text PRIMARY KEY NOT NULL,
  `kind` text NOT NULL,
  `object_key` text NOT NULL,
  `original_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size` integer NOT NULL,
  `owner_username` text NOT NULL,
  `entity_type` text DEFAULT '' NOT NULL,
  `entity_id` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_compensation_models" (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL,
  value_base TEXT NOT NULL,
  parameters TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, `project_id` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_compensation_runs" (
  id TEXT PRIMARY KEY NOT NULL,
  model_id TEXT NOT NULL,
  username TEXT NOT NULL,
  input_snapshot TEXT NOT NULL,
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,model_id) REFERENCES "isolation_v1_compensation_models"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_employee_audit_events" (
  `id` text PRIMARY KEY NOT NULL,
  `employee_id` text NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `detail` text DEFAULT '' NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_employee_change_requests" (
  `id` text PRIMARY KEY NOT NULL,
  `employee_id` text NOT NULL,
  `requested_by` text NOT NULL,
  `requestor_role` text NOT NULL,
  `business_unit_scope` text DEFAULT '' NOT NULL,
  `base_version` integer NOT NULL,
  `patch_payload` text DEFAULT '{}' NOT NULL,
  `reason` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `reviewed_at` text DEFAULT '' NOT NULL,
  `review_note` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,employee_id) REFERENCES "isolation_v1_employee_records"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_employee_hrbp_scopes" (
  `id` text PRIMARY KEY NOT NULL,
  `username` text NOT NULL,
  `center_id` text NOT NULL,
  `department_id` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_employee_manager_scopes" (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `username_snapshot` text DEFAULT '' NOT NULL,
  `center_id` text NOT NULL,
  `department_id` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `assigned_by_user_id` text NOT NULL,
  `assigned_by_username` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_employee_records" (
  `id` text PRIMARY KEY NOT NULL,
  `employee_no` text DEFAULT '' NOT NULL,
  `name` text NOT NULL,
  `email` text DEFAULT '' NOT NULL,
  `center_id` text DEFAULT '' NOT NULL,
  `center_name` text DEFAULT '' NOT NULL,
  `department_id` text DEFAULT '' NOT NULL,
  `department_name` text DEFAULT '' NOT NULL,
  `position` text DEFAULT '' NOT NULL,
  `hire_date` text DEFAULT '' NOT NULL,
  `employment_status` text DEFAULT 'active' NOT NULL,
  `current_salary` integer,
  `salary_currency` text DEFAULT 'CNY' NOT NULL,
  `salary_standard` text DEFAULT '' NOT NULL,
  `current_job_grade` text DEFAULT '' NOT NULL,
  `qualification_level` text DEFAULT '' NOT NULL,
  `qualification_result` text DEFAULT '' NOT NULL,
  `qualification_history_payload` text DEFAULT '[]' NOT NULL,
  `qualification_materials_payload` text DEFAULT '[]' NOT NULL,
  `idp_plan_payload` text DEFAULT '{}' NOT NULL,
  `idp_progress` integer DEFAULT 0 NOT NULL,
  `performance_history_payload` text DEFAULT '[]' NOT NULL,
  `talent_review_payload` text DEFAULT '[]' NOT NULL,
  `source_candidate_id` text DEFAULT '' NOT NULL,
  `source_application_id` text DEFAULT '' NOT NULL,
  `qualification_employee_id` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `deleted_at` text DEFAULT '' NOT NULL,
  `deleted_by` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_by` text NOT NULL,
  `updated_at` text NOT NULL
, `job_level` text DEFAULT '' NOT NULL, `fixed_salary` integer, `performance_salary` integer, `has_commission` integer DEFAULT 0 NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_file_storage_compensations" (
  `id` text PRIMARY KEY NOT NULL,
  `kind` text NOT NULL,
  `object_key` text NOT NULL,
  `domain` text NOT NULL,
  `record_id` text DEFAULT '' NOT NULL,
  `reason_code` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `available_at` text NOT NULL,
  `last_error_code` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `resolved_at` text DEFAULT '' NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_action_items" (
  id TEXT PRIMARY KEY NOT NULL,
  created_by TEXT NOT NULL,
  assigned_to TEXT NOT NULL,
  item_type TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  due_at TEXT NOT NULL DEFAULT '',
  snoozed_until TEXT NOT NULL DEFAULT '',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, `project_id` text DEFAULT '' NOT NULL, `deleted_at` text DEFAULT '' NOT NULL, `version` integer DEFAULT 1 NOT NULL, `workspace_id` text DEFAULT 'ws_default' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_activity_events" (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  username TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_activity_tombstones" (
  `activity_id` text NOT NULL,
  `project_id` text NOT NULL,
  `deleted_by` text NOT NULL,
  `deleted_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  PRIMARY KEY(account_group_id,"activity_id")
);

CREATE TABLE "isolation_v1_forge_ai_apply_receipts" (
  `id` text PRIMARY KEY NOT NULL,
  `idempotency_key` text NOT NULL,
  `run_store` text NOT NULL,
  `run_id` text NOT NULL,
  `surface` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL CHECK (`status` IN ('pending','applied','failed')),
  `reviewer_username` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `target_version_before` integer DEFAULT 0 NOT NULL,
  `target_version_after` integer DEFAULT 0 NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `planned_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `audit_id` text DEFAULT '' NOT NULL,
  `correction_of_receipt_id` text DEFAULT '' NOT NULL,
  `error_code` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id), execution_scope TEXT NOT NULL DEFAULT '',
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_ai_run_events" (
  `id` text PRIMARY KEY NOT NULL,
  `run_store` text NOT NULL,
  `run_id` text NOT NULL,
  `event_type` text NOT NULL,
  `from_status` text DEFAULT '' NOT NULL,
  `to_status` text DEFAULT '' NOT NULL,
  `actor_username` text DEFAULT '' NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_ai_runs" (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  surface TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  input_snapshot TEXT NOT NULL,
  output_snapshot TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  evaluation TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0
, `project_id` text DEFAULT '' NOT NULL, `source_path` text DEFAULT '' NOT NULL, `queued_at` text DEFAULT '' NOT NULL, `progress_phase` text DEFAULT 'queued' NOT NULL, `progress_percent` integer DEFAULT 0 NOT NULL, `heartbeat_at` text DEFAULT '' NOT NULL, `cancel_requested_at` text DEFAULT '' NOT NULL, `review_status` text DEFAULT 'pending' NOT NULL, `reviewed_by` text DEFAULT '' NOT NULL, `review_note` text DEFAULT '' NOT NULL, `retry_of_run_id` text DEFAULT '' NOT NULL, `lease_token` text DEFAULT '' NOT NULL, `lease_expires_at` text DEFAULT '' NOT NULL, `error_detail` text DEFAULT '' NOT NULL, `updated_at` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id), execution_scope TEXT NOT NULL DEFAULT '',
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_approval_decision_claims" (
	`approval_id` text NOT NULL,
	`decision` text NOT NULL,
	`result_id` text NOT NULL,
	`result_metadata` text NOT NULL DEFAULT '{}',
	`decided_by` text NOT NULL,
	`decided_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  PRIMARY KEY(account_group_id,"approval_id"),
  FOREIGN KEY(account_group_id,approval_id) REFERENCES "isolation_v1_forge_approvals"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_forge_approvals" (
  id TEXT PRIMARY KEY NOT NULL,
  requester_username TEXT NOT NULL,
  approver_username TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  snapshot_before TEXT NOT NULL DEFAULT '{}',
  snapshot_after TEXT NOT NULL DEFAULT '{}',
  evidence TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  due_at TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, `project_id` text DEFAULT '' NOT NULL, `source_path` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_automation_rules" (
  `id` text PRIMARY KEY NOT NULL,
  `owner_username` text NOT NULL,
  `project_id` text NOT NULL,
  `name` text NOT NULL,
  `trigger_type` text NOT NULL,
  `action_type` text NOT NULL,
  `action_config` text DEFAULT '{}' NOT NULL,
  `requires_confirmation` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_automation_runs" (
  `id` text PRIMARY KEY NOT NULL,
  `rule_id` text NOT NULL,
  `project_id` text NOT NULL,
  `triggered_by` text NOT NULL,
  `trigger_event_id` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `input_snapshot` text DEFAULT '{}' NOT NULL,
  `output_snapshot` text DEFAULT '{}' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `reviewed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,rule_id) REFERENCES "isolation_v1_forge_automation_rules"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_forge_continuity_sessions" (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  username TEXT NOT NULL, surface TEXT NOT NULL, payload TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,username,surface)
);

CREATE TABLE "isolation_v1_forge_cycle_occurrence_keys" (
	`id` text PRIMARY KEY NOT NULL,
	`cycle_id` text NOT NULL,
	`occurrence_key` text NOT NULL,
	`action_id` text NOT NULL,
	`created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,cycle_id) REFERENCES "isolation_v1_forge_cycles"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_forge_cycles" (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  project_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  recurrence TEXT NOT NULL,
  next_run_at TEXT NOT NULL,
  stop_at TEXT NOT NULL DEFAULT '',
  carry_incomplete INTEGER NOT NULL DEFAULT 1,
  reminder_days INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'active',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_entity_revisions" (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_event_deliveries" (`event_id` text NOT NULL, `consumer` text NOT NULL, `status` text DEFAULT 'pending' NOT NULL, `attempts` integer DEFAULT 0 NOT NULL, `available_at` text NOT NULL, `last_error` text DEFAULT '' NOT NULL, `processed_at` text DEFAULT '' NOT NULL, `updated_at` text NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id), PRIMARY KEY(account_group_id,`event_id`,`consumer`),
  FOREIGN KEY(account_group_id,event_id) REFERENCES "isolation_v1_forge_event_outbox"(account_group_id,event_id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_forge_event_outbox" (
  `id` text PRIMARY KEY NOT NULL,
  `event_id` text NOT NULL,
  `project_id` text NOT NULL,
  `event_type` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `available_at` text NOT NULL,
  `processed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  UNIQUE(account_group_id,event_id)
);

CREATE TABLE "isolation_v1_forge_files" (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  object_key TEXT NOT NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sensitivity TEXT NOT NULL DEFAULT 'normal',
  visibility TEXT NOT NULL DEFAULT 'personal',
  source_module TEXT NOT NULL DEFAULT 'files',
  source_id TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  extracted_text TEXT NOT NULL DEFAULT '',
  review_due TEXT NOT NULL DEFAULT '',
  retention_until TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_import_batches" (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  destination TEXT NOT NULL,
  file_id TEXT NOT NULL DEFAULT '',
  mapping TEXT NOT NULL DEFAULT '{}',
  preview TEXT NOT NULL DEFAULT '[]',
  validation_summary TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'staged',
  error_report TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  confirmed_at TEXT NOT NULL DEFAULT ''
, `target_id` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_import_idempotency" (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_digest` text NOT NULL,
	`result_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_messages" (
	`id` text PRIMARY KEY NOT NULL,
	`sender_username` text NOT NULL,
	`recipient_username` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	`read_at` text DEFAULT '' NOT NULL
, `sender_deleted` integer DEFAULT 0 NOT NULL, `recipient_deleted` integer DEFAULT 0 NOT NULL, `message_type` text NOT NULL DEFAULT 'text', `reference_id` text NOT NULL DEFAULT '', `metadata` text NOT NULL DEFAULT '{}', account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_organization_options" (
  `id` text PRIMARY KEY NOT NULL,
  `kind` text NOT NULL,
  `label` text NOT NULL,
  `center_id` text DEFAULT '' NOT NULL,
  `department_id` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_by` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_performance_metrics" (`id` text PRIMARY KEY NOT NULL, `username` text NOT NULL, `route` text NOT NULL, `metric` text NOT NULL, `value` real NOT NULL, `rating` text DEFAULT '' NOT NULL, `navigation_type` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_projects" (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`business_unit` text NOT NULL,
	`owner` text NOT NULL,
	`classification` text NOT NULL,
	`primary_route` text NOT NULL,
	`updated_at` text NOT NULL,
	`payload` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_purge_jobs" (`id` text PRIMARY KEY NOT NULL, `requested_by` text NOT NULL, `requester_role` text NOT NULL, `entity_type` text NOT NULL, `entity_id` text NOT NULL, `title` text DEFAULT '' NOT NULL, `payload` text DEFAULT '{}' NOT NULL, `status` text DEFAULT 'pending' NOT NULL, `phase` text DEFAULT 'queued' NOT NULL, `total_steps` integer DEFAULT 3 NOT NULL, `completed_steps` integer DEFAULT 0 NOT NULL, `attempts` integer DEFAULT 0 NOT NULL, `available_at` text NOT NULL, `error_message` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `updated_at` text NOT NULL, `completed_at` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_relations" (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  from_type TEXT NOT NULL,
  from_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  to_type TEXT NOT NULL,
  to_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_runtime_state" (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,key)
);

CREATE TABLE "isolation_v1_forge_saved_views" (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL,
  query TEXT NOT NULL DEFAULT '{}',
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_search_documents" (`rowid` integer PRIMARY KEY AUTOINCREMENT, `doc_key` text NOT NULL, `entity_type` text NOT NULL, `entity_id` text NOT NULL, `title` text NOT NULL, `body` text DEFAULT '' NOT NULL, `subtitle` text DEFAULT '' NOT NULL, `href` text NOT NULL, `owner_username` text DEFAULT '' NOT NULL, `visibility` text DEFAULT 'personal' NOT NULL, `project_id` text DEFAULT '' NOT NULL, `audience` text DEFAULT '' NOT NULL, `updated_at` text NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,doc_key)
);

CREATE TABLE "isolation_v1_forge_templates" (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  name TEXT NOT NULL,
  template_type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'personal',
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_forge_user_summaries" (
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

CREATE TABLE "isolation_v1_forge_workspace_members" (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  workspace_id TEXT NOT NULL, username TEXT NOT NULL, workspace_role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,workspace_id,username)
,
  FOREIGN KEY(account_group_id,workspace_id) REFERENCES "isolation_v1_forge_workspaces"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_forge_workspaces" (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id)
);

CREATE TABLE "isolation_v1_job_grade_frameworks" (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `source_file_ids` text DEFAULT '[]' NOT NULL,
  `bands_payload` text DEFAULT '[]' NOT NULL,
  `model_payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, `sequence_type` text DEFAULT 'professional' NOT NULL
  CHECK (`sequence_type` IN ('professional','management')), account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_knowledge_candidates" (
	`id` text PRIMARY KEY NOT NULL,
	`source_name` text NOT NULL,
	`source_object_key` text NOT NULL,
	`source_type` text NOT NULL,
	`source_size` integer NOT NULL,
	`source_locations` text NOT NULL,
	`submitted_by` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`domain` text NOT NULL,
	`summary` text NOT NULL,
	`reuse_rule` text NOT NULL,
	`boundary` text NOT NULL,
	`evidence_grade` text NOT NULL,
	`visibility` text NOT NULL,
	`review_due` text NOT NULL,
	`source_anchor` text NOT NULL,
	`tags` text NOT NULL,
	`status` text NOT NULL,
	`extraction_mode` text NOT NULL,
	`created_at` text NOT NULL,
	`reviewed_at` text NOT NULL,
	`reviewer` text NOT NULL,
	`review_note` text NOT NULL
, `library_scope` text DEFAULT 'shared' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_knowledge_comments" (
  `id` text PRIMARY KEY NOT NULL,
  `knowledge_id` text NOT NULL,
  `username` text NOT NULL,
  `display_name` text NOT NULL,
  `content` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,knowledge_id) REFERENCES "isolation_v1_knowledge_items"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_knowledge_item_tombstones" (
	`id` text PRIMARY KEY NOT NULL,
	`deleted_by` text NOT NULL,
	`deleted_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_knowledge_items" (
	`id` text PRIMARY KEY NOT NULL,
	`pack_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`domain` text NOT NULL,
	`summary` text NOT NULL,
	`reuse_rule` text NOT NULL,
	`boundary` text NOT NULL,
	`evidence_grade` text NOT NULL,
	`visibility` text NOT NULL,
	`status` text NOT NULL,
	`review_due` text NOT NULL,
	`source_ref` text NOT NULL,
	`tags` text NOT NULL,
	`seed_version` text NOT NULL,
	`updated_at` text NOT NULL
, `owner_username` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_knowledge_revisions" (
  id TEXT PRIMARY KEY NOT NULL,
  knowledge_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,knowledge_id, version)
,
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,knowledge_id) REFERENCES "isolation_v1_knowledge_items"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_knowledge_usage_events" (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`role` text NOT NULL,
	`surface` text NOT NULL,
	`phase` text NOT NULL,
	`route` text NOT NULL,
	`project_id` text NOT NULL,
	`knowledge_ids` text NOT NULL,
	`created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_mascot_conversation_turns" (
  `id` text PRIMARY KEY NOT NULL,
  `owner_user_id` text NOT NULL,
  `user_text` text NOT NULL,
  `assistant_text` text NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_mascot_user_language_profiles" (
  `owner_user_id` text NOT NULL,
  `profile_json` text DEFAULT '{}' NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  PRIMARY KEY(account_group_id,"owner_user_id")
);

CREATE TABLE "isolation_v1_message_attachments" (
  `id` text PRIMARY KEY NOT NULL,
  `object_key` text NOT NULL,
  `original_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size` integer NOT NULL,
  `uploaded_by` text NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_project_deliverables" (
  `id` text PRIMARY KEY NOT NULL,
  `project_id` text NOT NULL,
  `task_id` text NOT NULL,
  `uploader_username` text NOT NULL,
  `note` text NOT NULL,
  `source_name` text NOT NULL,
  `source_object_key` text NOT NULL,
  `source_type` text NOT NULL,
  `source_size` integer NOT NULL,
  `extracted_text` text NOT NULL,
  `visibility` text DEFAULT 'project' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `ai_status` text DEFAULT 'idle' NOT NULL,
  `ai_review` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, `acceptance_status` text DEFAULT 'pending' NOT NULL, `acceptance_note` text DEFAULT '' NOT NULL, `decided_by` text DEFAULT '' NOT NULL, `decided_at` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES "isolation_v1_project_hubs"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_project_feedback" (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`project_name` text NOT NULL,
	`username` text NOT NULL,
	`adoption` text NOT NULL,
	`change_summary` text NOT NULL,
	`outcome` text NOT NULL,
	`outcome_signal` text NOT NULL,
	`knowledge_ids` text NOT NULL,
	`created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES "isolation_v1_project_hubs"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_project_hubs" (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`name` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, `deleted_at` text DEFAULT '' NOT NULL, `version` integer DEFAULT 1 NOT NULL, `workspace_id` text DEFAULT 'ws_default' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_project_members" (
  `project_id` text NOT NULL,
  `username` text NOT NULL,
  `project_role` text NOT NULL,
  `status` text NOT NULL,
  `invited_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  PRIMARY KEY(account_group_id,`project_id`, `username`)
,
  FOREIGN KEY(account_group_id,project_id) REFERENCES "isolation_v1_project_hubs"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_project_notifications" (
  `id` text PRIMARY KEY NOT NULL,
  `project_id` text NOT NULL,
  `recipient_username` text NOT NULL,
  `actor_username` text NOT NULL,
  `notification_type` text NOT NULL,
  `title` text NOT NULL,
  `message` text NOT NULL,
  `deliverable_id` text DEFAULT '' NOT NULL,
  `read_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,project_id) REFERENCES "isolation_v1_project_hubs"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_qualification_material_uploads" (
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
,
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_qualification_review_assignments" (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL,
  `reviewer_user_id` text NOT NULL,
  `reviewer_username` text NOT NULL,
  `status` text DEFAULT 'assigned' NOT NULL,
  `due_at` text DEFAULT '' NOT NULL,
  `review_payload` text DEFAULT '[]' NOT NULL,
  `recommendation` text DEFAULT 'pending' NOT NULL,
  `overall_comment` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `submitted_at` text DEFAULT '' NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,case_id) REFERENCES "isolation_v1_qualification_review_cases"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_qualification_review_audit_events" (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text DEFAULT '' NOT NULL,
  `actor_user_id` text NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `detail` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_qualification_review_cases" (
  `id` text PRIMARY KEY NOT NULL,
  `qualification_employee_id` text NOT NULL,
  `employee_record_id` text NOT NULL,
  `employee_name` text NOT NULL,
  `center_id` text NOT NULL,
  `center_name` text NOT NULL,
  `department_id` text NOT NULL,
  `department_name` text NOT NULL,
  `position` text DEFAULT '' NOT NULL,
  `standard_id` text NOT NULL,
  `standard_version` text NOT NULL,
  `target_level` text NOT NULL,
  `employee_snapshot` text NOT NULL,
  `standard_snapshot` text NOT NULL,
  `status` text DEFAULT 'awaiting_distribution' NOT NULL,
  `hrbp_user_id` text NOT NULL,
  `hrbp_username` text NOT NULL,
  `recommendation` text DEFAULT 'pending' NOT NULL,
  `synthesis_note` text DEFAULT '' NOT NULL,
  `feedback_note` text DEFAULT '' NOT NULL,
  `recommended_at` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, `final_decision` text DEFAULT 'pending' NOT NULL, `decision_note` text DEFAULT '' NOT NULL, `decided_by` text DEFAULT '' NOT NULL, `decided_at` text DEFAULT '' NOT NULL, `ai_run_key` text DEFAULT '' NOT NULL, `ai_pre_review_snapshot` text DEFAULT '{}' NOT NULL, `ai_completed_at` text DEFAULT '' NOT NULL, `ai_override_reason` text DEFAULT '' NOT NULL, `archived_at` text DEFAULT '' NOT NULL, `archived_by` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_qualification_reviewer_pool" (
  `id` text PRIMARY KEY NOT NULL,
  `reviewer_user_id` text NOT NULL,
  `reviewer_username` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `expertise_tags` text DEFAULT '[]' NOT NULL,
  `capacity` integer DEFAULT 3 NOT NULL,
  `notes` text DEFAULT '' NOT NULL,
  `maintained_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_qualification_workspaces" (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  username TEXT NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,username)
);

CREATE TABLE "isolation_v1_recruitment_ai_analysis_runs" (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_id` text DEFAULT '' NOT NULL,
  `analysis_type` text NOT NULL,
  `subject_type` text NOT NULL,
  `subject_id` text NOT NULL,
  `requisition_id` text DEFAULT '' NOT NULL,
  `application_id` text DEFAULT '' NOT NULL,
  `model` text NOT NULL,
  `prompt_version` text NOT NULL,
  `schema_version` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `input_snapshot` text DEFAULT '{}' NOT NULL,
  `output_snapshot` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'running' NOT NULL,
  `review_status` text DEFAULT 'pending' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `review_note` text DEFAULT '' NOT NULL,
  `supersedes_run_id` text DEFAULT '' NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `started_at` text NOT NULL,
  `completed_at` text DEFAULT '' NOT NULL,
  `updated_at` text NOT NULL
, `queued_at` text DEFAULT '' NOT NULL, `progress_phase` text DEFAULT 'queued' NOT NULL, `progress_percent` integer DEFAULT 0 NOT NULL, `heartbeat_at` text DEFAULT '' NOT NULL, `cancel_requested_at` text DEFAULT '' NOT NULL, `lease_token` text DEFAULT '' NOT NULL, `lease_expires_at` text DEFAULT '' NOT NULL, `error_code` text DEFAULT '' NOT NULL, `correlation_id` text DEFAULT '' NOT NULL, execution_scope TEXT NOT NULL DEFAULT '', account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_applications" (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_id` text DEFAULT '' NOT NULL,
  `candidate_id` text NOT NULL,
  `requisition_id` text NOT NULL,
  `current_stage` text DEFAULT 'new' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `source` text DEFAULT '' NOT NULL,
  `recruiter_username` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `deleted_at` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,candidate_id) REFERENCES "isolation_v1_recruitment_candidates"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_assignments" (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `username` text NOT NULL,
  `assignment_role` text NOT NULL,
  `is_primary` integer DEFAULT 0 NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_audit_events" (
  `id` text PRIMARY KEY NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `metadata` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_candidate_archives" (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`archive_type` text NOT NULL,
	`source_stage` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`archived_at` text NOT NULL,
	`restored_at` text DEFAULT '' NOT NULL,
	`restored_by` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,candidate_id) REFERENCES "isolation_v1_recruitment_candidates"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY(account_group_id,application_id) REFERENCES "isolation_v1_recruitment_applications"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_candidates" (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_id` text DEFAULT '' NOT NULL,
  `owner_username` text NOT NULL,
  `name` text NOT NULL,
  `email` text DEFAULT '' NOT NULL,
  `phone` text DEFAULT '' NOT NULL,
  `current_title` text DEFAULT '' NOT NULL,
  `experience_years` integer,
  `education` text DEFAULT '' NOT NULL,
  `location` text DEFAULT '' NOT NULL,
  `summary` text DEFAULT '' NOT NULL,
  `profile_payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `deleted_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_decisions" (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL,
  `decision` text NOT NULL,
  `rationale` text NOT NULL,
  `evidence_payload` text DEFAULT '{}' NOT NULL,
  `ai_run_ids` text DEFAULT '[]' NOT NULL,
  `decided_by` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,application_id) REFERENCES "isolation_v1_recruitment_applications"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_documents" (
  `id` text PRIMARY KEY NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `document_type` text DEFAULT 'attachment' NOT NULL,
  `object_key` text NOT NULL,
  `original_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size` integer NOT NULL,
  `sha256` text DEFAULT '' NOT NULL,
  `extraction_status` text DEFAULT 'pending' NOT NULL,
  `extracted_text` text DEFAULT '' NOT NULL,
  `proposed_fields` text DEFAULT '{}' NOT NULL,
  `confirmed_fields` text DEFAULT '{}' NOT NULL,
  `access_level` text DEFAULT 'restricted' NOT NULL,
  `retention_until` text DEFAULT '' NOT NULL,
  `extraction_error` text DEFAULT '' NOT NULL,
  `uploaded_by` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `deleted_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_extraction_runs" (
  `id` text PRIMARY KEY NOT NULL,
  `document_id` text NOT NULL,
  `status` text DEFAULT 'running' NOT NULL,
  `extractor` text DEFAULT 'manual' NOT NULL,
  `extractor_version` text DEFAULT 'v1' NOT NULL,
  `input_hash` text DEFAULT '' NOT NULL,
  `output_text` text DEFAULT '' NOT NULL,
  `proposed_fields` text DEFAULT '{}' NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `started_at` text NOT NULL,
  `completed_at` text DEFAULT '' NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,document_id) REFERENCES "isolation_v1_recruitment_documents"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_interview_feedback" (
  `id` text PRIMARY KEY NOT NULL,
  `interview_id` text NOT NULL,
  `reviewer_username` text NOT NULL,
  `recommendation` text DEFAULT 'hold' NOT NULL,
  `evidence_payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'submitted' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `submitted_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,interview_id) REFERENCES "isolation_v1_recruitment_interviews"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_interviews" (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL,
  `round_number` integer DEFAULT 1 NOT NULL,
  `interview_type` text DEFAULT 'structured' NOT NULL,
  `title` text NOT NULL,
  `interviewer_usernames` text DEFAULT '[]' NOT NULL,
  `duration_minutes` integer DEFAULT 60 NOT NULL,
  `scheduled_at` text DEFAULT '' NOT NULL,
  `completed_at` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'scheduled' NOT NULL,
  `rubric_snapshot` text DEFAULT '{}' NOT NULL,
  `transcript_document_id` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,application_id) REFERENCES "isolation_v1_recruitment_applications"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_job_profile_versions" (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `version` integer NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `published_by` text DEFAULT '' NOT NULL,
  `published_at` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_legacy_id_map" (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_type` text NOT NULL,
  `legacy_id` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `source_hash` text DEFAULT '' NOT NULL,
  `relationship_snapshot` text DEFAULT '{}' NOT NULL,
  `migration_run_id` text NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_library_records" (
  `id` text PRIMARY KEY NOT NULL,
  `username` text NOT NULL,
  `kind` text NOT NULL,
  `title` text NOT NULL,
  `summary` text NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `linked_job_ids` text DEFAULT '[]' NOT NULL,
  `source_submodule` text DEFAULT '' NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_mail_analyses" (
  `id` text PRIMARY KEY NOT NULL,
  `inbox_id` text NOT NULL,
  `job_id` text NOT NULL,
  `job_title` text NOT NULL,
  `analysis_payload` text DEFAULT '{}' NOT NULL,
  `model` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'succeeded' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,inbox_id) REFERENCES "isolation_v1_recruitment_mail_inbox"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_mail_connections" (
  `id` text PRIMARY KEY NOT NULL,
  `provider` text DEFAULT 'feishu' NOT NULL,
  `owner_username` text NOT NULL,
  `app_id` text NOT NULL,
  `app_secret_cipher` text NOT NULL,
  `access_token_cipher` text DEFAULT '' NOT NULL,
  `refresh_token_cipher` text DEFAULT '' NOT NULL,
  `token_expires_at` text DEFAULT '' NOT NULL,
  `mailbox_id` text DEFAULT 'me' NOT NULL,
  `folder_id` text DEFAULT 'INBOX' NOT NULL,
  `status` text DEFAULT 'configured' NOT NULL,
  `oauth_state` text DEFAULT '' NOT NULL,
  `oauth_state_expires_at` text DEFAULT '' NOT NULL,
  `last_sync_at` text DEFAULT '' NOT NULL,
  `last_error` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id), execution_scope TEXT NOT NULL DEFAULT '',
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_mail_inbox" (
  `id` text PRIMARY KEY NOT NULL,
  `connection_id` text NOT NULL,
  `provider_message_id` text NOT NULL,
  `attachment_id` text NOT NULL,
  `smtp_message_id` text DEFAULT '' NOT NULL,
  `thread_id` text DEFAULT '' NOT NULL,
  `sender_name` text DEFAULT '' NOT NULL,
  `sender_email` text DEFAULT '' NOT NULL,
  `subject` text DEFAULT '' NOT NULL,
  `received_at` text DEFAULT '' NOT NULL,
  `file_name` text NOT NULL,
  `content_type` text DEFAULT 'application/octet-stream' NOT NULL,
  `file_size` integer DEFAULT 0 NOT NULL,
  `object_key` text DEFAULT '' NOT NULL,
  `sha256` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'needs_review' NOT NULL,
  `candidate_name` text DEFAULT '' NOT NULL,
  `candidate_email` text DEFAULT '' NOT NULL,
  `candidate_phone` text DEFAULT '' NOT NULL,
  `resume_excerpt` text DEFAULT '' NOT NULL,
  `linked_job_ids` text DEFAULT '[]' NOT NULL,
  `suggested_job_ids` text DEFAULT '[]' NOT NULL,
  `duplicate_talent_ids` text DEFAULT '[]' NOT NULL,
  `talent_record_id` text DEFAULT '' NOT NULL,
  `review_note` text DEFAULT '' NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `attempt_count` integer DEFAULT 0 NOT NULL,
  `last_attempt_at` text DEFAULT '' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `reviewed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,connection_id) REFERENCES "isolation_v1_recruitment_mail_connections"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_mail_runs" (
  `id` text PRIMARY KEY NOT NULL,
  `connection_id` text NOT NULL,
  `trigger_type` text NOT NULL,
  `status` text DEFAULT 'running' NOT NULL,
  `scanned_count` integer DEFAULT 0 NOT NULL,
  `imported_count` integer DEFAULT 0 NOT NULL,
  `skipped_count` integer DEFAULT 0 NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `actor_username` text DEFAULT 'system' NOT NULL,
  `started_at` text NOT NULL,
  `finished_at` text DEFAULT '' NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,connection_id) REFERENCES "isolation_v1_recruitment_mail_connections"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_memberships" (
  `id` text PRIMARY KEY NOT NULL,
  `username` text NOT NULL,
  `role` text NOT NULL,
  `business_unit` text DEFAULT '*' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_migration_runs" (
  `id` text PRIMARY KEY NOT NULL,
  `status` text DEFAULT 'running' NOT NULL,
  `job_count_before` integer DEFAULT 0 NOT NULL,
  `talent_count_before` integer DEFAULT 0 NOT NULL,
  `link_count_before` integer DEFAULT 0 NOT NULL,
  `mail_count_before` integer DEFAULT 0 NOT NULL,
  `requisition_count_after` integer DEFAULT 0 NOT NULL,
  `candidate_count_after` integer DEFAULT 0 NOT NULL,
  `application_count_after` integer DEFAULT 0 NOT NULL,
  `analysis_count_after` integer DEFAULT 0 NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `started_by` text NOT NULL,
  `started_at` text NOT NULL,
  `finished_at` text DEFAULT '' NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_openings" (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `profile_version_id` text NOT NULL,
  `title` text NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `channels` text DEFAULT '[]' NOT NULL,
  `opened_at` text DEFAULT '' NOT NULL,
  `closed_at` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY(account_group_id,profile_version_id) REFERENCES "isolation_v1_recruitment_job_profile_versions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_participants" (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `username` text NOT NULL,
  `participant_role` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `added_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_position_requisitions" (
	`id` text PRIMARY KEY NOT NULL,
	`position_id` text NOT NULL,
	`requisition_id` text NOT NULL,
	`created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,position_id) REFERENCES "isolation_v1_recruitment_positions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY(account_group_id,requisition_id) REFERENCES "isolation_v1_recruitment_requisitions"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE "isolation_v1_recruitment_positions" (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`business_unit` text NOT NULL,
	`department` text NOT NULL,
	`authorized_headcount` integer DEFAULT 1 NOT NULL,
	`filled_headcount` integer DEFAULT 0 NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`profile_payload` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`maintained_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_recycle_items" (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`title` text NOT NULL,
	`snapshot_payload` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`deleted_by` text NOT NULL,
	`deleted_at` text NOT NULL,
	`restored_by` text DEFAULT '' NOT NULL,
	`restored_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_requisitions" (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_id` text DEFAULT '' NOT NULL,
  `title` text NOT NULL,
  `business_unit` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `headcount` integer DEFAULT 1 NOT NULL,
  `reason` text DEFAULT '' NOT NULL,
  `job_profile_payload` text DEFAULT '{}' NOT NULL,
  `hrbp_username` text DEFAULT '' NOT NULL,
  `approved_by` text DEFAULT '' NOT NULL,
  `approved_at` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL,
  `deleted_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
, `department` text DEFAULT '' NOT NULL, `business_reason` text DEFAULT '' NOT NULL, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id)
);

CREATE TABLE "isolation_v1_recruitment_stage_events" (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL,
  `from_stage` text DEFAULT '' NOT NULL,
  `to_stage` text NOT NULL,
  `reason` text DEFAULT '' NOT NULL,
  `evidence` text DEFAULT '' NOT NULL,
  `actor_username` text NOT NULL,
  `idempotency_key` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
, account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  UNIQUE(account_group_id,id),
  FOREIGN KEY(account_group_id,application_id) REFERENCES "isolation_v1_recruitment_applications"(account_group_id,id) DEFERRABLE INITIALLY IMMEDIATE
);

INSERT INTO "isolation_v1_compensation_analysis_runs_v2"("rowid","id","analysis_type","title","status","primary_file_ids","correction_file_ids","input_summary","result_payload","skill_receipt","employee_id","created_by","created_at","updated_at","center_id","center_name","department_id","department_name","account_group_id") SELECT "rowid","id","analysis_type","title","status","primary_file_ids","correction_file_ids","input_summary","result_payload","skill_receipt","employee_id","created_by","created_at","updated_at","center_id","center_name","department_id","department_name","account_group_id" FROM "compensation_analysis_runs_v2";
INSERT INTO "isolation_v1_compensation_intelligence_files"("rowid","id","kind","object_key","original_name","content_type","size","owner_username","entity_type","entity_id","created_at","account_group_id") SELECT "rowid","id","kind","object_key","original_name","content_type","size","owner_username","entity_type","entity_id","created_at","account_group_id" FROM "compensation_intelligence_files";
INSERT INTO "isolation_v1_compensation_models"("rowid","id","username","name","scope","value_base","parameters","version","effective_from","status","created_at","updated_at","project_id","account_group_id") SELECT "rowid","id","username","name","scope","value_base","parameters","version","effective_from","status","created_at","updated_at","project_id","account_group_id" FROM "compensation_models";
INSERT INTO "isolation_v1_compensation_runs"("rowid","id","model_id","username","input_snapshot","result_snapshot","created_at","account_group_id") SELECT "rowid","id","model_id","username","input_snapshot","result_snapshot","created_at","account_group_id" FROM "compensation_runs";
INSERT INTO "isolation_v1_employee_audit_events"("rowid","id","employee_id","actor_username","action","detail","before_snapshot","after_snapshot","created_at","account_group_id") SELECT "rowid","id","employee_id","actor_username","action","detail","before_snapshot","after_snapshot","created_at","account_group_id" FROM "employee_audit_events";
INSERT INTO "isolation_v1_employee_change_requests"("rowid","id","employee_id","requested_by","requestor_role","business_unit_scope","base_version","patch_payload","reason","status","reviewed_by","reviewed_at","review_note","created_at","updated_at","account_group_id") SELECT "rowid","id","employee_id","requested_by","requestor_role","business_unit_scope","base_version","patch_payload","reason","status","reviewed_by","reviewed_at","review_note","created_at","updated_at","account_group_id" FROM "employee_change_requests";
INSERT INTO "isolation_v1_employee_hrbp_scopes"("rowid","id","username","center_id","department_id","status","assigned_by","created_at","updated_at","account_group_id") SELECT "rowid","id","username","center_id","department_id","status","assigned_by","created_at","updated_at","account_group_id" FROM "employee_hrbp_scopes";
INSERT INTO "isolation_v1_employee_manager_scopes"("rowid","id","user_id","username_snapshot","center_id","department_id","status","assigned_by_user_id","assigned_by_username","created_at","updated_at","account_group_id") SELECT "rowid","id","user_id","username_snapshot","center_id","department_id","status","assigned_by_user_id","assigned_by_username","created_at","updated_at","account_group_id" FROM "employee_manager_scopes";
INSERT INTO "isolation_v1_employee_records"("rowid","id","employee_no","name","email","center_id","center_name","department_id","department_name","position","hire_date","employment_status","current_salary","salary_currency","salary_standard","current_job_grade","qualification_level","qualification_result","qualification_history_payload","qualification_materials_payload","idp_plan_payload","idp_progress","performance_history_payload","talent_review_payload","source_candidate_id","source_application_id","qualification_employee_id","version","status","deleted_at","deleted_by","created_by","created_at","updated_by","updated_at","job_level","fixed_salary","performance_salary","has_commission","account_group_id") SELECT "rowid","id","employee_no","name","email","center_id","center_name","department_id","department_name","position","hire_date","employment_status","current_salary","salary_currency","salary_standard","current_job_grade","qualification_level","qualification_result","qualification_history_payload","qualification_materials_payload","idp_plan_payload","idp_progress","performance_history_payload","talent_review_payload","source_candidate_id","source_application_id","qualification_employee_id","version","status","deleted_at","deleted_by","created_by","created_at","updated_by","updated_at","job_level","fixed_salary","performance_salary","has_commission","account_group_id" FROM "employee_records";
INSERT INTO "isolation_v1_file_storage_compensations"("rowid","id","kind","object_key","domain","record_id","reason_code","status","attempts","available_at","last_error_code","created_at","updated_at","resolved_at","account_group_id") SELECT "rowid","id","kind","object_key","domain","record_id","reason_code","status","attempts","available_at","last_error_code","created_at","updated_at","resolved_at","account_group_id" FROM "file_storage_compensations";
INSERT INTO "isolation_v1_forge_action_items"("rowid","id","created_by","assigned_to","item_type","source_type","source_id","title","detail","priority","status","due_at","snoozed_until","metadata","created_at","updated_at","project_id","deleted_at","version","workspace_id","account_group_id") SELECT "rowid","id","created_by","assigned_to","item_type","source_type","source_id","title","detail","priority","status","due_at","snoozed_until","metadata","created_at","updated_at","project_id","deleted_at","version","workspace_id","account_group_id" FROM "forge_action_items";
INSERT INTO "isolation_v1_forge_activity_events"("rowid","id","project_id","username","entity_type","entity_id","action","summary","detail","created_at","account_group_id") SELECT "rowid","id","project_id","username","entity_type","entity_id","action","summary","detail","created_at","account_group_id" FROM "forge_activity_events";
INSERT INTO "isolation_v1_forge_activity_tombstones"("rowid","activity_id","project_id","deleted_by","deleted_at","account_group_id") SELECT "rowid","activity_id","project_id","deleted_by","deleted_at","account_group_id" FROM "forge_activity_tombstones";
INSERT INTO "isolation_v1_forge_ai_apply_receipts"("rowid","id","idempotency_key","run_store","run_id","surface","status","reviewer_username","target_type","target_id","target_version_before","target_version_after","before_snapshot","planned_snapshot","after_snapshot","audit_id","correction_of_receipt_id","error_code","created_at","updated_at","account_group_id","execution_scope") SELECT "rowid","id","idempotency_key","run_store","run_id","surface","status","reviewer_username","target_type","target_id","target_version_before","target_version_after","before_snapshot","planned_snapshot","after_snapshot","audit_id","correction_of_receipt_id","error_code","created_at","updated_at","account_group_id","execution_scope" FROM "forge_ai_apply_receipts";
INSERT INTO "isolation_v1_forge_ai_run_events"("rowid","id","run_store","run_id","event_type","from_status","to_status","actor_username","payload","created_at","account_group_id") SELECT "rowid","id","run_store","run_id","event_type","from_status","to_status","actor_username","payload","created_at","account_group_id" FROM "forge_ai_run_events";
INSERT INTO "isolation_v1_forge_ai_runs"("rowid","id","username","surface","source_id","status","model","prompt_version","schema_version","input_snapshot","output_snapshot","error_code","error_message","evaluation","started_at","completed_at","duration_ms","project_id","source_path","queued_at","progress_phase","progress_percent","heartbeat_at","cancel_requested_at","review_status","reviewed_by","review_note","retry_of_run_id","lease_token","lease_expires_at","error_detail","updated_at","account_group_id","execution_scope") SELECT "rowid","id","username","surface","source_id","status","model","prompt_version","schema_version","input_snapshot","output_snapshot","error_code","error_message","evaluation","started_at","completed_at","duration_ms","project_id","source_path","queued_at","progress_phase","progress_percent","heartbeat_at","cancel_requested_at","review_status","reviewed_by","review_note","retry_of_run_id","lease_token","lease_expires_at","error_detail","updated_at","account_group_id","execution_scope" FROM "forge_ai_runs";
INSERT INTO "isolation_v1_forge_approval_decision_claims"("rowid","approval_id","decision","result_id","result_metadata","decided_by","decided_at","created_at","updated_at","account_group_id") SELECT "rowid","approval_id","decision","result_id","result_metadata","decided_by","decided_at","created_at","updated_at","account_group_id" FROM "forge_approval_decision_claims";
INSERT INTO "isolation_v1_forge_approvals"("rowid","id","requester_username","approver_username","entity_type","entity_id","title","status","snapshot_before","snapshot_after","evidence","comment","due_at","decided_at","created_at","updated_at","project_id","source_path","account_group_id") SELECT "rowid","id","requester_username","approver_username","entity_type","entity_id","title","status","snapshot_before","snapshot_after","evidence","comment","due_at","decided_at","created_at","updated_at","project_id","source_path","account_group_id" FROM "forge_approvals";
INSERT INTO "isolation_v1_forge_automation_rules"("rowid","id","owner_username","project_id","name","trigger_type","action_type","action_config","requires_confirmation","status","created_at","updated_at","account_group_id") SELECT "rowid","id","owner_username","project_id","name","trigger_type","action_type","action_config","requires_confirmation","status","created_at","updated_at","account_group_id" FROM "forge_automation_rules";
INSERT INTO "isolation_v1_forge_automation_runs"("rowid","id","rule_id","project_id","triggered_by","trigger_event_id","status","input_snapshot","output_snapshot","reviewed_by","reviewed_at","created_at","updated_at","account_group_id") SELECT "rowid","id","rule_id","project_id","triggered_by","trigger_event_id","status","input_snapshot","output_snapshot","reviewed_by","reviewed_at","created_at","updated_at","account_group_id" FROM "forge_automation_runs";
INSERT INTO "isolation_v1_forge_continuity_sessions"("rowid","account_group_id","username","surface","payload","summary","updated_at") SELECT "rowid","account_group_id","username","surface","payload","summary","updated_at" FROM "forge_continuity_sessions";
INSERT INTO "isolation_v1_forge_cycle_occurrence_keys"("rowid","id","cycle_id","occurrence_key","action_id","created_at","account_group_id") SELECT "rowid","id","cycle_id","occurrence_key","action_id","created_at","account_group_id" FROM "forge_cycle_occurrence_keys";
INSERT INTO "isolation_v1_forge_cycles"("rowid","id","owner_username","project_id","title","recurrence","next_run_at","stop_at","carry_incomplete","reminder_days","status","payload","created_at","updated_at","account_group_id") SELECT "rowid","id","owner_username","project_id","title","recurrence","next_run_at","stop_at","carry_incomplete","reminder_days","status","payload","created_at","updated_at","account_group_id" FROM "forge_cycles";
INSERT INTO "isolation_v1_forge_entity_revisions"("rowid","id","entity_type","entity_id","version","snapshot","change_note","created_by","created_at","account_group_id") SELECT "rowid","id","entity_type","entity_id","version","snapshot","change_note","created_by","created_at","account_group_id" FROM "forge_entity_revisions";
INSERT INTO "isolation_v1_forge_event_deliveries"("rowid","event_id","consumer","status","attempts","available_at","last_error","processed_at","updated_at","account_group_id") SELECT "rowid","event_id","consumer","status","attempts","available_at","last_error","processed_at","updated_at","account_group_id" FROM "forge_event_deliveries";
INSERT INTO "isolation_v1_forge_event_outbox"("rowid","id","event_id","project_id","event_type","entity_type","entity_id","payload","status","attempts","available_at","processed_at","created_at","account_group_id") SELECT "rowid","id","event_id","project_id","event_type","entity_type","entity_id","payload","status","attempts","available_at","processed_at","created_at","account_group_id" FROM "forge_event_outbox";
INSERT INTO "isolation_v1_forge_files"("rowid","id","owner_username","object_key","original_name","content_type","size","sensitivity","visibility","source_module","source_id","project_id","tags","extraction_status","extracted_text","review_due","retention_until","created_at","updated_at","account_group_id") SELECT "rowid","id","owner_username","object_key","original_name","content_type","size","sensitivity","visibility","source_module","source_id","project_id","tags","extraction_status","extracted_text","review_due","retention_until","created_at","updated_at","account_group_id" FROM "forge_files";
INSERT INTO "isolation_v1_forge_import_batches"("rowid","id","username","destination","file_id","mapping","preview","validation_summary","status","error_report","created_at","confirmed_at","target_id","account_group_id") SELECT "rowid","id","username","destination","file_id","mapping","preview","validation_summary","status","error_report","created_at","confirmed_at","target_id","account_group_id" FROM "forge_import_batches";
INSERT INTO "isolation_v1_forge_import_idempotency"("rowid","id","actor_id","idempotency_key","request_digest","result_id","created_at","updated_at","account_group_id") SELECT "rowid","id","actor_id","idempotency_key","request_digest","result_id","created_at","updated_at","account_group_id" FROM "forge_import_idempotency";
INSERT INTO "isolation_v1_forge_messages"("rowid","id","sender_username","recipient_username","content","created_at","read_at","sender_deleted","recipient_deleted","message_type","reference_id","metadata","account_group_id") SELECT "rowid","id","sender_username","recipient_username","content","created_at","read_at","sender_deleted","recipient_deleted","message_type","reference_id","metadata","account_group_id" FROM "forge_messages";
INSERT INTO "isolation_v1_forge_organization_options"("rowid","id","kind","label","center_id","department_id","status","sort_order","created_by","created_at","updated_at","account_group_id") SELECT "rowid","id","kind","label","center_id","department_id","status","sort_order","created_by","created_at","updated_at","account_group_id" FROM "forge_organization_options";
INSERT INTO "isolation_v1_forge_performance_metrics"("rowid","id","username","route","metric","value","rating","navigation_type","created_at","account_group_id") SELECT "rowid","id","username","route","metric","value","rating","navigation_type","created_at","account_group_id" FROM "forge_performance_metrics";
INSERT INTO "isolation_v1_forge_projects"("rowid","id","name","business_unit","owner","classification","primary_route","updated_at","payload","account_group_id") SELECT "rowid","id","name","business_unit","owner","classification","primary_route","updated_at","payload","account_group_id" FROM "forge_projects";
INSERT INTO "isolation_v1_forge_purge_jobs"("rowid","id","requested_by","requester_role","entity_type","entity_id","title","payload","status","phase","total_steps","completed_steps","attempts","available_at","error_message","created_at","updated_at","completed_at","account_group_id") SELECT "rowid","id","requested_by","requester_role","entity_type","entity_id","title","payload","status","phase","total_steps","completed_steps","attempts","available_at","error_message","created_at","updated_at","completed_at","account_group_id" FROM "forge_purge_jobs";
INSERT INTO "isolation_v1_forge_relations"("rowid","id","project_id","from_type","from_id","relation_type","to_type","to_id","label","created_by","created_at","account_group_id") SELECT "rowid","id","project_id","from_type","from_id","relation_type","to_type","to_id","label","created_by","created_at","account_group_id" FROM "forge_relations";
INSERT INTO "isolation_v1_forge_runtime_state"("rowid","account_group_id","key","value","updated_at") SELECT "rowid","account_group_id","key","value","updated_at" FROM "forge_runtime_state";
INSERT INTO "isolation_v1_forge_saved_views"("rowid","id","username","name","scope","query","shared","created_at","updated_at","account_group_id") SELECT "rowid","id","username","name","scope","query","shared","created_at","updated_at","account_group_id" FROM "forge_saved_views";
INSERT INTO "isolation_v1_forge_search_documents"("rowid","doc_key","entity_type","entity_id","title","body","subtitle","href","owner_username","visibility","project_id","audience","updated_at","account_group_id") SELECT "rowid","doc_key","entity_type","entity_id","title","body","subtitle","href","owner_username","visibility","project_id","audience","updated_at","account_group_id" FROM "forge_search_documents";
INSERT INTO "isolation_v1_forge_templates"("rowid","id","owner_username","name","template_type","description","scope","version","status","payload","created_at","updated_at","account_group_id") SELECT "rowid","id","owner_username","name","template_type","description","scope","version","status","payload","created_at","updated_at","account_group_id" FROM "forge_templates";
INSERT INTO "isolation_v1_forge_user_summaries"("rowid","account_group_id","workspace_id","username","pending_count","unread_count","message_unread_count","approval_count","risk_count","due_today_count","projection_role","projection_version","is_stale","updated_at") SELECT "rowid","account_group_id","workspace_id","username","pending_count","unread_count","message_unread_count","approval_count","risk_count","due_today_count","projection_role","projection_version","is_stale","updated_at" FROM "forge_user_summaries";
INSERT INTO "isolation_v1_forge_workspace_members"("rowid","account_group_id","workspace_id","username","workspace_role","status","created_at","updated_at") SELECT "rowid","account_group_id","workspace_id","username","workspace_role","status","created_at","updated_at" FROM "forge_workspace_members";
INSERT INTO "isolation_v1_forge_workspaces"("rowid","account_group_id","id","name","status","created_by","created_at","updated_at") SELECT "rowid","account_group_id","id","name","status","created_by","created_at","updated_at" FROM "forge_workspaces";
INSERT INTO "isolation_v1_job_grade_frameworks"("rowid","id","name","source_file_ids","bands_payload","model_payload","status","version","created_by","created_at","updated_at","sequence_type","account_group_id") SELECT "rowid","id","name","source_file_ids","bands_payload","model_payload","status","version","created_by","created_at","updated_at","sequence_type","account_group_id" FROM "job_grade_frameworks";
INSERT INTO "isolation_v1_knowledge_candidates"("rowid","id","source_name","source_object_key","source_type","source_size","source_locations","submitted_by","kind","title","domain","summary","reuse_rule","boundary","evidence_grade","visibility","review_due","source_anchor","tags","status","extraction_mode","created_at","reviewed_at","reviewer","review_note","library_scope","account_group_id") SELECT "rowid","id","source_name","source_object_key","source_type","source_size","source_locations","submitted_by","kind","title","domain","summary","reuse_rule","boundary","evidence_grade","visibility","review_due","source_anchor","tags","status","extraction_mode","created_at","reviewed_at","reviewer","review_note","library_scope","account_group_id" FROM "knowledge_candidates";
INSERT INTO "isolation_v1_knowledge_comments"("rowid","id","knowledge_id","username","display_name","content","status","created_at","updated_at","account_group_id") SELECT "rowid","id","knowledge_id","username","display_name","content","status","created_at","updated_at","account_group_id" FROM "knowledge_comments";
INSERT INTO "isolation_v1_knowledge_item_tombstones"("rowid","id","deleted_by","deleted_at","account_group_id") SELECT "rowid","id","deleted_by","deleted_at","account_group_id" FROM "knowledge_item_tombstones";
INSERT INTO "isolation_v1_knowledge_items"("rowid","id","pack_id","kind","title","domain","summary","reuse_rule","boundary","evidence_grade","visibility","status","review_due","source_ref","tags","seed_version","updated_at","owner_username","account_group_id") SELECT "rowid","id","pack_id","kind","title","domain","summary","reuse_rule","boundary","evidence_grade","visibility","status","review_due","source_ref","tags","seed_version","updated_at","owner_username","account_group_id" FROM "knowledge_items";
INSERT INTO "isolation_v1_knowledge_revisions"("rowid","id","knowledge_id","version","snapshot","change_note","created_by","created_at","account_group_id") SELECT "rowid","id","knowledge_id","version","snapshot","change_note","created_by","created_at","account_group_id" FROM "knowledge_revisions";
INSERT INTO "isolation_v1_knowledge_usage_events"("rowid","id","username","role","surface","phase","route","project_id","knowledge_ids","created_at","account_group_id") SELECT "rowid","id","username","role","surface","phase","route","project_id","knowledge_ids","created_at","account_group_id" FROM "knowledge_usage_events";
INSERT INTO "isolation_v1_mascot_conversation_turns"("rowid","id","owner_user_id","user_text","assistant_text","created_at","account_group_id") SELECT "rowid","id","owner_user_id","user_text","assistant_text","created_at","account_group_id" FROM "mascot_conversation_turns";
INSERT INTO "isolation_v1_mascot_user_language_profiles"("rowid","owner_user_id","profile_json","updated_at","account_group_id") SELECT "rowid","owner_user_id","profile_json","updated_at","account_group_id" FROM "mascot_user_language_profiles";
INSERT INTO "isolation_v1_message_attachments"("rowid","id","object_key","original_name","content_type","size","uploaded_by","created_at","account_group_id") SELECT "rowid","id","object_key","original_name","content_type","size","uploaded_by","created_at","account_group_id" FROM "message_attachments";
INSERT INTO "isolation_v1_project_deliverables"("rowid","id","project_id","task_id","uploader_username","note","source_name","source_object_key","source_type","source_size","extracted_text","visibility","version","ai_status","ai_review","created_at","updated_at","acceptance_status","acceptance_note","decided_by","decided_at","account_group_id") SELECT "rowid","id","project_id","task_id","uploader_username","note","source_name","source_object_key","source_type","source_size","extracted_text","visibility","version","ai_status","ai_review","created_at","updated_at","acceptance_status","acceptance_note","decided_by","decided_at","account_group_id" FROM "project_deliverables";
INSERT INTO "isolation_v1_project_feedback"("rowid","id","project_id","project_name","username","adoption","change_summary","outcome","outcome_signal","knowledge_ids","created_at","account_group_id") SELECT "rowid","id","project_id","project_name","username","adoption","change_summary","outcome","outcome_signal","knowledge_ids","created_at","account_group_id" FROM "project_feedback";
INSERT INTO "isolation_v1_project_hubs"("rowid","id","username","name","source","status","payload","created_at","updated_at","deleted_at","version","workspace_id","account_group_id") SELECT "rowid","id","username","name","source","status","payload","created_at","updated_at","deleted_at","version","workspace_id","account_group_id" FROM "project_hubs";
INSERT INTO "isolation_v1_project_members"("rowid","project_id","username","project_role","status","invited_by","created_at","updated_at","account_group_id") SELECT "rowid","project_id","username","project_role","status","invited_by","created_at","updated_at","account_group_id" FROM "project_members";
INSERT INTO "isolation_v1_project_notifications"("rowid","id","project_id","recipient_username","actor_username","notification_type","title","message","deliverable_id","read_at","created_at","account_group_id") SELECT "rowid","id","project_id","recipient_username","actor_username","notification_type","title","message","deliverable_id","read_at","created_at","account_group_id" FROM "project_notifications";
INSERT INTO "isolation_v1_qualification_material_uploads"("rowid","id","account_group_id","object_key","owner_username","entity_type","entity_id","original_name","content_type","expected_size","upload_id","status","created_at","updated_at") SELECT "rowid","id","account_group_id","object_key","owner_username","entity_type","entity_id","original_name","content_type","expected_size","upload_id","status","created_at","updated_at" FROM "qualification_material_uploads";
INSERT INTO "isolation_v1_qualification_review_assignments"("rowid","id","case_id","reviewer_user_id","reviewer_username","status","due_at","review_payload","recommendation","overall_comment","version","submitted_at","assigned_by","created_at","updated_at","account_group_id") SELECT "rowid","id","case_id","reviewer_user_id","reviewer_username","status","due_at","review_payload","recommendation","overall_comment","version","submitted_at","assigned_by","created_at","updated_at","account_group_id" FROM "qualification_review_assignments";
INSERT INTO "isolation_v1_qualification_review_audit_events"("rowid","id","case_id","actor_user_id","actor_username","action","detail","created_at","account_group_id") SELECT "rowid","id","case_id","actor_user_id","actor_username","action","detail","created_at","account_group_id" FROM "qualification_review_audit_events";
INSERT INTO "isolation_v1_qualification_review_cases"("rowid","id","qualification_employee_id","employee_record_id","employee_name","center_id","center_name","department_id","department_name","position","standard_id","standard_version","target_level","employee_snapshot","standard_snapshot","status","hrbp_user_id","hrbp_username","recommendation","synthesis_note","feedback_note","recommended_at","version","created_by","created_at","updated_at","final_decision","decision_note","decided_by","decided_at","ai_run_key","ai_pre_review_snapshot","ai_completed_at","ai_override_reason","archived_at","archived_by","account_group_id") SELECT "rowid","id","qualification_employee_id","employee_record_id","employee_name","center_id","center_name","department_id","department_name","position","standard_id","standard_version","target_level","employee_snapshot","standard_snapshot","status","hrbp_user_id","hrbp_username","recommendation","synthesis_note","feedback_note","recommended_at","version","created_by","created_at","updated_at","final_decision","decision_note","decided_by","decided_at","ai_run_key","ai_pre_review_snapshot","ai_completed_at","ai_override_reason","archived_at","archived_by","account_group_id" FROM "qualification_review_cases";
INSERT INTO "isolation_v1_qualification_reviewer_pool"("rowid","id","reviewer_user_id","reviewer_username","status","expertise_tags","capacity","notes","maintained_by","created_at","updated_at","account_group_id") SELECT "rowid","id","reviewer_user_id","reviewer_username","status","expertise_tags","capacity","notes","maintained_by","created_at","updated_at","account_group_id" FROM "qualification_reviewer_pool";
INSERT INTO "isolation_v1_qualification_workspaces"("rowid","account_group_id","username","payload","version","updated_at") SELECT "rowid","account_group_id","username","payload","version","updated_at" FROM "qualification_workspaces";
INSERT INTO "isolation_v1_recruitment_ai_analysis_runs"("rowid","id","legacy_id","analysis_type","subject_type","subject_id","requisition_id","application_id","model","prompt_version","schema_version","version","input_snapshot","output_snapshot","status","review_status","reviewed_by","review_note","supersedes_run_id","error_message","created_by","started_at","completed_at","updated_at","queued_at","progress_phase","progress_percent","heartbeat_at","cancel_requested_at","lease_token","lease_expires_at","error_code","correlation_id","execution_scope","account_group_id") SELECT "rowid","id","legacy_id","analysis_type","subject_type","subject_id","requisition_id","application_id","model","prompt_version","schema_version","version","input_snapshot","output_snapshot","status","review_status","reviewed_by","review_note","supersedes_run_id","error_message","created_by","started_at","completed_at","updated_at","queued_at","progress_phase","progress_percent","heartbeat_at","cancel_requested_at","lease_token","lease_expires_at","error_code","correlation_id","execution_scope","account_group_id" FROM "recruitment_ai_analysis_runs";
INSERT INTO "isolation_v1_recruitment_applications"("rowid","id","legacy_id","candidate_id","requisition_id","current_stage","status","source","recruiter_username","version","deleted_at","created_by","created_at","updated_at","account_group_id") SELECT "rowid","id","legacy_id","candidate_id","requisition_id","current_stage","status","source","recruiter_username","version","deleted_at","created_by","created_at","updated_at","account_group_id" FROM "recruitment_applications";
INSERT INTO "isolation_v1_recruitment_assignments"("rowid","id","requisition_id","username","assignment_role","is_primary","assigned_by","created_at","updated_at","account_group_id") SELECT "rowid","id","requisition_id","username","assignment_role","is_primary","assigned_by","created_at","updated_at","account_group_id" FROM "recruitment_assignments";
INSERT INTO "isolation_v1_recruitment_audit_events"("rowid","id","actor_username","action","entity_type","entity_id","before_snapshot","after_snapshot","metadata","created_at","account_group_id") SELECT "rowid","id","actor_username","action","entity_type","entity_id","before_snapshot","after_snapshot","metadata","created_at","account_group_id" FROM "recruitment_audit_events";
INSERT INTO "isolation_v1_recruitment_candidate_archives"("rowid","id","application_id","candidate_id","archive_type","source_stage","status","reason","archived_at","restored_at","restored_by","created_at","updated_at","account_group_id") SELECT "rowid","id","application_id","candidate_id","archive_type","source_stage","status","reason","archived_at","restored_at","restored_by","created_at","updated_at","account_group_id" FROM "recruitment_candidate_archives";
INSERT INTO "isolation_v1_recruitment_candidates"("rowid","id","legacy_id","owner_username","name","email","phone","current_title","experience_years","education","location","summary","profile_payload","status","version","deleted_at","created_at","updated_at","account_group_id") SELECT "rowid","id","legacy_id","owner_username","name","email","phone","current_title","experience_years","education","location","summary","profile_payload","status","version","deleted_at","created_at","updated_at","account_group_id" FROM "recruitment_candidates";
INSERT INTO "isolation_v1_recruitment_decisions"("rowid","id","application_id","decision","rationale","evidence_payload","ai_run_ids","decided_by","version","created_at","updated_at","account_group_id") SELECT "rowid","id","application_id","decision","rationale","evidence_payload","ai_run_ids","decided_by","version","created_at","updated_at","account_group_id" FROM "recruitment_decisions";
INSERT INTO "isolation_v1_recruitment_documents"("rowid","id","entity_type","entity_id","document_type","object_key","original_name","content_type","size","sha256","extraction_status","extracted_text","proposed_fields","confirmed_fields","access_level","retention_until","extraction_error","uploaded_by","version","deleted_at","created_at","updated_at","account_group_id") SELECT "rowid","id","entity_type","entity_id","document_type","object_key","original_name","content_type","size","sha256","extraction_status","extracted_text","proposed_fields","confirmed_fields","access_level","retention_until","extraction_error","uploaded_by","version","deleted_at","created_at","updated_at","account_group_id" FROM "recruitment_documents";
INSERT INTO "isolation_v1_recruitment_extraction_runs"("rowid","id","document_id","status","extractor","extractor_version","input_hash","output_text","proposed_fields","error_message","created_by","started_at","completed_at","account_group_id") SELECT "rowid","id","document_id","status","extractor","extractor_version","input_hash","output_text","proposed_fields","error_message","created_by","started_at","completed_at","account_group_id" FROM "recruitment_extraction_runs";
INSERT INTO "isolation_v1_recruitment_interview_feedback"("rowid","id","interview_id","reviewer_username","recommendation","evidence_payload","status","version","submitted_at","updated_at","account_group_id") SELECT "rowid","id","interview_id","reviewer_username","recommendation","evidence_payload","status","version","submitted_at","updated_at","account_group_id" FROM "recruitment_interview_feedback";
INSERT INTO "isolation_v1_recruitment_interviews"("rowid","id","application_id","round_number","interview_type","title","interviewer_usernames","duration_minutes","scheduled_at","completed_at","status","rubric_snapshot","transcript_document_id","created_by","version","created_at","updated_at","account_group_id") SELECT "rowid","id","application_id","round_number","interview_type","title","interviewer_usernames","duration_minutes","scheduled_at","completed_at","status","rubric_snapshot","transcript_document_id","created_by","version","created_at","updated_at","account_group_id" FROM "recruitment_interviews";
INSERT INTO "isolation_v1_recruitment_job_profile_versions"("rowid","id","requisition_id","version","payload","status","published_by","published_at","created_by","created_at","account_group_id") SELECT "rowid","id","requisition_id","version","payload","status","published_by","published_at","created_by","created_at","account_group_id" FROM "recruitment_job_profile_versions";
INSERT INTO "isolation_v1_recruitment_legacy_id_map"("rowid","id","legacy_type","legacy_id","target_type","target_id","source_hash","relationship_snapshot","migration_run_id","created_at","account_group_id") SELECT "rowid","id","legacy_type","legacy_id","target_type","target_id","source_hash","relationship_snapshot","migration_run_id","created_at","account_group_id" FROM "recruitment_legacy_id_map";
INSERT INTO "isolation_v1_recruitment_library_records"("rowid","id","username","kind","title","summary","status","linked_job_ids","source_submodule","payload","created_at","updated_at","account_group_id") SELECT "rowid","id","username","kind","title","summary","status","linked_job_ids","source_submodule","payload","created_at","updated_at","account_group_id" FROM "recruitment_library_records";
INSERT INTO "isolation_v1_recruitment_mail_analyses"("rowid","id","inbox_id","job_id","job_title","analysis_payload","model","status","created_by","created_at","updated_at","account_group_id") SELECT "rowid","id","inbox_id","job_id","job_title","analysis_payload","model","status","created_by","created_at","updated_at","account_group_id" FROM "recruitment_mail_analyses";
INSERT INTO "isolation_v1_recruitment_mail_connections"("rowid","id","provider","owner_username","app_id","app_secret_cipher","access_token_cipher","refresh_token_cipher","token_expires_at","mailbox_id","folder_id","status","oauth_state","oauth_state_expires_at","last_sync_at","last_error","created_at","updated_at","account_group_id","execution_scope") SELECT "rowid","id","provider","owner_username","app_id","app_secret_cipher","access_token_cipher","refresh_token_cipher","token_expires_at","mailbox_id","folder_id","status","oauth_state","oauth_state_expires_at","last_sync_at","last_error","created_at","updated_at","account_group_id","execution_scope" FROM "recruitment_mail_connections";
INSERT INTO "isolation_v1_recruitment_mail_inbox"("rowid","id","connection_id","provider_message_id","attachment_id","smtp_message_id","thread_id","sender_name","sender_email","subject","received_at","file_name","content_type","file_size","object_key","sha256","status","candidate_name","candidate_email","candidate_phone","resume_excerpt","linked_job_ids","suggested_job_ids","duplicate_talent_ids","talent_record_id","review_note","error_message","attempt_count","last_attempt_at","reviewed_by","reviewed_at","created_at","updated_at","account_group_id") SELECT "rowid","id","connection_id","provider_message_id","attachment_id","smtp_message_id","thread_id","sender_name","sender_email","subject","received_at","file_name","content_type","file_size","object_key","sha256","status","candidate_name","candidate_email","candidate_phone","resume_excerpt","linked_job_ids","suggested_job_ids","duplicate_talent_ids","talent_record_id","review_note","error_message","attempt_count","last_attempt_at","reviewed_by","reviewed_at","created_at","updated_at","account_group_id" FROM "recruitment_mail_inbox";
INSERT INTO "isolation_v1_recruitment_mail_runs"("rowid","id","connection_id","trigger_type","status","scanned_count","imported_count","skipped_count","error_message","actor_username","started_at","finished_at","account_group_id") SELECT "rowid","id","connection_id","trigger_type","status","scanned_count","imported_count","skipped_count","error_message","actor_username","started_at","finished_at","account_group_id" FROM "recruitment_mail_runs";
INSERT INTO "isolation_v1_recruitment_memberships"("rowid","id","username","role","business_unit","status","assigned_by","created_at","updated_at","account_group_id") SELECT "rowid","id","username","role","business_unit","status","assigned_by","created_at","updated_at","account_group_id" FROM "recruitment_memberships";
INSERT INTO "isolation_v1_recruitment_migration_runs"("rowid","id","status","job_count_before","talent_count_before","link_count_before","mail_count_before","requisition_count_after","candidate_count_after","application_count_after","analysis_count_after","error_message","started_by","started_at","finished_at","account_group_id") SELECT "rowid","id","status","job_count_before","talent_count_before","link_count_before","mail_count_before","requisition_count_after","candidate_count_after","application_count_after","analysis_count_after","error_message","started_by","started_at","finished_at","account_group_id" FROM "recruitment_migration_runs";
INSERT INTO "isolation_v1_recruitment_openings"("rowid","id","requisition_id","profile_version_id","title","status","channels","opened_at","closed_at","created_by","version","created_at","updated_at","account_group_id") SELECT "rowid","id","requisition_id","profile_version_id","title","status","channels","opened_at","closed_at","created_by","version","created_at","updated_at","account_group_id" FROM "recruitment_openings";
INSERT INTO "isolation_v1_recruitment_participants"("rowid","id","requisition_id","username","participant_role","status","added_by","created_at","updated_at","account_group_id") SELECT "rowid","id","requisition_id","username","participant_role","status","added_by","created_at","updated_at","account_group_id" FROM "recruitment_participants";
INSERT INTO "isolation_v1_recruitment_position_requisitions"("rowid","id","position_id","requisition_id","created_at","account_group_id") SELECT "rowid","id","position_id","requisition_id","created_at","account_group_id" FROM "recruitment_position_requisitions";
INSERT INTO "isolation_v1_recruitment_positions"("rowid","id","title","business_unit","department","authorized_headcount","filled_headcount","summary","profile_payload","status","maintained_by","version","deleted_at","created_at","updated_at","account_group_id") SELECT "rowid","id","title","business_unit","department","authorized_headcount","filled_headcount","summary","profile_payload","status","maintained_by","version","deleted_at","created_at","updated_at","account_group_id" FROM "recruitment_positions";
INSERT INTO "isolation_v1_recruitment_recycle_items"("rowid","id","entity_type","entity_id","title","snapshot_payload","status","deleted_by","deleted_at","restored_by","restored_at","created_at","updated_at","account_group_id") SELECT "rowid","id","entity_type","entity_id","title","snapshot_payload","status","deleted_by","deleted_at","restored_by","restored_at","created_at","updated_at","account_group_id" FROM "recruitment_recycle_items";
INSERT INTO "isolation_v1_recruitment_requisitions"("rowid","id","legacy_id","title","business_unit","status","headcount","reason","job_profile_payload","hrbp_username","approved_by","approved_at","version","created_by","deleted_at","created_at","updated_at","department","business_reason","account_group_id") SELECT "rowid","id","legacy_id","title","business_unit","status","headcount","reason","job_profile_payload","hrbp_username","approved_by","approved_at","version","created_by","deleted_at","created_at","updated_at","department","business_reason","account_group_id" FROM "recruitment_requisitions";
INSERT INTO "isolation_v1_recruitment_stage_events"("rowid","id","application_id","from_stage","to_stage","reason","evidence","actor_username","idempotency_key","created_at","account_group_id") SELECT "rowid","id","application_id","from_stage","to_stage","reason","evidence","actor_username","idempotency_key","created_at","account_group_id" FROM "recruitment_stage_events";

DROP TABLE "compensation_analysis_runs_v2";
ALTER TABLE "isolation_v1_compensation_analysis_runs_v2" RENAME TO "compensation_analysis_runs_v2";
DROP TABLE "compensation_intelligence_files";
ALTER TABLE "isolation_v1_compensation_intelligence_files" RENAME TO "compensation_intelligence_files";
DROP TABLE "compensation_models";
ALTER TABLE "isolation_v1_compensation_models" RENAME TO "compensation_models";
DROP TABLE "compensation_runs";
ALTER TABLE "isolation_v1_compensation_runs" RENAME TO "compensation_runs";
DROP TABLE "employee_audit_events";
ALTER TABLE "isolation_v1_employee_audit_events" RENAME TO "employee_audit_events";
DROP TABLE "employee_change_requests";
ALTER TABLE "isolation_v1_employee_change_requests" RENAME TO "employee_change_requests";
DROP TABLE "employee_hrbp_scopes";
ALTER TABLE "isolation_v1_employee_hrbp_scopes" RENAME TO "employee_hrbp_scopes";
DROP TABLE "employee_manager_scopes";
ALTER TABLE "isolation_v1_employee_manager_scopes" RENAME TO "employee_manager_scopes";
DROP TABLE "employee_records";
ALTER TABLE "isolation_v1_employee_records" RENAME TO "employee_records";
DROP TABLE "file_storage_compensations";
ALTER TABLE "isolation_v1_file_storage_compensations" RENAME TO "file_storage_compensations";
DROP TABLE "forge_action_items";
ALTER TABLE "isolation_v1_forge_action_items" RENAME TO "forge_action_items";
DROP TABLE "forge_activity_events";
ALTER TABLE "isolation_v1_forge_activity_events" RENAME TO "forge_activity_events";
DROP TABLE "forge_activity_tombstones";
ALTER TABLE "isolation_v1_forge_activity_tombstones" RENAME TO "forge_activity_tombstones";
DROP TABLE "forge_ai_apply_receipts";
ALTER TABLE "isolation_v1_forge_ai_apply_receipts" RENAME TO "forge_ai_apply_receipts";
DROP TABLE "forge_ai_run_events";
ALTER TABLE "isolation_v1_forge_ai_run_events" RENAME TO "forge_ai_run_events";
DROP TABLE "forge_ai_runs";
ALTER TABLE "isolation_v1_forge_ai_runs" RENAME TO "forge_ai_runs";
DROP TABLE "forge_approval_decision_claims";
ALTER TABLE "isolation_v1_forge_approval_decision_claims" RENAME TO "forge_approval_decision_claims";
DROP TABLE "forge_approvals";
ALTER TABLE "isolation_v1_forge_approvals" RENAME TO "forge_approvals";
DROP TABLE "forge_automation_rules";
ALTER TABLE "isolation_v1_forge_automation_rules" RENAME TO "forge_automation_rules";
DROP TABLE "forge_automation_runs";
ALTER TABLE "isolation_v1_forge_automation_runs" RENAME TO "forge_automation_runs";
DROP TABLE "forge_continuity_sessions";
ALTER TABLE "isolation_v1_forge_continuity_sessions" RENAME TO "forge_continuity_sessions";
DROP TABLE "forge_cycle_occurrence_keys";
ALTER TABLE "isolation_v1_forge_cycle_occurrence_keys" RENAME TO "forge_cycle_occurrence_keys";
DROP TABLE "forge_cycles";
ALTER TABLE "isolation_v1_forge_cycles" RENAME TO "forge_cycles";
DROP TABLE "forge_entity_revisions";
ALTER TABLE "isolation_v1_forge_entity_revisions" RENAME TO "forge_entity_revisions";
DROP TABLE "forge_event_deliveries";
ALTER TABLE "isolation_v1_forge_event_deliveries" RENAME TO "forge_event_deliveries";
DROP TABLE "forge_event_outbox";
ALTER TABLE "isolation_v1_forge_event_outbox" RENAME TO "forge_event_outbox";
DROP TABLE "forge_files";
ALTER TABLE "isolation_v1_forge_files" RENAME TO "forge_files";
DROP TABLE "forge_import_batches";
ALTER TABLE "isolation_v1_forge_import_batches" RENAME TO "forge_import_batches";
DROP TABLE "forge_import_idempotency";
ALTER TABLE "isolation_v1_forge_import_idempotency" RENAME TO "forge_import_idempotency";
DROP TABLE "forge_messages";
ALTER TABLE "isolation_v1_forge_messages" RENAME TO "forge_messages";
DROP TABLE "forge_organization_options";
ALTER TABLE "isolation_v1_forge_organization_options" RENAME TO "forge_organization_options";
DROP TABLE "forge_performance_metrics";
ALTER TABLE "isolation_v1_forge_performance_metrics" RENAME TO "forge_performance_metrics";
DROP TABLE "forge_projects";
ALTER TABLE "isolation_v1_forge_projects" RENAME TO "forge_projects";
DROP TABLE "forge_purge_jobs";
ALTER TABLE "isolation_v1_forge_purge_jobs" RENAME TO "forge_purge_jobs";
DROP TABLE "forge_relations";
ALTER TABLE "isolation_v1_forge_relations" RENAME TO "forge_relations";
DROP TABLE "forge_runtime_state";
ALTER TABLE "isolation_v1_forge_runtime_state" RENAME TO "forge_runtime_state";
DROP TABLE "forge_saved_views";
ALTER TABLE "isolation_v1_forge_saved_views" RENAME TO "forge_saved_views";
DROP TABLE "forge_search_documents";
ALTER TABLE "isolation_v1_forge_search_documents" RENAME TO "forge_search_documents";
DROP TABLE "forge_templates";
ALTER TABLE "isolation_v1_forge_templates" RENAME TO "forge_templates";
DROP TABLE "forge_user_summaries";
ALTER TABLE "isolation_v1_forge_user_summaries" RENAME TO "forge_user_summaries";
DROP TABLE "forge_workspace_members";
ALTER TABLE "isolation_v1_forge_workspace_members" RENAME TO "forge_workspace_members";
DROP TABLE "forge_workspaces";
ALTER TABLE "isolation_v1_forge_workspaces" RENAME TO "forge_workspaces";
DROP TABLE "job_grade_frameworks";
ALTER TABLE "isolation_v1_job_grade_frameworks" RENAME TO "job_grade_frameworks";
DROP TABLE "knowledge_candidates";
ALTER TABLE "isolation_v1_knowledge_candidates" RENAME TO "knowledge_candidates";
DROP TABLE "knowledge_comments";
ALTER TABLE "isolation_v1_knowledge_comments" RENAME TO "knowledge_comments";
DROP TABLE "knowledge_item_tombstones";
ALTER TABLE "isolation_v1_knowledge_item_tombstones" RENAME TO "knowledge_item_tombstones";
DROP TABLE "knowledge_items";
ALTER TABLE "isolation_v1_knowledge_items" RENAME TO "knowledge_items";
DROP TABLE "knowledge_revisions";
ALTER TABLE "isolation_v1_knowledge_revisions" RENAME TO "knowledge_revisions";
DROP TABLE "knowledge_usage_events";
ALTER TABLE "isolation_v1_knowledge_usage_events" RENAME TO "knowledge_usage_events";
DROP TABLE "mascot_conversation_turns";
ALTER TABLE "isolation_v1_mascot_conversation_turns" RENAME TO "mascot_conversation_turns";
DROP TABLE "mascot_user_language_profiles";
ALTER TABLE "isolation_v1_mascot_user_language_profiles" RENAME TO "mascot_user_language_profiles";
DROP TABLE "message_attachments";
ALTER TABLE "isolation_v1_message_attachments" RENAME TO "message_attachments";
DROP TABLE "project_deliverables";
ALTER TABLE "isolation_v1_project_deliverables" RENAME TO "project_deliverables";
DROP TABLE "project_feedback";
ALTER TABLE "isolation_v1_project_feedback" RENAME TO "project_feedback";
DROP TABLE "project_hubs";
ALTER TABLE "isolation_v1_project_hubs" RENAME TO "project_hubs";
DROP TABLE "project_members";
ALTER TABLE "isolation_v1_project_members" RENAME TO "project_members";
DROP TABLE "project_notifications";
ALTER TABLE "isolation_v1_project_notifications" RENAME TO "project_notifications";
DROP TABLE "qualification_material_uploads";
ALTER TABLE "isolation_v1_qualification_material_uploads" RENAME TO "qualification_material_uploads";
DROP TABLE "qualification_review_assignments";
ALTER TABLE "isolation_v1_qualification_review_assignments" RENAME TO "qualification_review_assignments";
DROP TABLE "qualification_review_audit_events";
ALTER TABLE "isolation_v1_qualification_review_audit_events" RENAME TO "qualification_review_audit_events";
DROP TABLE "qualification_review_cases";
ALTER TABLE "isolation_v1_qualification_review_cases" RENAME TO "qualification_review_cases";
DROP TABLE "qualification_reviewer_pool";
ALTER TABLE "isolation_v1_qualification_reviewer_pool" RENAME TO "qualification_reviewer_pool";
DROP TABLE "qualification_workspaces";
ALTER TABLE "isolation_v1_qualification_workspaces" RENAME TO "qualification_workspaces";
DROP TABLE "recruitment_ai_analysis_runs";
ALTER TABLE "isolation_v1_recruitment_ai_analysis_runs" RENAME TO "recruitment_ai_analysis_runs";
DROP TABLE "recruitment_applications";
ALTER TABLE "isolation_v1_recruitment_applications" RENAME TO "recruitment_applications";
DROP TABLE "recruitment_assignments";
ALTER TABLE "isolation_v1_recruitment_assignments" RENAME TO "recruitment_assignments";
DROP TABLE "recruitment_audit_events";
ALTER TABLE "isolation_v1_recruitment_audit_events" RENAME TO "recruitment_audit_events";
DROP TABLE "recruitment_candidate_archives";
ALTER TABLE "isolation_v1_recruitment_candidate_archives" RENAME TO "recruitment_candidate_archives";
DROP TABLE "recruitment_candidates";
ALTER TABLE "isolation_v1_recruitment_candidates" RENAME TO "recruitment_candidates";
DROP TABLE "recruitment_decisions";
ALTER TABLE "isolation_v1_recruitment_decisions" RENAME TO "recruitment_decisions";
DROP TABLE "recruitment_documents";
ALTER TABLE "isolation_v1_recruitment_documents" RENAME TO "recruitment_documents";
DROP TABLE "recruitment_extraction_runs";
ALTER TABLE "isolation_v1_recruitment_extraction_runs" RENAME TO "recruitment_extraction_runs";
DROP TABLE "recruitment_interview_feedback";
ALTER TABLE "isolation_v1_recruitment_interview_feedback" RENAME TO "recruitment_interview_feedback";
DROP TABLE "recruitment_interviews";
ALTER TABLE "isolation_v1_recruitment_interviews" RENAME TO "recruitment_interviews";
DROP TABLE "recruitment_job_profile_versions";
ALTER TABLE "isolation_v1_recruitment_job_profile_versions" RENAME TO "recruitment_job_profile_versions";
DROP TABLE "recruitment_legacy_id_map";
ALTER TABLE "isolation_v1_recruitment_legacy_id_map" RENAME TO "recruitment_legacy_id_map";
DROP TABLE "recruitment_library_records";
ALTER TABLE "isolation_v1_recruitment_library_records" RENAME TO "recruitment_library_records";
DROP TABLE "recruitment_mail_analyses";
ALTER TABLE "isolation_v1_recruitment_mail_analyses" RENAME TO "recruitment_mail_analyses";
DROP TABLE "recruitment_mail_connections";
ALTER TABLE "isolation_v1_recruitment_mail_connections" RENAME TO "recruitment_mail_connections";
DROP TABLE "recruitment_mail_inbox";
ALTER TABLE "isolation_v1_recruitment_mail_inbox" RENAME TO "recruitment_mail_inbox";
DROP TABLE "recruitment_mail_runs";
ALTER TABLE "isolation_v1_recruitment_mail_runs" RENAME TO "recruitment_mail_runs";
DROP TABLE "recruitment_memberships";
ALTER TABLE "isolation_v1_recruitment_memberships" RENAME TO "recruitment_memberships";
DROP TABLE "recruitment_migration_runs";
ALTER TABLE "isolation_v1_recruitment_migration_runs" RENAME TO "recruitment_migration_runs";
DROP TABLE "recruitment_openings";
ALTER TABLE "isolation_v1_recruitment_openings" RENAME TO "recruitment_openings";
DROP TABLE "recruitment_participants";
ALTER TABLE "isolation_v1_recruitment_participants" RENAME TO "recruitment_participants";
DROP TABLE "recruitment_position_requisitions";
ALTER TABLE "isolation_v1_recruitment_position_requisitions" RENAME TO "recruitment_position_requisitions";
DROP TABLE "recruitment_positions";
ALTER TABLE "isolation_v1_recruitment_positions" RENAME TO "recruitment_positions";
DROP TABLE "recruitment_recycle_items";
ALTER TABLE "isolation_v1_recruitment_recycle_items" RENAME TO "recruitment_recycle_items";
DROP TABLE "recruitment_requisitions";
ALTER TABLE "isolation_v1_recruitment_requisitions" RENAME TO "recruitment_requisitions";
DROP TABLE "recruitment_stage_events";
ALTER TABLE "isolation_v1_recruitment_stage_events" RENAME TO "recruitment_stage_events";

CREATE INDEX compensation_analysis_runs_v2_account_group_idx ON compensation_analysis_runs_v2(account_group_id);
CREATE INDEX `compensation_analysis_runs_v2_employee_idx` ON `compensation_analysis_runs_v2` (`employee_id`,`created_at`);
CREATE INDEX `compensation_analysis_runs_v2_org_idx` ON `compensation_analysis_runs_v2` (`analysis_type`,`center_id`,`department_id`,`created_at`);
CREATE INDEX `compensation_analysis_runs_v2_owner_idx` ON `compensation_analysis_runs_v2` (`created_by`,`analysis_type`,`created_at`);
CREATE INDEX compensation_intelligence_files_account_group_idx ON compensation_intelligence_files(account_group_id);
CREATE INDEX `compensation_intelligence_files_entity_idx` ON `compensation_intelligence_files` (`entity_type`,`entity_id`,`created_at`);
CREATE INDEX `compensation_intelligence_files_owner_idx` ON `compensation_intelligence_files` (`owner_username`,`kind`,`created_at`);
CREATE INDEX compensation_models_account_group_idx ON compensation_models(account_group_id);
CREATE INDEX `compensation_models_project_idx` ON `compensation_models` (`project_id`,`updated_at`);
CREATE INDEX compensation_models_user_idx ON compensation_models (username, updated_at);
CREATE INDEX compensation_runs_account_group_idx ON compensation_runs(account_group_id);
CREATE INDEX compensation_runs_model_idx ON compensation_runs (model_id, created_at);
CREATE INDEX employee_audit_events_account_group_idx ON employee_audit_events(account_group_id);
CREATE INDEX `employee_audit_events_employee_idx` ON `employee_audit_events` (`employee_id`,`created_at`);
CREATE INDEX employee_change_requests_account_group_idx ON employee_change_requests(account_group_id);
CREATE INDEX `employee_change_requests_employee_idx` ON `employee_change_requests` (`employee_id`,`status`,`created_at`);
CREATE INDEX `employee_change_requests_status_idx` ON `employee_change_requests` (`status`,`created_at`);
CREATE INDEX `employee_hrbp_scope_org_idx` ON `employee_hrbp_scopes` (`center_id`,`department_id`,`status`);
CREATE UNIQUE INDEX `employee_hrbp_scope_unique_idx` ON `employee_hrbp_scopes` (account_group_id,`username`,`center_id`,`department_id`);
CREATE INDEX `employee_hrbp_scope_user_idx` ON `employee_hrbp_scopes` (`username`,`status`,`department_id`);
CREATE INDEX employee_hrbp_scopes_account_group_idx ON employee_hrbp_scopes(account_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS employee_hrbp_scopes_tenant_business_key_idx ON employee_hrbp_scopes(account_group_id,username,center_id,department_id);
CREATE INDEX `employee_manager_scope_org_idx` ON `employee_manager_scopes` (`center_id`,`department_id`,`status`);
CREATE UNIQUE INDEX `employee_manager_scope_unique_idx` ON `employee_manager_scopes` (account_group_id,`user_id`,`center_id`,`department_id`);
CREATE INDEX `employee_manager_scope_user_idx` ON `employee_manager_scopes` (`user_id`,`status`,`department_id`);
CREATE INDEX employee_manager_scopes_account_group_idx ON employee_manager_scopes(account_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS employee_manager_scopes_tenant_business_key_idx ON employee_manager_scopes(account_group_id,user_id,center_id,department_id);
CREATE INDEX employee_records_account_group_idx ON employee_records(account_group_id);
CREATE UNIQUE INDEX employee_records_application_idx ON employee_records(account_group_id,source_application_id) WHERE source_application_id<>'';
CREATE UNIQUE INDEX employee_records_candidate_idx ON employee_records(account_group_id,source_candidate_id) WHERE source_candidate_id<>'';
CREATE UNIQUE INDEX employee_records_employee_no_idx ON employee_records(account_group_id,employee_no) WHERE employee_no<>'';
CREATE INDEX `employee_records_grade_idx` ON `employee_records` (`current_job_grade`,`qualification_level`,`status`);
CREATE INDEX `employee_records_level_idx` ON `employee_records` (`job_level`,`status`);
CREATE INDEX `employee_records_org_idx` ON `employee_records` (`status`,`center_name`,`department_name`,`name`);
CREATE UNIQUE INDEX employee_records_qualification_idx ON employee_records(account_group_id,qualification_employee_id) WHERE qualification_employee_id<>'';
CREATE INDEX file_storage_compensations_account_group_idx ON file_storage_compensations(account_group_id);
CREATE INDEX `file_storage_compensations_pending_idx`
ON `file_storage_compensations` (`status`, `available_at`, `updated_at`);
CREATE INDEX forge_action_items_account_group_idx ON forge_action_items(account_group_id);
CREATE INDEX forge_action_items_assignee_idx ON forge_action_items (assigned_to, status, due_at);
CREATE INDEX forge_action_items_creator_idx ON forge_action_items (created_by, created_at);
CREATE INDEX `forge_action_items_project_idx` ON `forge_action_items` (`project_id`,`status`,`due_at`);
CREATE INDEX `forge_action_items_source_idx`
ON `forge_action_items` (`source_type`, `source_id`, `status`);
CREATE INDEX `forge_action_items_updated_idx`
ON `forge_action_items` (`deleted_at`,`updated_at`);
CREATE INDEX `forge_action_items_workspace_idx` ON `forge_action_items` (`workspace_id`,`deleted_at`,`updated_at`);
CREATE INDEX forge_activity_events_account_group_idx ON forge_activity_events(account_group_id);
CREATE INDEX forge_activity_project_idx ON forge_activity_events (project_id, created_at);
CREATE INDEX forge_activity_tombstones_account_group_idx ON forge_activity_tombstones(account_group_id);
CREATE INDEX `forge_activity_tombstones_project_idx`
ON `forge_activity_tombstones` (`project_id`, `deleted_at`);
CREATE UNIQUE INDEX IF NOT EXISTS forge_activity_tombstones_tenant_business_key_idx ON forge_activity_tombstones(account_group_id,activity_id);
CREATE INDEX forge_ai_apply_receipts_account_group_idx ON forge_ai_apply_receipts(account_group_id);
CREATE UNIQUE INDEX forge_ai_apply_receipts_idempotency_idx
  ON forge_ai_apply_receipts(account_group_id,idempotency_key);
CREATE INDEX `forge_ai_apply_receipts_run_idx`
  ON `forge_ai_apply_receipts` (`run_store`, `run_id`);
CREATE INDEX `forge_ai_apply_receipts_target_idx`
  ON `forge_ai_apply_receipts` (`target_type`, `target_id`, `created_at`);
CREATE INDEX forge_ai_run_events_account_group_idx ON forge_ai_run_events(account_group_id);
CREATE INDEX `forge_ai_run_events_run_idx`
  ON `forge_ai_run_events` (`run_store`, `run_id`, `created_at`);
CREATE INDEX forge_ai_runs_account_group_idx ON forge_ai_runs(account_group_id);
CREATE INDEX forge_ai_runs_user_idx ON forge_ai_runs (username, started_at);
CREATE INDEX forge_approval_decision_claims_account_group_idx ON forge_approval_decision_claims(account_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_approval_decision_claims_tenant_business_key_idx ON forge_approval_decision_claims(account_group_id,approval_id);
CREATE INDEX forge_approvals_account_group_idx ON forge_approvals(account_group_id);
CREATE INDEX forge_approvals_approver_idx ON forge_approvals (approver_username, status, created_at);
CREATE INDEX `forge_approvals_project_idx` ON `forge_approvals` (`project_id`,`status`,`created_at`);
CREATE INDEX forge_automation_rules_account_group_idx ON forge_automation_rules(account_group_id);
CREATE INDEX `forge_automation_rules_project_idx`
ON `forge_automation_rules` (`project_id`, `status`, `trigger_type`);
CREATE INDEX forge_automation_runs_account_group_idx ON forge_automation_runs(account_group_id);
CREATE UNIQUE INDEX forge_automation_runs_group_event_idx ON forge_automation_runs(account_group_id,rule_id,trigger_event_id);
CREATE INDEX `forge_automation_runs_project_idx`
ON `forge_automation_runs` (`project_id`, `status`, `created_at`);
CREATE INDEX forge_continuity_sessions_account_group_idx ON forge_continuity_sessions(account_group_id);
CREATE INDEX `forge_cycle_occurrence_action_idx` ON `forge_cycle_occurrence_keys` (`action_id`);
CREATE UNIQUE INDEX `forge_cycle_occurrence_cycle_key_idx` ON `forge_cycle_occurrence_keys` (account_group_id,`cycle_id`,`occurrence_key`);
CREATE INDEX forge_cycle_occurrence_keys_account_group_idx ON forge_cycle_occurrence_keys(account_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_cycle_occurrence_keys_tenant_business_key_idx ON forge_cycle_occurrence_keys(account_group_id,cycle_id,occurrence_key);
CREATE INDEX forge_cycles_account_group_idx ON forge_cycles(account_group_id);
CREATE INDEX `forge_cycles_project_idx`
ON `forge_cycles` (`project_id`, `updated_at`);
CREATE INDEX forge_cycles_user_next_idx ON forge_cycles (owner_username, status, next_run_at);
CREATE INDEX forge_entity_revisions_account_group_idx ON forge_entity_revisions(account_group_id);
CREATE INDEX forge_entity_revisions_entity_idx ON forge_entity_revisions (entity_type, entity_id, version);
CREATE INDEX forge_event_deliveries_account_group_idx ON forge_event_deliveries(account_group_id);
CREATE INDEX `forge_event_deliveries_status_idx` ON `forge_event_deliveries` (`status`,`available_at`);
CREATE UNIQUE INDEX IF NOT EXISTS forge_event_deliveries_tenant_business_key_idx ON forge_event_deliveries(account_group_id,event_id,consumer);
CREATE INDEX forge_event_outbox_account_group_idx ON forge_event_outbox(account_group_id);
CREATE UNIQUE INDEX `forge_event_outbox_event_idx`
ON `forge_event_outbox` (account_group_id,`event_id`);
CREATE INDEX `forge_event_outbox_status_idx`
ON `forge_event_outbox` (`status`,`available_at`);
CREATE UNIQUE INDEX IF NOT EXISTS forge_event_outbox_tenant_business_key_idx ON forge_event_outbox(account_group_id,event_id);
CREATE INDEX forge_files_account_group_idx ON forge_files(account_group_id);
CREATE INDEX forge_files_owner_idx ON forge_files (owner_username, updated_at);
CREATE INDEX forge_files_project_idx ON forge_files (project_id, updated_at);
CREATE INDEX forge_import_batches_account_group_idx ON forge_import_batches(account_group_id);
CREATE INDEX forge_import_batches_user_idx ON forge_import_batches (username, created_at);
CREATE INDEX forge_import_idempotency_account_group_idx ON forge_import_idempotency(account_group_id);
CREATE UNIQUE INDEX forge_import_idempotency_group_actor_key_idx ON forge_import_idempotency(account_group_id,actor_id,idempotency_key);
CREATE INDEX `forge_import_idempotency_result_idx` ON `forge_import_idempotency` (`result_id`);
CREATE INDEX forge_messages_account_group_idx ON forge_messages(account_group_id);
CREATE INDEX `forge_messages_conversation_idx` ON `forge_messages` (`sender_username`,`recipient_username`,`created_at`);
CREATE INDEX `forge_messages_recipient_idx` ON `forge_messages` (`recipient_username`,`read_at`,`created_at`);
CREATE INDEX `forge_organization_option_lookup_idx` ON `forge_organization_options` (`kind`,`status`,`center_id`,`department_id`,`sort_order`,`label`);
CREATE UNIQUE INDEX forge_organization_option_scope_idx ON forge_organization_options(account_group_id,kind,label,center_id,department_id);
CREATE INDEX forge_organization_options_account_group_idx ON forge_organization_options(account_group_id);
CREATE INDEX forge_performance_metrics_account_group_idx ON forge_performance_metrics(account_group_id);
CREATE INDEX `forge_performance_metrics_route_idx` ON `forge_performance_metrics` (`route`,`metric`,`created_at`);
CREATE INDEX forge_projects_account_group_idx ON forge_projects(account_group_id);
CREATE INDEX `forge_projects_updated_at_idx` ON `forge_projects` (`updated_at`);
CREATE INDEX forge_purge_jobs_account_group_idx ON forge_purge_jobs(account_group_id);
CREATE INDEX `forge_purge_jobs_status_idx` ON `forge_purge_jobs` (`status`,`available_at`);
CREATE UNIQUE INDEX `forge_purge_jobs_target_idx` ON `forge_purge_jobs` (account_group_id,`entity_type`,`entity_id`);
CREATE UNIQUE INDEX IF NOT EXISTS forge_purge_jobs_tenant_business_key_idx ON forge_purge_jobs(account_group_id,entity_type,entity_id);
CREATE INDEX forge_relations_account_group_idx ON forge_relations(account_group_id);
CREATE INDEX forge_relations_project_idx ON forge_relations (project_id, created_at);
CREATE INDEX forge_runtime_state_account_group_idx ON forge_runtime_state(account_group_id);
CREATE INDEX forge_saved_views_account_group_idx ON forge_saved_views(account_group_id);
CREATE INDEX forge_saved_views_user_idx ON forge_saved_views (username, updated_at);
CREATE INDEX `forge_search_documents_access_idx` ON `forge_search_documents` (`visibility`,`owner_username`,`project_id`,`updated_at`);
CREATE INDEX forge_search_documents_account_group_idx ON forge_search_documents(account_group_id);
CREATE INDEX `forge_search_documents_entity_idx` ON `forge_search_documents` (`entity_type`,`entity_id`);
CREATE UNIQUE INDEX IF NOT EXISTS forge_search_documents_tenant_business_key_idx ON forge_search_documents(account_group_id,doc_key);
CREATE INDEX forge_templates_account_group_idx ON forge_templates(account_group_id);
CREATE INDEX forge_templates_scope_idx ON forge_templates (scope, template_type, updated_at);
CREATE INDEX forge_user_summaries_account_group_idx ON forge_user_summaries(account_group_id);
CREATE INDEX forge_user_summaries_stale_idx ON forge_user_summaries(account_group_id,is_stale,updated_at);
CREATE INDEX forge_workspace_members_account_group_idx ON forge_workspace_members(account_group_id);
CREATE INDEX forge_workspace_members_user_idx ON forge_workspace_members(account_group_id,username,status,updated_at);
CREATE INDEX forge_workspaces_account_group_idx ON forge_workspaces(account_group_id);
CREATE INDEX job_grade_frameworks_account_group_idx ON job_grade_frameworks(account_group_id);
CREATE INDEX `job_grade_frameworks_sequence_status_idx`
  ON `job_grade_frameworks` (`sequence_type`,`status`,`version`,`updated_at`);
CREATE INDEX `job_grade_frameworks_status_idx` ON `job_grade_frameworks` (`status`,`updated_at`);
CREATE INDEX knowledge_candidates_account_group_idx ON knowledge_candidates(account_group_id);
CREATE INDEX `knowledge_candidates_status_idx` ON `knowledge_candidates` (`status`,`created_at`);
CREATE INDEX `knowledge_candidates_submitter_idx` ON `knowledge_candidates` (`submitted_by`,`created_at`);
CREATE INDEX knowledge_comments_account_group_idx ON knowledge_comments(account_group_id);
CREATE INDEX `knowledge_comments_item_idx`
ON `knowledge_comments` (`knowledge_id`, `status`, `created_at`);
CREATE INDEX `knowledge_comments_username_idx`
ON `knowledge_comments` (`username`, `created_at`);
CREATE INDEX knowledge_item_tombstones_account_group_idx ON knowledge_item_tombstones(account_group_id);
CREATE INDEX knowledge_items_account_group_idx ON knowledge_items(account_group_id);
CREATE INDEX `knowledge_items_kind_idx` ON `knowledge_items` (`kind`,`status`,`visibility`);
CREATE INDEX knowledge_revisions_account_group_idx ON knowledge_revisions(account_group_id);
CREATE INDEX knowledge_revisions_item_idx ON knowledge_revisions (knowledge_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_revisions_tenant_business_key_idx ON knowledge_revisions(account_group_id,knowledge_id,version);
CREATE INDEX `knowledge_usage_created_at_idx` ON `knowledge_usage_events` (`created_at`);
CREATE INDEX knowledge_usage_events_account_group_idx ON knowledge_usage_events(account_group_id);
CREATE INDEX `knowledge_usage_username_idx` ON `knowledge_usage_events` (`username`,`created_at`);
CREATE INDEX mascot_conversation_turns_account_group_idx ON mascot_conversation_turns(account_group_id);
CREATE INDEX `mascot_conversation_turns_owner_created_idx`
ON `mascot_conversation_turns` (`owner_user_id`,`created_at`);
CREATE INDEX mascot_user_language_profiles_account_group_idx ON mascot_user_language_profiles(account_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS mascot_user_language_profiles_tenant_business_key_idx ON mascot_user_language_profiles(account_group_id,owner_user_id);
CREATE INDEX message_attachments_account_group_idx ON message_attachments(account_group_id);
CREATE INDEX project_deliverables_account_group_idx ON project_deliverables(account_group_id);
CREATE INDEX `project_deliverables_project_idx`
  ON `project_deliverables` (`project_id`,`task_id`,`created_at`);
CREATE INDEX project_feedback_account_group_idx ON project_feedback(account_group_id);
CREATE INDEX `project_feedback_created_at_idx` ON `project_feedback` (`created_at`);
CREATE INDEX `project_feedback_project_idx` ON `project_feedback` (`project_id`,`created_at`);
CREATE INDEX project_hubs_account_group_idx ON project_hubs(account_group_id);
CREATE INDEX `project_hubs_deleted_idx`
ON `project_hubs` (`deleted_at`,`updated_at`);
CREATE INDEX `project_hubs_status_idx` ON `project_hubs` (`username`,`status`);
CREATE INDEX `project_hubs_username_idx` ON `project_hubs` (`username`,`updated_at`);
CREATE INDEX `project_hubs_workspace_idx` ON `project_hubs` (`workspace_id`,`deleted_at`,`updated_at`);
CREATE INDEX project_members_account_group_idx ON project_members(account_group_id);
CREATE INDEX `project_members_username_idx`
ON `project_members` (`username`, `status`, `updated_at`);
CREATE UNIQUE INDEX IF NOT EXISTS project_members_tenant_business_key_idx ON project_members(account_group_id,project_id,username);
CREATE INDEX project_notifications_account_group_idx ON project_notifications(account_group_id);
CREATE INDEX `project_notifications_project_idx`
ON `project_notifications` (`project_id`, `recipient_username`, `created_at`);
CREATE INDEX `project_notifications_recipient_idx`
ON `project_notifications` (`recipient_username`, `read_at`, `created_at`);
CREATE INDEX qualification_material_uploads_account_group_idx
  ON qualification_material_uploads(account_group_id,owner_username,status);
CREATE INDEX qualification_review_assignments_account_group_idx ON qualification_review_assignments(account_group_id);
CREATE INDEX `qualification_review_assignments_case_idx` ON `qualification_review_assignments` (`case_id`,`status`,`updated_at`);
CREATE UNIQUE INDEX `qualification_review_assignments_case_reviewer_idx` ON `qualification_review_assignments` (account_group_id,`case_id`,`reviewer_user_id`);
CREATE INDEX `qualification_review_assignments_reviewer_idx` ON `qualification_review_assignments` (`reviewer_user_id`,`status`,`updated_at`);
CREATE UNIQUE INDEX IF NOT EXISTS qualification_review_assignments_tenant_business_key_idx ON qualification_review_assignments(account_group_id,case_id,reviewer_user_id);
CREATE INDEX `qualification_review_audit_case_idx` ON `qualification_review_audit_events` (`case_id`,`created_at`);
CREATE INDEX qualification_review_audit_events_account_group_idx ON qualification_review_audit_events(account_group_id);
CREATE INDEX qualification_review_cases_account_group_idx ON qualification_review_cases(account_group_id);
CREATE INDEX `qualification_review_cases_ai_status_idx`
  ON `qualification_review_cases` (`status`,`ai_completed_at`,`updated_at`);
CREATE INDEX `qualification_review_cases_decision_idx`
  ON `qualification_review_cases` (`center_id`,`department_id`,`status`,`decided_at`);
CREATE INDEX `qualification_review_cases_employee_idx` ON `qualification_review_cases` (`employee_record_id`,`created_at`);
CREATE INDEX `qualification_review_cases_hrbp_idx` ON `qualification_review_cases` (`hrbp_user_id`,`status`,`updated_at`);
CREATE INDEX `qualification_review_cases_org_idx` ON `qualification_review_cases` (`center_id`,`department_id`,`status`,`updated_at`);
CREATE INDEX qualification_reviewer_pool_account_group_idx ON qualification_reviewer_pool(account_group_id);
CREATE INDEX `qualification_reviewer_pool_status_idx` ON `qualification_reviewer_pool` (`status`,`updated_at`);
CREATE UNIQUE INDEX `qualification_reviewer_pool_user_idx` ON `qualification_reviewer_pool` (account_group_id,`reviewer_user_id`);
CREATE UNIQUE INDEX IF NOT EXISTS qualification_reviewer_pool_tenant_business_key_idx ON qualification_reviewer_pool(account_group_id,reviewer_user_id);
CREATE INDEX recruitment_ai_analysis_runs_account_group_idx ON recruitment_ai_analysis_runs(account_group_id);
CREATE UNIQUE INDEX recruitment_ai_legacy_idx ON recruitment_ai_analysis_runs(account_group_id,legacy_id) WHERE legacy_id <> '';
CREATE INDEX `recruitment_ai_queue_idx`
ON `recruitment_ai_analysis_runs` (`status`, `queued_at`);
CREATE INDEX `recruitment_ai_subject_idx` ON `recruitment_ai_analysis_runs` (`subject_type`,`subject_id`,`started_at`);
CREATE UNIQUE INDEX recruitment_ai_version_idx ON recruitment_ai_analysis_runs(account_group_id,analysis_type,subject_type,subject_id,version);
CREATE UNIQUE INDEX recruitment_application_legacy_idx ON recruitment_applications(account_group_id,legacy_id) WHERE legacy_id <> '';
CREATE UNIQUE INDEX recruitment_application_pair_idx ON recruitment_applications(account_group_id,candidate_id,requisition_id) WHERE deleted_at = '';
CREATE INDEX `recruitment_application_pipeline_idx` ON `recruitment_applications` (`requisition_id`,`current_stage`,`updated_at`);
CREATE INDEX recruitment_applications_account_group_idx ON recruitment_applications(account_group_id);
CREATE UNIQUE INDEX recruitment_assignment_unique_idx ON recruitment_assignments(account_group_id,requisition_id,username,assignment_role);
CREATE INDEX `recruitment_assignment_user_idx` ON `recruitment_assignments` (`username`,`assignment_role`,`updated_at`);
CREATE INDEX recruitment_assignments_account_group_idx ON recruitment_assignments(account_group_id);
CREATE INDEX `recruitment_audit_actor_idx` ON `recruitment_audit_events` (`actor_username`,`created_at`);
CREATE INDEX `recruitment_audit_entity_idx` ON `recruitment_audit_events` (`entity_type`,`entity_id`,`created_at`);
CREATE INDEX recruitment_audit_events_account_group_idx ON recruitment_audit_events(account_group_id);
CREATE INDEX `recruitment_candidate_archive_active_idx` ON `recruitment_candidate_archives` (`application_id`,`archive_type`,`status`);
CREATE INDEX `recruitment_candidate_archive_candidate_idx` ON `recruitment_candidate_archives` (`candidate_id`,`archive_type`,`status`,`archived_at`);
CREATE INDEX recruitment_candidate_archives_account_group_idx ON recruitment_candidate_archives(account_group_id);
CREATE INDEX `recruitment_candidate_contact_idx` ON `recruitment_candidates` (`email`,`phone`,`updated_at`);
CREATE UNIQUE INDEX recruitment_candidate_legacy_idx ON recruitment_candidates(account_group_id,legacy_id) WHERE legacy_id <> '';
CREATE INDEX recruitment_candidates_account_group_idx ON recruitment_candidates(account_group_id);
CREATE INDEX `recruitment_decision_application_idx` ON `recruitment_decisions` (`application_id`,`created_at`);
CREATE UNIQUE INDEX recruitment_decision_version_idx ON recruitment_decisions(account_group_id,application_id,version);
CREATE INDEX recruitment_decisions_account_group_idx ON recruitment_decisions(account_group_id);
CREATE INDEX `recruitment_document_entity_idx` ON `recruitment_documents` (`entity_type`,`entity_id`,`deleted_at`,`updated_at`);
CREATE INDEX `recruitment_document_hash_idx` ON `recruitment_documents` (`sha256`);
CREATE INDEX recruitment_documents_account_group_idx ON recruitment_documents(account_group_id);
CREATE INDEX `recruitment_extraction_document_idx` ON `recruitment_extraction_runs` (`document_id`,`started_at`);
CREATE INDEX recruitment_extraction_runs_account_group_idx ON recruitment_extraction_runs(account_group_id);
CREATE INDEX `recruitment_feedback_interview_idx` ON `recruitment_interview_feedback` (`interview_id`,`submitted_at`);
CREATE UNIQUE INDEX recruitment_feedback_version_idx ON recruitment_interview_feedback(account_group_id,interview_id,reviewer_username,version);
CREATE INDEX recruitment_interview_feedback_account_group_idx ON recruitment_interview_feedback(account_group_id);
CREATE INDEX `recruitment_interview_application_idx` ON `recruitment_interviews` (`application_id`,`round_number`,`scheduled_at`);
CREATE INDEX recruitment_interviews_account_group_idx ON recruitment_interviews(account_group_id);
CREATE INDEX `recruitment_job_profile_status_idx` ON `recruitment_job_profile_versions` (`requisition_id`,`status`,`created_at`);
CREATE UNIQUE INDEX recruitment_job_profile_version_idx ON recruitment_job_profile_versions(account_group_id,requisition_id,version);
CREATE INDEX recruitment_job_profile_versions_account_group_idx ON recruitment_job_profile_versions(account_group_id);
CREATE INDEX recruitment_legacy_id_map_account_group_idx ON recruitment_legacy_id_map(account_group_id);
CREATE INDEX `recruitment_legacy_map_target_idx` ON `recruitment_legacy_id_map` (`target_type`,`target_id`);
CREATE UNIQUE INDEX recruitment_legacy_map_unique_idx ON recruitment_legacy_id_map(account_group_id,legacy_type,legacy_id,target_type);
CREATE INDEX recruitment_library_records_account_group_idx ON recruitment_library_records(account_group_id);
CREATE INDEX `recruitment_library_username_kind_idx`
ON `recruitment_library_records` (`username`,`kind`,`updated_at`);
CREATE INDEX recruitment_mail_analyses_account_group_idx ON recruitment_mail_analyses(account_group_id);
CREATE INDEX `recruitment_mail_analysis_inbox_idx` ON `recruitment_mail_analyses` (`inbox_id`,`created_at`);
CREATE INDEX `recruitment_mail_connection_owner_idx` ON `recruitment_mail_connections` (`owner_username`,`updated_at`);
CREATE INDEX `recruitment_mail_connection_state_idx` ON `recruitment_mail_connections` (`oauth_state`);
CREATE UNIQUE INDEX recruitment_mail_connection_tenant_id_idx ON recruitment_mail_connections(account_group_id,id);
CREATE UNIQUE INDEX recruitment_mail_connection_tenant_owner_idx ON recruitment_mail_connections(account_group_id,owner_username COLLATE NOCASE);
CREATE INDEX recruitment_mail_connections_account_group_idx ON recruitment_mail_connections(account_group_id);
CREATE INDEX recruitment_mail_inbox_account_group_idx ON recruitment_mail_inbox(account_group_id);
CREATE INDEX `recruitment_mail_inbox_hash_idx` ON `recruitment_mail_inbox` (`sha256`);
CREATE UNIQUE INDEX recruitment_mail_inbox_source_idx ON recruitment_mail_inbox(account_group_id,connection_id,provider_message_id,attachment_id);
CREATE INDEX `recruitment_mail_inbox_status_idx` ON `recruitment_mail_inbox` (`connection_id`,`status`,`received_at`);
CREATE INDEX recruitment_mail_runs_account_group_idx ON recruitment_mail_runs(account_group_id);
CREATE INDEX `recruitment_mail_runs_connection_idx` ON `recruitment_mail_runs` (`connection_id`,`started_at`);
CREATE INDEX `recruitment_membership_scope_idx` ON `recruitment_memberships` (`business_unit`,`role`,`status`);
CREATE UNIQUE INDEX recruitment_membership_unique_idx ON recruitment_memberships(account_group_id,username,role,business_unit);
CREATE INDEX recruitment_memberships_account_group_idx ON recruitment_memberships(account_group_id);
CREATE INDEX `recruitment_migration_run_status_idx` ON `recruitment_migration_runs` (`status`,`started_at`);
CREATE INDEX recruitment_migration_runs_account_group_idx ON recruitment_migration_runs(account_group_id);
CREATE INDEX `recruitment_opening_requisition_idx` ON `recruitment_openings` (`requisition_id`,`status`,`updated_at`);
CREATE INDEX recruitment_openings_account_group_idx ON recruitment_openings(account_group_id);
CREATE UNIQUE INDEX recruitment_participant_unique_idx ON recruitment_participants(account_group_id,requisition_id,username,participant_role);
CREATE INDEX recruitment_participants_account_group_idx ON recruitment_participants(account_group_id);
CREATE INDEX `recruitment_position_requisition_position_idx` ON `recruitment_position_requisitions` (`position_id`,`requisition_id`);
CREATE UNIQUE INDEX recruitment_position_requisition_unique_idx ON recruitment_position_requisitions(account_group_id,requisition_id);
CREATE INDEX recruitment_position_requisitions_account_group_idx ON recruitment_position_requisitions(account_group_id);
CREATE INDEX `recruitment_position_scope_idx` ON `recruitment_positions` (`business_unit`,`department`,`status`,`updated_at`);
CREATE INDEX recruitment_positions_account_group_idx ON recruitment_positions(account_group_id);
CREATE UNIQUE INDEX recruitment_recycle_active_entity_idx ON recruitment_recycle_items(account_group_id,entity_type,entity_id) WHERE status = 'active';
CREATE INDEX recruitment_recycle_items_account_group_idx ON recruitment_recycle_items(account_group_id);
CREATE INDEX `recruitment_recycle_status_idx` ON `recruitment_recycle_items` (`status`,`deleted_at`);
CREATE UNIQUE INDEX recruitment_requisition_legacy_idx ON recruitment_requisitions(account_group_id,legacy_id) WHERE legacy_id <> '';
CREATE INDEX `recruitment_requisition_scope_idx` ON `recruitment_requisitions` (`business_unit`,`status`,`updated_at`);
CREATE INDEX recruitment_requisitions_account_group_idx ON recruitment_requisitions(account_group_id);
CREATE INDEX `recruitment_stage_event_application_idx` ON `recruitment_stage_events` (`application_id`,`created_at`);
CREATE UNIQUE INDEX recruitment_stage_event_idempotency_idx ON recruitment_stage_events(account_group_id,idempotency_key) WHERE idempotency_key <> '';
CREATE INDEX recruitment_stage_events_account_group_idx ON recruitment_stage_events(account_group_id);

CREATE TRIGGER "compensation_analysis_runs_v2_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "compensation_analysis_runs_v2"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "compensation_intelligence_files_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "compensation_intelligence_files"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "compensation_models_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "compensation_models"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "compensation_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "compensation_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "employee_audit_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "employee_audit_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "employee_change_requests_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "employee_change_requests"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "employee_hrbp_scopes_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "employee_hrbp_scopes"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "employee_manager_scopes_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "employee_manager_scopes"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "employee_records_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "employee_records"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "file_storage_compensations_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "file_storage_compensations"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_action_items_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_action_items"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_activity_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_activity_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_activity_tombstones_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_activity_tombstones"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_ai_apply_receipts_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_ai_apply_receipts"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_ai_run_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_ai_run_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_ai_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_ai_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_approval_decision_claims_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_approval_decision_claims"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_approvals_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_approvals"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_automation_rules_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_automation_rules"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_automation_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_automation_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_continuity_sessions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_continuity_sessions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_cycle_occurrence_keys_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_cycle_occurrence_keys"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_cycles_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_cycles"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_entity_revisions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_entity_revisions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_event_deliveries_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_event_deliveries"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_event_outbox_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_event_outbox"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_files_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_files"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_import_batches_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_import_batches"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_import_idempotency_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_import_idempotency"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_messages_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_messages"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_organization_options_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_organization_options"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_performance_metrics_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_performance_metrics"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_projects_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_projects"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_purge_jobs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_purge_jobs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_relations_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_relations"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_runtime_state_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_runtime_state"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_saved_views_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_saved_views"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER `forge_search_documents_ad` AFTER DELETE ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(`forge_search_fts`,rowid,title,body,subtitle) VALUES ('delete',old.rowid,old.title,old.body,old.subtitle); END;

CREATE TRIGGER `forge_search_documents_ai` AFTER INSERT ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(rowid,title,body,subtitle) VALUES (new.rowid,new.title,new.body,new.subtitle); END;

CREATE TRIGGER `forge_search_documents_au` AFTER UPDATE ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(`forge_search_fts`,rowid,title,body,subtitle) VALUES ('delete',old.rowid,old.title,old.body,old.subtitle); INSERT INTO `forge_search_fts`(rowid,title,body,subtitle) VALUES (new.rowid,new.title,new.body,new.subtitle); END;

CREATE TRIGGER "forge_search_documents_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_search_documents"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_templates_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_templates"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_user_summaries_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_user_summaries"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_workspace_members_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_workspace_members"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "forge_workspaces_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "forge_workspaces"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "job_grade_frameworks_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "job_grade_frameworks"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_candidates_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_candidates"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_comments_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_comments"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_item_tombstones_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_item_tombstones"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_items_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_items"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_revisions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_revisions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "knowledge_usage_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "knowledge_usage_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "mascot_conversation_turns_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "mascot_conversation_turns"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "mascot_user_language_profiles_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "mascot_user_language_profiles"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "message_attachments_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "message_attachments"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "project_deliverables_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "project_deliverables"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "project_feedback_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "project_feedback"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "project_hubs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "project_hubs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "project_members_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "project_members"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "project_notifications_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "project_notifications"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_material_uploads_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_material_uploads"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_review_assignments_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_review_assignments"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_review_audit_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_review_audit_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_review_cases_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_review_cases"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_reviewer_pool_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_reviewer_pool"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "qualification_workspaces_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "qualification_workspaces"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_ai_analysis_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_ai_analysis_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_applications_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_applications"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_assignments_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_assignments"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_audit_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_audit_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_candidate_archives_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_candidate_archives"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_candidates_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_candidates"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_decisions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_decisions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_documents_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_documents"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_extraction_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_extraction_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_interview_feedback_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_interview_feedback"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_interviews_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_interviews"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_job_profile_versions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_job_profile_versions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_legacy_id_map_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_legacy_id_map"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_library_records_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_library_records"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_mail_analyses_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_mail_analyses"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_mail_connections_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_mail_connections"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_mail_inbox_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_mail_inbox"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_mail_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_mail_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_memberships_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_memberships"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_migration_runs_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_migration_runs"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_openings_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_openings"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_participants_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_participants"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_position_requisitions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_position_requisitions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_positions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_positions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_recycle_items_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_recycle_items"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_requisitions_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_requisitions"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;

CREATE TRIGGER "recruitment_stage_events_enterprise_immutable" BEFORE UPDATE OF account_group_id ON "recruitment_stage_events"
 WHEN NEW.account_group_id IS NOT OLD.account_group_id BEGIN SELECT RAISE(ABORT,'enterprise_identity_immutable'); END;
PRAGMA defer_foreign_keys=OFF;

