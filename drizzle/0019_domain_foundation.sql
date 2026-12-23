ALTER TABLE `project_hubs` ADD `deleted_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_hubs_deleted_idx`
ON `project_hubs` (`deleted_at`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_event_outbox` (
  `id` text PRIMARY KEY NOT NULL,
  `event_id` text NOT NULL,
  `project_id` text NOT NULL,
  `event_type` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `available_at` text NOT NULL,
  `processed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_event_outbox_event_idx`
ON `forge_event_outbox` (`event_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_event_outbox_status_idx`
ON `forge_event_outbox` (`status`,`available_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_action_items_updated_idx`
ON `forge_action_items` (`deleted_at`,`updated_at`);
--> statement-breakpoint
PRAGMA optimize;
