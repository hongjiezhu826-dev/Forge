CREATE TABLE IF NOT EXISTS `employee_manager_scopes` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `employee_manager_scope_unique_idx` ON `employee_manager_scopes` (`user_id`,`center_id`,`department_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_manager_scope_user_idx` ON `employee_manager_scopes` (`user_id`,`status`,`department_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `employee_manager_scope_org_idx` ON `employee_manager_scopes` (`center_id`,`department_id`,`status`);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `qualification_reviewer_pool` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `qualification_reviewer_pool_user_idx` ON `qualification_reviewer_pool` (`reviewer_user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_reviewer_pool_status_idx` ON `qualification_reviewer_pool` (`status`,`updated_at`);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `qualification_review_cases` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_cases_hrbp_idx` ON `qualification_review_cases` (`hrbp_user_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_cases_org_idx` ON `qualification_review_cases` (`center_id`,`department_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_cases_employee_idx` ON `qualification_review_cases` (`employee_record_id`,`created_at`);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `qualification_review_assignments` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `qualification_review_assignments_case_reviewer_idx` ON `qualification_review_assignments` (`case_id`,`reviewer_user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_assignments_reviewer_idx` ON `qualification_review_assignments` (`reviewer_user_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_assignments_case_idx` ON `qualification_review_assignments` (`case_id`,`status`,`updated_at`);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `qualification_review_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text DEFAULT '' NOT NULL,
  `actor_user_id` text NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `detail` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_audit_case_idx` ON `qualification_review_audit_events` (`case_id`,`created_at`);
