CREATE TABLE IF NOT EXISTS `recruitment_mail_analyses` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_mail_analysis_inbox_idx` ON `recruitment_mail_analyses` (`inbox_id`,`created_at`);
