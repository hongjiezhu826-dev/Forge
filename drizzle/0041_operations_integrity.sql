CREATE TABLE IF NOT EXISTS `forge_import_idempotency` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_digest` text NOT NULL,
	`result_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS `forge_import_idempotency_actor_key_idx` ON `forge_import_idempotency` (`actor_id`,`idempotency_key`);
CREATE INDEX IF NOT EXISTS `forge_import_idempotency_result_idx` ON `forge_import_idempotency` (`result_id`);
CREATE TABLE IF NOT EXISTS `forge_cycle_occurrence_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`cycle_id` text NOT NULL,
	`occurrence_key` text NOT NULL,
	`action_id` text NOT NULL,
	`created_at` text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS `forge_cycle_occurrence_cycle_key_idx` ON `forge_cycle_occurrence_keys` (`cycle_id`,`occurrence_key`);
CREATE INDEX IF NOT EXISTS `forge_cycle_occurrence_action_idx` ON `forge_cycle_occurrence_keys` (`action_id`);
CREATE TABLE IF NOT EXISTS `forge_approval_decision_claims` (
	`approval_id` text PRIMARY KEY NOT NULL,
	`decision` text NOT NULL,
	`result_id` text NOT NULL,
	`result_metadata` text NOT NULL DEFAULT '{}',
	`decided_by` text NOT NULL,
	`decided_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
