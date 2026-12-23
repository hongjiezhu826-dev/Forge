CREATE TABLE IF NOT EXISTS `forge_account_tombstones` (
	`id` text PRIMARY KEY NOT NULL,
	`username_normalized` text NOT NULL UNIQUE,
	`former_user_id` text NOT NULL UNIQUE,
	`deleted_at` text NOT NULL,
	`deleted_by` text NOT NULL,
	`released_at` text DEFAULT '' NOT NULL,
	`released_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_account_tombstones_active_idx`
ON `forge_account_tombstones` (`username_normalized`, `released_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_users_username_ci_unique`
ON `forge_users` (lower(`username`));
