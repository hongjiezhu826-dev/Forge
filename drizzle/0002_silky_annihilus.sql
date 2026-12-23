CREATE TABLE `knowledge_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`source_name` text NOT NULL,
	`source_object_key` text NOT NULL,
	`source_type` text NOT NULL,
	`source_size` integer NOT NULL,
	`source_locations` text NOT NULL,
	`submitted_by` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`domain` text NOT NULL,
	`summary` text NOT NULL,
	`reuse_rule` text NOT NULL,
	`boundary` text NOT NULL,
	`evidence_grade` text NOT NULL,
	`visibility` text NOT NULL,
	`review_due` text NOT NULL,
	`source_anchor` text NOT NULL,
	`tags` text NOT NULL,
	`status` text NOT NULL,
	`extraction_mode` text NOT NULL,
	`created_at` text NOT NULL,
	`reviewed_at` text NOT NULL,
	`reviewer` text NOT NULL,
	`review_note` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `knowledge_candidates_status_idx` ON `knowledge_candidates` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `knowledge_candidates_submitter_idx` ON `knowledge_candidates` (`submitted_by`,`created_at`);--> statement-breakpoint
CREATE TABLE `knowledge_usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`role` text NOT NULL,
	`surface` text NOT NULL,
	`phase` text NOT NULL,
	`route` text NOT NULL,
	`project_id` text NOT NULL,
	`knowledge_ids` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `knowledge_usage_created_at_idx` ON `knowledge_usage_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `knowledge_usage_username_idx` ON `knowledge_usage_events` (`username`,`created_at`);--> statement-breakpoint
CREATE TABLE `project_feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`project_name` text NOT NULL,
	`username` text NOT NULL,
	`adoption` text NOT NULL,
	`change_summary` text NOT NULL,
	`outcome` text NOT NULL,
	`outcome_signal` text NOT NULL,
	`knowledge_ids` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `project_feedback_created_at_idx` ON `project_feedback` (`created_at`);--> statement-breakpoint
CREATE INDEX `project_feedback_project_idx` ON `project_feedback` (`project_id`,`created_at`);