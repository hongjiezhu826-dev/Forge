ALTER TABLE `forge_ai_runs` ADD `project_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD `source_path` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_import_batches` ADD `target_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_approvals` ADD `project_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_approvals` ADD `source_path` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_approvals_project_idx` ON `forge_approvals` (`project_id`,`status`,`created_at`);
