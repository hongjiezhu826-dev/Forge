CREATE TABLE IF NOT EXISTS `message_attachments` (
  `id` text PRIMARY KEY NOT NULL,
  `object_key` text NOT NULL,
  `original_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size` integer NOT NULL,
  `uploaded_by` text NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `project_deliverables` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_deliverables_project_idx`
  ON `project_deliverables` (`project_id`,`task_id`,`created_at`);
