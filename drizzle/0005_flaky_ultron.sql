CREATE TABLE `forge_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`sender_username` text NOT NULL,
	`recipient_username` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	`read_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `forge_messages_conversation_idx` ON `forge_messages` (`sender_username`,`recipient_username`,`created_at`);--> statement-breakpoint
CREATE INDEX `forge_messages_recipient_idx` ON `forge_messages` (`recipient_username`,`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `forge_messages_retention_idx` ON `forge_messages` (`created_at`);