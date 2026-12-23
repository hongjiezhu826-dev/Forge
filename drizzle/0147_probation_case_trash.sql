ALTER TABLE probation_cases ADD COLUMN deleted_at TEXT;
--> statement-breakpoint
ALTER TABLE probation_cases ADD COLUMN deleted_by TEXT;
--> statement-breakpoint
ALTER TABLE probation_cases ADD COLUMN deleted_by_name TEXT CHECK (
  (deleted_at IS NULL AND deleted_by IS NULL AND deleted_by_name IS NULL)
  OR (deleted_at IS NOT NULL AND deleted_by IS NOT NULL AND deleted_by_name IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX probation_live_open_employee ON probation_cases(account_group_id,employee_id)
WHERE deleted_at IS NULL AND stage<>'archived';
--> statement-breakpoint
DROP INDEX probation_open_employee;
--> statement-breakpoint
CREATE INDEX probation_trash_recent ON probation_cases(account_group_id,deleted_at DESC,id)
WHERE deleted_at IS NOT NULL;
