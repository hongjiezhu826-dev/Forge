CREATE TABLE IF NOT EXISTS `recruitment_memberships` (
  `id` text PRIMARY KEY NOT NULL,
  `username` text NOT NULL,
  `role` text NOT NULL,
  `business_unit` text DEFAULT '*' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_membership_unique_idx` ON `recruitment_memberships` (`username`,`role`,`business_unit`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_membership_scope_idx` ON `recruitment_memberships` (`business_unit`,`role`,`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_requisitions` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_requisition_legacy_idx` ON `recruitment_requisitions` (`legacy_id`) WHERE `legacy_id` <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_requisition_scope_idx` ON `recruitment_requisitions` (`business_unit`,`status`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_job_profile_versions` (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `version` integer NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `published_by` text DEFAULT '' NOT NULL,
  `published_at` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_job_profile_version_idx` ON `recruitment_job_profile_versions` (`requisition_id`,`version`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_job_profile_status_idx` ON `recruitment_job_profile_versions` (`requisition_id`,`status`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_openings` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_opening_requisition_idx` ON `recruitment_openings` (`requisition_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_participants` (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `username` text NOT NULL,
  `participant_role` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `added_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_participant_unique_idx` ON `recruitment_participants` (`requisition_id`,`username`,`participant_role`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `requisition_id` text NOT NULL,
  `username` text NOT NULL,
  `assignment_role` text NOT NULL,
  `is_primary` integer DEFAULT 0 NOT NULL,
  `assigned_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_assignment_unique_idx` ON `recruitment_assignments` (`requisition_id`,`username`,`assignment_role`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_assignment_user_idx` ON `recruitment_assignments` (`username`,`assignment_role`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_candidates` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_candidate_legacy_idx` ON `recruitment_candidates` (`legacy_id`) WHERE `legacy_id` <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_candidate_contact_idx` ON `recruitment_candidates` (`email`,`phone`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_applications` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_application_legacy_idx` ON `recruitment_applications` (`legacy_id`) WHERE `legacy_id` <> '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_application_pair_idx` ON `recruitment_applications` (`candidate_id`,`requisition_id`) WHERE `deleted_at` = '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_application_pipeline_idx` ON `recruitment_applications` (`requisition_id`,`current_stage`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_stage_events` (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL,
  `from_stage` text DEFAULT '' NOT NULL,
  `to_stage` text NOT NULL,
  `reason` text DEFAULT '' NOT NULL,
  `evidence` text DEFAULT '' NOT NULL,
  `actor_username` text NOT NULL,
  `idempotency_key` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_stage_event_idempotency_idx` ON `recruitment_stage_events` (`idempotency_key`) WHERE `idempotency_key` <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_stage_event_application_idx` ON `recruitment_stage_events` (`application_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_interviews` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_interview_application_idx` ON `recruitment_interviews` (`application_id`,`round_number`,`scheduled_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_interview_feedback` (
  `id` text PRIMARY KEY NOT NULL,
  `interview_id` text NOT NULL,
  `reviewer_username` text NOT NULL,
  `recommendation` text DEFAULT 'hold' NOT NULL,
  `evidence_payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'submitted' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `submitted_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_feedback_version_idx` ON `recruitment_interview_feedback` (`interview_id`,`reviewer_username`,`version`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_feedback_interview_idx` ON `recruitment_interview_feedback` (`interview_id`,`submitted_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_decisions` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_decision_application_idx` ON `recruitment_decisions` (`application_id`,`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_decision_version_idx` ON `recruitment_decisions` (`application_id`,`version`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_documents` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_document_entity_idx` ON `recruitment_documents` (`entity_type`,`entity_id`,`deleted_at`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_document_hash_idx` ON `recruitment_documents` (`sha256`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_extraction_runs` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_extraction_document_idx` ON `recruitment_extraction_runs` (`document_id`,`started_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_ai_analysis_runs` (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_ai_legacy_idx` ON `recruitment_ai_analysis_runs` (`legacy_id`) WHERE `legacy_id` <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_ai_subject_idx` ON `recruitment_ai_analysis_runs` (`subject_type`,`subject_id`,`started_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_ai_version_idx` ON `recruitment_ai_analysis_runs` (`analysis_type`,`subject_type`,`subject_id`,`version`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `actor_username` text NOT NULL,
  `action` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `metadata` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_audit_entity_idx` ON `recruitment_audit_events` (`entity_type`,`entity_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_audit_actor_idx` ON `recruitment_audit_events` (`actor_username`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_migration_runs` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_migration_run_status_idx` ON `recruitment_migration_runs` (`status`,`started_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_legacy_id_map` (
  `id` text PRIMARY KEY NOT NULL,
  `legacy_type` text NOT NULL,
  `legacy_id` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `source_hash` text DEFAULT '' NOT NULL,
  `relationship_snapshot` text DEFAULT '{}' NOT NULL,
  `migration_run_id` text NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_legacy_map_unique_idx` ON `recruitment_legacy_id_map` (`legacy_type`,`legacy_id`,`target_type`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_legacy_map_target_idx` ON `recruitment_legacy_id_map` (`target_type`,`target_id`);
