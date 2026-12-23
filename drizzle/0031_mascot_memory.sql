CREATE TABLE IF NOT EXISTS `mascot_conversation_turns` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_user_id` text NOT NULL,
  `user_text` text NOT NULL,
  `assistant_text` text NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `mascot_conversation_turns_owner_created_idx`
ON `mascot_conversation_turns` (`owner_user_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `mascot_user_language_profiles` (
  `owner_user_id` text PRIMARY KEY NOT NULL,
  `profile_json` text DEFAULT '{}' NOT NULL,
  `updated_at` text NOT NULL
);
