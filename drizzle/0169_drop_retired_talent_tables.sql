-- 按外键依赖顺序删除已退场的人才盘点与价值观评价表。
-- 保留现役员工账号绑定表 employee_account_bindings。
DROP TABLE IF EXISTS talent_development_access_events;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_ai_candidates;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_ledger;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_links;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_nine_box_revisions;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_review_requests;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_profile_drafts;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_profiles;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_evidence_refs;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_files;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_evidence_sets;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_scenario_revisions;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_scenario_responses;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_observation_revisions;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_observations;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_participants;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_dispatch_revisions;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_tasks;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_models;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_development_authorizations;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_review_requests;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_reviews;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_publications;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_qualification_evidence_refs;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_qualification_evidence_sets;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_governance_events;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_assignments;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_models;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_revisions;
--> statement-breakpoint
DROP TABLE IF EXISTS talent_values_tasks;
