ALTER TABLE project_hubs ADD COLUMN feishu_group_transport TEXT NOT NULL DEFAULT '' CHECK(feishu_group_transport IN ('','chat'));
--> statement-breakpoint
ALTER TABLE feishu_chat_projects ADD COLUMN app_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_chat_projects ADD COLUMN tenant_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_chat_projects ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1));
--> statement-breakpoint
ALTER TABLE feishu_chat_projects ADD COLUMN notifications_enabled INTEGER NOT NULL DEFAULT 0 CHECK(notifications_enabled IN (0,1));
--> statement-breakpoint
ALTER TABLE feishu_chat_projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE UNIQUE INDEX feishu_project_broadcast_chat ON feishu_chat_projects(account_group_id,project_id) WHERE enabled=1 AND notifications_enabled=1;
--> statement-breakpoint
ALTER TABLE feishu_group_outbox ADD COLUMN transport TEXT NOT NULL DEFAULT '' CHECK(transport IN ('','chat','webhook'));
--> statement-breakpoint
ALTER TABLE feishu_group_outbox ADD COLUMN target_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_group_outbox ADD COLUMN binding_revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE feishu_group_outbox ADD COLUMN message_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- The old webhook transport has no remote idempotency receipt. Do not replay uncertain sends.
UPDATE feishu_group_outbox SET status='failed',error_code='DELIVERY_UNKNOWN',lease_token='',lease_until='' WHERE attempts>0 AND status IN ('pending','sending');
