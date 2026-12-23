ALTER TABLE `qualification_review_cases` ADD COLUMN `ai_run_key` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `ai_pre_review_snapshot` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `ai_completed_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `ai_override_reason` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `archived_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `archived_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_cases_ai_status_idx`
  ON `qualification_review_cases` (`status`,`ai_completed_at`,`updated_at`);
