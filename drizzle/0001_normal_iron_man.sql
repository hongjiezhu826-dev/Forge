CREATE TABLE `knowledge_items` (
	`id` text PRIMARY KEY NOT NULL,
	`pack_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`domain` text NOT NULL,
	`summary` text NOT NULL,
	`reuse_rule` text NOT NULL,
	`boundary` text NOT NULL,
	`evidence_grade` text NOT NULL,
	`visibility` text NOT NULL,
	`status` text NOT NULL,
	`review_due` text NOT NULL,
	`source_ref` text NOT NULL,
	`tags` text NOT NULL,
	`seed_version` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `knowledge_items_kind_idx` ON `knowledge_items` (`kind`,`status`,`visibility`);