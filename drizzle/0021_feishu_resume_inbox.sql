CREATE TABLE IF NOT EXISTS `recruitment_mail_connections` (
  `id` text PRIMARY KEY NOT NULL,
  `provider` text DEFAULT 'feishu' NOT NULL,
  `owner_username` text NOT NULL,
  `app_id` text NOT NULL,
  `app_secret_cipher` text NOT NULL,
  `access_token_cipher` text DEFAULT '' NOT NULL,
  `refresh_token_cipher` text DEFAULT '' NOT NULL,
  `token_expires_at` text DEFAULT '' NOT NULL,
  `mailbox_id` text DEFAULT 'me' NOT NULL,
  `folder_id` text DEFAULT 'INBOX' NOT NULL,
  `status` text DEFAULT 'configured' NOT NULL,
  `oauth_state` text DEFAULT '' NOT NULL,
  `oauth_state_expires_at` text DEFAULT '' NOT NULL,
  `last_sync_at` text DEFAULT '' NOT NULL,
  `last_error` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE INDEX IF NOT EXISTS `recruitment_mail_connection_owner_idx` ON `recruitment_mail_connections` (`owner_username`,`updated_at`);
CREATE INDEX IF NOT EXISTS `recruitment_mail_connection_state_idx` ON `recruitment_mail_connections` (`oauth_state`);

CREATE TABLE IF NOT EXISTS `recruitment_mail_inbox` (
  `id` text PRIMARY KEY NOT NULL,
  `connection_id` text NOT NULL,
  `provider_message_id` text NOT NULL,
  `attachment_id` text NOT NULL,
  `smtp_message_id` text DEFAULT '' NOT NULL,
  `thread_id` text DEFAULT '' NOT NULL,
  `sender_name` text DEFAULT '' NOT NULL,
  `sender_email` text DEFAULT '' NOT NULL,
  `subject` text DEFAULT '' NOT NULL,
  `received_at` text DEFAULT '' NOT NULL,
  `file_name` text NOT NULL,
  `content_type` text DEFAULT 'application/octet-stream' NOT NULL,
  `file_size` integer DEFAULT 0 NOT NULL,
  `object_key` text DEFAULT '' NOT NULL,
  `sha256` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'needs_review' NOT NULL,
  `candidate_name` text DEFAULT '' NOT NULL,
  `candidate_email` text DEFAULT '' NOT NULL,
  `candidate_phone` text DEFAULT '' NOT NULL,
  `resume_excerpt` text DEFAULT '' NOT NULL,
  `linked_job_ids` text DEFAULT '[]' NOT NULL,
  `suggested_job_ids` text DEFAULT '[]' NOT NULL,
  `duplicate_talent_ids` text DEFAULT '[]' NOT NULL,
  `talent_record_id` text DEFAULT '' NOT NULL,
  `review_note` text DEFAULT '' NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `attempt_count` integer DEFAULT 0 NOT NULL,
  `last_attempt_at` text DEFAULT '' NOT NULL,
  `reviewed_by` text DEFAULT '' NOT NULL,
  `reviewed_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_mail_inbox_source_idx` ON `recruitment_mail_inbox` (`connection_id`,`provider_message_id`,`attachment_id`);
CREATE INDEX IF NOT EXISTS `recruitment_mail_inbox_status_idx` ON `recruitment_mail_inbox` (`connection_id`,`status`,`received_at`);
CREATE INDEX IF NOT EXISTS `recruitment_mail_inbox_hash_idx` ON `recruitment_mail_inbox` (`sha256`);

CREATE TABLE IF NOT EXISTS `recruitment_mail_runs` (
  `id` text PRIMARY KEY NOT NULL,
  `connection_id` text NOT NULL,
  `trigger_type` text NOT NULL,
  `status` text DEFAULT 'running' NOT NULL,
  `scanned_count` integer DEFAULT 0 NOT NULL,
  `imported_count` integer DEFAULT 0 NOT NULL,
  `skipped_count` integer DEFAULT 0 NOT NULL,
  `error_message` text DEFAULT '' NOT NULL,
  `actor_username` text DEFAULT 'system' NOT NULL,
  `started_at` text NOT NULL,
  `finished_at` text DEFAULT '' NOT NULL
);
CREATE INDEX IF NOT EXISTS `recruitment_mail_runs_connection_idx` ON `recruitment_mail_runs` (`connection_id`,`started_at`);
