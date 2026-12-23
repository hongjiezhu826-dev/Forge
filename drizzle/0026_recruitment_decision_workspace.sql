ALTER TABLE `recruitment_requisitions` ADD `department` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_requisitions` ADD `business_reason` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `recruitment_requisitions`
SET `department` = `business_unit`
WHERE `department` = '';
--> statement-breakpoint
UPDATE `recruitment_requisitions`
SET `business_reason` = `reason`
WHERE `business_reason` = '';
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD `queued_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD `progress_phase` text DEFAULT 'queued' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD `progress_percent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD `heartbeat_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD `cancel_requested_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `recruitment_ai_queue_idx`
ON `recruitment_ai_analysis_runs` (`status`, `queued_at`);
