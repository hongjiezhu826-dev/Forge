ALTER TABLE recruitment_intake_invites ADD COLUMN position_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_intake_invites ADD COLUMN position_version INTEGER NOT NULL DEFAULT 0;
