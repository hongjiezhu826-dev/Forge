CREATE TABLE IF NOT EXISTS `forge_credential_reset_requirements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL UNIQUE,
	`reason` text NOT NULL,
	`required_at` text NOT NULL,
	`resolved_at` text DEFAULT '' NOT NULL,
	`resolved_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_credential_reset_requirements_unresolved_idx`
ON `forge_credential_reset_requirements` (`user_id`, `resolved_at`);
--> statement-breakpoint
UPDATE `forge_users`
SET
	`password_iterations` = 100000,
	`password_salt` = '',
	`password_hash` = '',
	`token_version` = `token_version` + 1
WHERE `id` IN (
	'00000000-0000-4000-8000-000000000001',
	'00000000-0000-4000-8000-000000000002',
	'00000000-0000-4000-8000-000000000003',
	'00000000-0000-4000-8000-000000000004',
	'00000000-0000-4000-8000-000000000005',
	'00000000-0000-4000-8000-000000000006',
	'00000000-0000-4000-8000-000000000007',
	'00000000-0000-4000-8000-000000000008',
	'00000000-0000-4000-8000-000000000009',
	'00000000-0000-4000-8000-000000000010',
	'00000000-0000-4000-8000-000000000011'
)
AND NOT EXISTS (
	SELECT 1
	FROM `forge_credential_reset_requirements` AS `reset_requirement`
	WHERE `reset_requirement`.`user_id` = `forge_users`.`id`
);
--> statement-breakpoint
INSERT OR IGNORE INTO `forge_credential_reset_requirements` (
	`id`,
	`user_id`,
	`reason`,
	`required_at`,
	`resolved_at`,
	`resolved_by`
)
SELECT
	'embedded-credential-reset:' || `id`,
	`id`,
	'embedded-credential-incident',
	'2026-08-22T00:00:00.000Z',
	'',
	''
FROM `forge_users`
WHERE `id` IN (
	'00000000-0000-4000-8000-000000000001',
	'00000000-0000-4000-8000-000000000002',
	'00000000-0000-4000-8000-000000000003',
	'00000000-0000-4000-8000-000000000004',
	'00000000-0000-4000-8000-000000000005',
	'00000000-0000-4000-8000-000000000006',
	'00000000-0000-4000-8000-000000000007',
	'00000000-0000-4000-8000-000000000008',
	'00000000-0000-4000-8000-000000000009',
	'00000000-0000-4000-8000-000000000010',
	'00000000-0000-4000-8000-000000000011'
);
