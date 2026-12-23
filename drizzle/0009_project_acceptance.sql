ALTER TABLE `project_deliverables`
ADD COLUMN `acceptance_status` text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE `project_deliverables`
ADD COLUMN `acceptance_note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `project_deliverables`
ADD COLUMN `decided_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `project_deliverables`
ADD COLUMN `decided_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `project_notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `project_id` text NOT NULL,
  `recipient_username` text NOT NULL,
  `actor_username` text NOT NULL,
  `notification_type` text NOT NULL,
  `title` text NOT NULL,
  `message` text NOT NULL,
  `deliverable_id` text DEFAULT '' NOT NULL,
  `read_at` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_notifications_recipient_idx`
ON `project_notifications` (`recipient_username`, `read_at`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_notifications_project_idx`
ON `project_notifications` (`project_id`, `recipient_username`, `created_at`);
