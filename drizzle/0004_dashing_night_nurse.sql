CREATE TABLE `project_hubs` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`name` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `project_hubs_username_idx` ON `project_hubs` (`username`,`updated_at`);--> statement-breakpoint
CREATE INDEX `project_hubs_status_idx` ON `project_hubs` (`username`,`status`);