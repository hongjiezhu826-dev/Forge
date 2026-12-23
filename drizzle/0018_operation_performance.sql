CREATE INDEX IF NOT EXISTS `forge_action_items_source_idx`
ON `forge_action_items` (`source_type`, `source_id`, `status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_cycles_project_idx`
ON `forge_cycles` (`project_id`, `updated_at`);
--> statement-breakpoint
PRAGMA optimize;
