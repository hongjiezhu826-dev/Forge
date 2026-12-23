ALTER TABLE `forge_action_items` ADD `project_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_action_items` ADD `deleted_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `forge_action_items_project_idx` ON `forge_action_items` (`project_id`,`status`,`due_at`);
