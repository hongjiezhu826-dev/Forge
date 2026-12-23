CREATE TABLE IF NOT EXISTS `forge_activity_tombstones` (
  `activity_id` text PRIMARY KEY NOT NULL,
  `project_id` text NOT NULL,
  `deleted_by` text NOT NULL,
  `deleted_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_activity_tombstones_project_idx`
ON `forge_activity_tombstones` (`project_id`, `deleted_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_automation_rules` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_username` text NOT NULL,
  `project_id` text NOT NULL,
  `name` text NOT NULL,
  `trigger_type` text NOT NULL,
  `action_type` text NOT NULL,
  `action_config` text DEFAULT '{}' NOT NULL,
  `requires_confirmation` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_automation_rules_project_idx`
ON `forge_automation_rules` (`project_id`, `status`, `trigger_type`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_automation_runs` (
  `id` text PRIMARY KEY NOT NULL,
  `rule_id` text NOT NULL,
  `project_id` text NOT NULL,
  `triggered_by` text NOT NULL,
  `trigger_event_id` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `input_snapshot` text DEFAULT '{}' NOT NULL,
  `output_snapshot` text DEFAULT '{}' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `reviewed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_automation_runs_event_idx`
ON `forge_automation_runs` (`rule_id`, `trigger_event_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_automation_runs_project_idx`
ON `forge_automation_runs` (`project_id`, `status`, `created_at`);
