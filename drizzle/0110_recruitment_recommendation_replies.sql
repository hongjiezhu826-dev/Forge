ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_decision TEXT NOT NULL DEFAULT 'pending' CHECK(reply_decision IN('pending','arrange_interview','not_suitable'));
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_available_time TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN replied_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_status TEXT NOT NULL DEFAULT 'pending' CHECK(reply_notify_status IN('pending','sending','sent','failed','skipped','uncertain'));
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_binding_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_app_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_tenant_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_open_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_attempts INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_first_attempt_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_lease_token TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_lease_until TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_message_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_error_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_available_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_recommendation_deliveries ADD COLUMN reply_notify_sent_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX recruitment_recommendation_reply_notify_idx ON recruitment_recommendation_deliveries(account_group_id,reply_notify_status,reply_notify_available_at) WHERE replied_at<>'';
--> statement-breakpoint
CREATE TRIGGER recruitment_recommendation_reply_immutable BEFORE UPDATE ON recruitment_recommendation_deliveries
WHEN OLD.reply_decision<>'pending' AND (NEW.reply_decision<>OLD.reply_decision OR NEW.reply_available_time<>OLD.reply_available_time OR NEW.reply_reason<>OLD.reply_reason OR NEW.replied_at<>OLD.replied_at
 OR NEW.reply_notify_binding_id<>OLD.reply_notify_binding_id OR NEW.reply_notify_app_id<>OLD.reply_notify_app_id OR NEW.reply_notify_tenant_key<>OLD.reply_notify_tenant_key OR NEW.reply_notify_open_id<>OLD.reply_notify_open_id)
BEGIN SELECT RAISE(ABORT,'RECOMMENDATION_REPLY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER recruitment_recommendation_reply_valid BEFORE UPDATE ON recruitment_recommendation_deliveries
WHEN (NEW.reply_decision='pending' AND (NEW.reply_available_time<>'' OR NEW.reply_reason<>'' OR NEW.replied_at<>''))
 OR (NEW.reply_decision='arrange_interview' AND (length(trim(NEW.reply_available_time))=0 OR length(NEW.reply_available_time)>500 OR NEW.reply_reason<>'' OR NEW.replied_at=''))
 OR (NEW.reply_decision='not_suitable' AND (NEW.reply_available_time<>'' OR length(NEW.reply_reason)>500 OR NEW.replied_at=''))
BEGIN SELECT RAISE(ABORT,'RECOMMENDATION_REPLY_INVALID'); END;
