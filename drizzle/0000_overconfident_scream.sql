CREATE TABLE `forge_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`business_unit` text NOT NULL,
	`owner` text NOT NULL,
	`classification` text NOT NULL,
	`primary_route` text NOT NULL,
	`updated_at` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `forge_projects_updated_at_idx` ON `forge_projects` (`updated_at`);