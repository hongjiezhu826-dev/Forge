ALTER TABLE recruitment_intake_invites ADD COLUMN template_version TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_intake_invites ADD COLUMN source_candidate_id TEXT NOT NULL DEFAULT '';
