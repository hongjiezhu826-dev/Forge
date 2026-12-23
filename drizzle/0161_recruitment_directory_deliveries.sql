ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN directory_person_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN recipient_open_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX recommendation_directory_recipient ON recruitment_recommendation_deliveries
 (account_group_id,app_id,tenant_key,recipient_open_id,recommendation_id) WHERE directory_person_id<>'';
--> statement-breakpoint
CREATE INDEX recruitment_roster_hr_open ON probation_roster_candidates(tenant_key,hr_app,hr_open_id);
--> statement-breakpoint
CREATE INDEX recruitment_roster_union ON probation_roster_candidates(tenant_key,hr_app,union_id);
--> statement-breakpoint
CREATE INDEX recruitment_roster_web_open ON probation_roster_candidates(tenant_key,web_app,web_open_id);
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN recipient_union_id TEXT NOT NULL DEFAULT '';
