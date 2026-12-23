ALTER TABLE `employee_records` ADD `fixed_salary` integer;
--> statement-breakpoint
ALTER TABLE `employee_records` ADD `performance_salary` integer;
--> statement-breakpoint
ALTER TABLE `employee_records` ADD `has_commission` integer DEFAULT 0 NOT NULL;
