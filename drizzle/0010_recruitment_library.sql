CREATE TABLE IF NOT EXISTS `recruitment_library_records` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_library_username_kind_idx`
ON `recruitment_library_records` (`username`,`kind`,`updated_at`);
