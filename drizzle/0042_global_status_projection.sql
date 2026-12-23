ALTER TABLE `forge_user_summaries` ADD COLUMN `message_unread_count` INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `forge_user_summaries` ADD COLUMN `projection_role` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `forge_user_summaries` ADD COLUMN `projection_version` INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `forge_user_summaries` ADD COLUMN `is_stale` INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_user_summaries_stale_idx`
  ON `forge_user_summaries` (`is_stale`, `updated_at`);
