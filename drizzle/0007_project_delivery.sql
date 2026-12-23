CREATE TABLE IF NOT EXISTS `project_members` (
  `project_id` text NOT NULL,
  `username` text NOT NULL,
  `project_role` text NOT NULL,
  `status` text NOT NULL,
  `invited_by` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`project_id`, `username`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_members_username_idx`
ON `project_members` (`username`, `status`, `updated_at`);
--> statement-breakpoint
ALTER TABLE `forge_messages`
ADD COLUMN `message_type` text NOT NULL DEFAULT 'text';
--> statement-breakpoint
ALTER TABLE `forge_messages`
ADD COLUMN `reference_id` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `forge_messages`
ADD COLUMN `metadata` text NOT NULL DEFAULT '{}';
