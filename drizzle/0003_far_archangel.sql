CREATE TABLE `forge_users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`role` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`avatar_key` text DEFAULT '' NOT NULL,
	`password_iterations` integer NOT NULL,
	`password_salt` text NOT NULL,
	`password_hash` text NOT NULL,
	`token_version` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `forge_users_username_unique` ON `forge_users` (`username`);--> statement-breakpoint
CREATE INDEX `forge_users_username_idx` ON `forge_users` (`username`);--> statement-breakpoint
CREATE INDEX `forge_users_role_idx` ON `forge_users` (`role`,`status`);--> statement-breakpoint
ALTER TABLE `knowledge_candidates` ADD `library_scope` text DEFAULT 'shared' NOT NULL;--> statement-breakpoint
ALTER TABLE `knowledge_items` ADD `owner_username` text DEFAULT '' NOT NULL;