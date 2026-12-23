CREATE TABLE IF NOT EXISTS `recruitment_recycle_items` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`title` text NOT NULL,
	`snapshot_payload` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`deleted_by` text NOT NULL,
	`deleted_at` text NOT NULL,
	`restored_by` text DEFAULT '' NOT NULL,
	`restored_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_recycle_active_entity_idx` ON `recruitment_recycle_items` (`entity_type`,`entity_id`) WHERE `status` = 'active';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_recycle_status_idx` ON `recruitment_recycle_items` (`status`,`deleted_at`);
