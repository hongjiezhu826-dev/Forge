ALTER TABLE `forge_messages`
ADD COLUMN `sender_deleted` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_messages`
ADD COLUMN `recipient_deleted` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS `forge_messages_retention_idx`;
--> statement-breakpoint
CREATE TABLE `knowledge_comments` (
  `id` text PRIMARY KEY NOT NULL,
  `knowledge_id` text NOT NULL,
  `username` text NOT NULL,
  `display_name` text NOT NULL,
  `content` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `knowledge_comments_item_idx`
ON `knowledge_comments` (`knowledge_id`, `status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `knowledge_comments_username_idx`
ON `knowledge_comments` (`username`, `created_at`);
