CREATE TABLE IF NOT EXISTS `employee_records` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_records_employee_no_idx` ON `employee_records` (`employee_no`) WHERE `employee_no` <> '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_records_candidate_idx` ON `employee_records` (`source_candidate_id`) WHERE `source_candidate_id` <> '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_records_application_idx` ON `employee_records` (`source_application_id`) WHERE `source_application_id` <> '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_records_qualification_idx` ON `employee_records` (`qualification_employee_id`) WHERE `qualification_employee_id` <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_records_org_idx` ON `employee_records` (`status`,`center_name`,`department_name`,`name`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_records_grade_idx` ON `employee_records` (`current_job_grade`,`qualification_level`,`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `employee_change_requests` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_change_requests_status_idx` ON `employee_change_requests` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_change_requests_employee_idx` ON `employee_change_requests` (`employee_id`,`status`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `employee_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `employee_id` text NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `detail` text DEFAULT '' NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_audit_events_employee_idx` ON `employee_audit_events` (`employee_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `employee_hrbp_scopes` (
  `id` text PRIMARY KEY NOT NULL,
  `username` text NOT NULL,
  `center_id` text NOT NULL,
  `department_id` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_hrbp_scope_unique_idx` ON `employee_hrbp_scopes` (`username`,`center_id`,`department_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_hrbp_scope_user_idx` ON `employee_hrbp_scopes` (`username`,`status`,`department_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_hrbp_scope_org_idx` ON `employee_hrbp_scopes` (`center_id`,`department_id`,`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `compensation_intelligence_files` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `compensation_intelligence_files_owner_idx` ON `compensation_intelligence_files` (`owner_username`,`kind`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `compensation_intelligence_files_entity_idx` ON `compensation_intelligence_files` (`entity_type`,`entity_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `compensation_analysis_runs_v2` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `compensation_analysis_runs_v2_owner_idx` ON `compensation_analysis_runs_v2` (`created_by`,`analysis_type`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `compensation_analysis_runs_v2_employee_idx` ON `compensation_analysis_runs_v2` (`employee_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `job_grade_frameworks` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `job_grade_frameworks_status_idx` ON `job_grade_frameworks` (`status`,`updated_at`);
