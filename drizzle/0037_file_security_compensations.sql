CREATE TABLE IF NOT EXISTS `file_storage_compensations` (
  `id` text PRIMARY KEY NOT NULL,
  `kind` text NOT NULL,
  `object_key` text NOT NULL,
  `domain` text NOT NULL,
  `record_id` text DEFAULT '' NOT NULL,
  `reason_code` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `available_at` text NOT NULL,
  `last_error_code` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `resolved_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `file_storage_compensations_pending_idx`
ON `file_storage_compensations` (`status`, `available_at`, `updated_at`);
