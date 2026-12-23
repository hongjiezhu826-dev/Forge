ALTER TABLE recruitment_mail_inbox ADD COLUMN job_decision TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE recruitment_mail_inbox ADD COLUMN job_reason TEXT NOT NULL DEFAULT '';
