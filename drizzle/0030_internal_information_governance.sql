CREATE TABLE IF NOT EXISTS `forge_organization_options` (
  `id` text PRIMARY KEY NOT NULL,
  `kind` text NOT NULL,
  `label` text NOT NULL,
  `center_id` text DEFAULT '' NOT NULL,
  `department_id` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_by` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_organization_option_scope_idx` ON `forge_organization_options` (`kind`,`label`,`center_id`,`department_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_organization_option_lookup_idx` ON `forge_organization_options` (`kind`,`status`,`center_id`,`department_id`,`sort_order`,`label`);
