ALTER TABLE `forge_ai_runs` ADD COLUMN `queued_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `progress_phase` text DEFAULT 'queued' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `progress_percent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `heartbeat_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `cancel_requested_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `review_status` text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `reviewed_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `review_note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `retry_of_run_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `lease_token` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `lease_expires_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `error_detail` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_ai_runs` ADD COLUMN `updated_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD COLUMN `lease_token` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD COLUMN `lease_expires_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD COLUMN `error_code` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `recruitment_ai_analysis_runs` ADD COLUMN `correlation_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_ai_run_events` (
  `id` text PRIMARY KEY NOT NULL,
  `run_store` text NOT NULL,
  `run_id` text NOT NULL,
  `event_type` text NOT NULL,
  `from_status` text DEFAULT '' NOT NULL,
  `to_status` text DEFAULT '' NOT NULL,
  `actor_username` text DEFAULT '' NOT NULL,
  `payload` text DEFAULT '{}' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_ai_run_events_run_idx`
  ON `forge_ai_run_events` (`run_store`, `run_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_ai_apply_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `idempotency_key` text NOT NULL,
  `run_store` text NOT NULL,
  `run_id` text NOT NULL,
  `surface` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL CHECK (`status` IN ('pending','applied','failed')),
  `reviewer_username` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `target_version_before` integer DEFAULT 0 NOT NULL,
  `target_version_after` integer DEFAULT 0 NOT NULL,
  `before_snapshot` text DEFAULT '{}' NOT NULL,
  `planned_snapshot` text DEFAULT '{}' NOT NULL,
  `after_snapshot` text DEFAULT '{}' NOT NULL,
  `audit_id` text DEFAULT '' NOT NULL,
  `correction_of_receipt_id` text DEFAULT '' NOT NULL,
  `error_code` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_ai_apply_receipts_idempotency_idx`
  ON `forge_ai_apply_receipts` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_ai_apply_receipts_run_idx`
  ON `forge_ai_apply_receipts` (`run_store`, `run_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_ai_apply_receipts_target_idx`
  ON `forge_ai_apply_receipts` (`target_type`, `target_id`, `created_at`);
