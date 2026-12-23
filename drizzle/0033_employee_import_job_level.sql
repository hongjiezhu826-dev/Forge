ALTER TABLE `employee_records` ADD `job_level` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `employee_records_level_idx` ON `employee_records` (`job_level`,`status`);
--> statement-breakpoint
ALTER TABLE `compensation_analysis_runs_v2` ADD `center_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `compensation_analysis_runs_v2` ADD `center_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `compensation_analysis_runs_v2` ADD `department_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `compensation_analysis_runs_v2` ADD `department_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `compensation_analysis_runs_v2_org_idx` ON `compensation_analysis_runs_v2` (`analysis_type`,`center_id`,`department_id`,`created_at`);
