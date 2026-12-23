CREATE TABLE IF NOT EXISTS `recruitment_candidate_archives` (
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
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_candidate_archive_active_idx` ON `recruitment_candidate_archives` (`application_id`,`archive_type`,`status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_candidate_archive_candidate_idx` ON `recruitment_candidate_archives` (`candidate_id`,`archive_type`,`status`,`archived_at`);
