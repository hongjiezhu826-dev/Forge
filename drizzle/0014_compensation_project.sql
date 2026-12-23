ALTER TABLE `compensation_models` ADD `project_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `compensation_models_project_idx` ON `compensation_models` (`project_id`,`updated_at`);
