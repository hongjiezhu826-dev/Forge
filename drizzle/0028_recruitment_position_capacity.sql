CREATE TABLE IF NOT EXISTS `recruitment_positions` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`business_unit` text NOT NULL,
	`department` text NOT NULL,
	`authorized_headcount` integer DEFAULT 1 NOT NULL,
	`filled_headcount` integer DEFAULT 0 NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`profile_payload` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`maintained_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_position_scope_idx` ON `recruitment_positions` (`business_unit`,`department`,`status`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recruitment_position_requisitions` (
	`id` text PRIMARY KEY NOT NULL,
	`position_id` text NOT NULL,
	`requisition_id` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recruitment_position_requisition_unique_idx` ON `recruitment_position_requisitions` (`requisition_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recruitment_position_requisition_position_idx` ON `recruitment_position_requisitions` (`position_id`,`requisition_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `recruitment_positions` (`id`,`title`,`business_unit`,`department`,`authorized_headcount`,`filled_headcount`,`summary`,`profile_payload`,`status`,`maintained_by`,`version`,`deleted_at`,`created_at`,`updated_at`)
SELECT 'POS-' || r.id,
       r.title,
       COALESCE(NULLIF(r.business_unit, ''), '待确认中心'),
       COALESCE(NULLIF(r.department, ''), '待确认部门'),
       MAX(r.headcount, 1),
       CASE WHEN r.status IN ('filled', 'staffed') THEN MAX(r.headcount, 1) ELSE 0 END,
       r.business_reason,
       r.job_profile_payload,
       'active',
       r.created_by,
       1,
       '',
       r.created_at,
       r.updated_at
FROM recruitment_requisitions r
WHERE r.deleted_at = ''
  AND NOT EXISTS (
    SELECT 1
    FROM recruitment_position_requisitions l
    WHERE l.requisition_id = r.id
  );
--> statement-breakpoint
INSERT OR IGNORE INTO `recruitment_position_requisitions` (`id`,`position_id`,`requisition_id`,`created_at`)
SELECT 'PRL-' || r.id,
       'POS-' || r.id,
       r.id,
       r.created_at
FROM recruitment_requisitions r
WHERE r.deleted_at = ''
  AND NOT EXISTS (
    SELECT 1
    FROM recruitment_position_requisitions l
    WHERE l.requisition_id = r.id
  );
