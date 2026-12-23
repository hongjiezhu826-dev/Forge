ALTER TABLE `project_hubs` ADD `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `project_hubs` ADD `workspace_id` text DEFAULT 'ws_default' NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_action_items` ADD `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `forge_action_items` ADD `workspace_id` text DEFAULT 'ws_default' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `project_hubs_workspace_idx` ON `project_hubs` (`workspace_id`,`deleted_at`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_action_items_workspace_idx` ON `forge_action_items` (`workspace_id`,`deleted_at`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_workspaces` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `status` text DEFAULT 'active' NOT NULL, `created_by` text NOT NULL, `created_at` text NOT NULL, `updated_at` text NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_workspace_members` (`workspace_id` text NOT NULL, `username` text NOT NULL, `workspace_role` text DEFAULT 'member' NOT NULL, `status` text DEFAULT 'active' NOT NULL, `created_at` text NOT NULL, `updated_at` text NOT NULL, PRIMARY KEY (`workspace_id`,`username`));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_workspace_members_user_idx` ON `forge_workspace_members` (`username`,`status`,`updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_user_summaries` (`workspace_id` text NOT NULL, `username` text NOT NULL, `pending_count` integer DEFAULT 0 NOT NULL, `unread_count` integer DEFAULT 0 NOT NULL, `approval_count` integer DEFAULT 0 NOT NULL, `risk_count` integer DEFAULT 0 NOT NULL, `due_today_count` integer DEFAULT 0 NOT NULL, `updated_at` text NOT NULL, PRIMARY KEY (`workspace_id`,`username`));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_runtime_state` (`key` text PRIMARY KEY NOT NULL, `value` text NOT NULL, `updated_at` text NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_search_documents` (`rowid` integer PRIMARY KEY AUTOINCREMENT, `doc_key` text NOT NULL UNIQUE, `entity_type` text NOT NULL, `entity_id` text NOT NULL, `title` text NOT NULL, `body` text DEFAULT '' NOT NULL, `subtitle` text DEFAULT '' NOT NULL, `href` text NOT NULL, `owner_username` text DEFAULT '' NOT NULL, `visibility` text DEFAULT 'personal' NOT NULL, `project_id` text DEFAULT '' NOT NULL, `audience` text DEFAULT '' NOT NULL, `updated_at` text NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_search_documents_entity_idx` ON `forge_search_documents` (`entity_type`,`entity_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_search_documents_access_idx` ON `forge_search_documents` (`visibility`,`owner_username`,`project_id`,`updated_at`);
--> statement-breakpoint
CREATE VIRTUAL TABLE IF NOT EXISTS `forge_search_fts` USING fts5(`title`, `body`, `subtitle`, content='forge_search_documents', content_rowid='rowid', tokenize='unicode61');
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `forge_search_documents_ai` AFTER INSERT ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(rowid,title,body,subtitle) VALUES (new.rowid,new.title,new.body,new.subtitle); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `forge_search_documents_ad` AFTER DELETE ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(`forge_search_fts`,rowid,title,body,subtitle) VALUES ('delete',old.rowid,old.title,old.body,old.subtitle); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `forge_search_documents_au` AFTER UPDATE ON `forge_search_documents` BEGIN INSERT INTO `forge_search_fts`(`forge_search_fts`,rowid,title,body,subtitle) VALUES ('delete',old.rowid,old.title,old.body,old.subtitle); INSERT INTO `forge_search_fts`(rowid,title,body,subtitle) VALUES (new.rowid,new.title,new.body,new.subtitle); END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_event_deliveries` (`event_id` text NOT NULL, `consumer` text NOT NULL, `status` text DEFAULT 'pending' NOT NULL, `attempts` integer DEFAULT 0 NOT NULL, `available_at` text NOT NULL, `last_error` text DEFAULT '' NOT NULL, `processed_at` text DEFAULT '' NOT NULL, `updated_at` text NOT NULL, PRIMARY KEY (`event_id`,`consumer`));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_event_deliveries_status_idx` ON `forge_event_deliveries` (`status`,`available_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_purge_jobs` (`id` text PRIMARY KEY NOT NULL, `requested_by` text NOT NULL, `requester_role` text NOT NULL, `entity_type` text NOT NULL, `entity_id` text NOT NULL, `title` text DEFAULT '' NOT NULL, `payload` text DEFAULT '{}' NOT NULL, `status` text DEFAULT 'pending' NOT NULL, `phase` text DEFAULT 'queued' NOT NULL, `total_steps` integer DEFAULT 3 NOT NULL, `completed_steps` integer DEFAULT 0 NOT NULL, `attempts` integer DEFAULT 0 NOT NULL, `available_at` text NOT NULL, `error_message` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `updated_at` text NOT NULL, `completed_at` text DEFAULT '' NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `forge_purge_jobs_target_idx` ON `forge_purge_jobs` (`entity_type`,`entity_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_purge_jobs_status_idx` ON `forge_purge_jobs` (`status`,`available_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `forge_performance_metrics` (`id` text PRIMARY KEY NOT NULL, `username` text NOT NULL, `route` text NOT NULL, `metric` text NOT NULL, `value` real NOT NULL, `rating` text DEFAULT '' NOT NULL, `navigation_type` text DEFAULT '' NOT NULL, `created_at` text NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `forge_performance_metrics_route_idx` ON `forge_performance_metrics` (`route`,`metric`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
