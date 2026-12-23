ALTER TABLE recruitment_mail_connections ADD COLUMN imap_cursor TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_mail_connections ADD COLUMN imap_validity TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_mail_connections ADD COLUMN sync_lease_token TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_mail_connections ADD COLUMN sync_lease_until TEXT NOT NULL DEFAULT '';
