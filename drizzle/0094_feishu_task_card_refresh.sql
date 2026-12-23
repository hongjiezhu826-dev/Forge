ALTER TABLE feishu_notification_outbox ADD COLUMN card_app_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_tenant_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_sent_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_target_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_error TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_checked_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_retry_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_notification_outbox ADD COLUMN card_attempts INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX feishu_task_card_refresh ON feishu_notification_outbox(account_group_id,card_app_id,card_checked_at) WHERE source_type='task' AND message_id<>'';
