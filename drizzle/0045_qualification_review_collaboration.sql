ALTER TABLE `qualification_review_cases` ADD COLUMN `final_decision` text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `decision_note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `decided_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qualification_review_cases` ADD COLUMN `decided_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `qualification_review_cases_decision_idx`
  ON `qualification_review_cases` (`center_id`,`department_id`,`status`,`decided_at`);
