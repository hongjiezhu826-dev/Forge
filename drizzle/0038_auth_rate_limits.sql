CREATE TABLE IF NOT EXISTS `auth_rate_limit_buckets` (
  `scope` text NOT NULL,
  `key_hash` text NOT NULL,
  `bucket_start` integer NOT NULL,
  `expires_at` integer NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`scope`, `key_hash`, `bucket_start`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `auth_rate_limit_buckets_expiry_idx`
ON `auth_rate_limit_buckets` (`expires_at`);
