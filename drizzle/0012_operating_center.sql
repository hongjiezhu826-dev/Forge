CREATE TABLE IF NOT EXISTS forge_action_items (
  id TEXT PRIMARY KEY NOT NULL,
  created_by TEXT NOT NULL,
  assigned_to TEXT NOT NULL,
  item_type TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  due_at TEXT NOT NULL DEFAULT '',
  snoozed_until TEXT NOT NULL DEFAULT '',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_action_items_assignee_idx ON forge_action_items (assigned_to, status, due_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_action_items_creator_idx ON forge_action_items (created_by, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_ai_runs (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  surface TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  input_snapshot TEXT NOT NULL,
  output_snapshot TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  evaluation TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_ai_runs_user_idx ON forge_ai_runs (username, started_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_templates (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  name TEXT NOT NULL,
  template_type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'personal',
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_templates_scope_idx ON forge_templates (scope, template_type, updated_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_cycles (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  project_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  recurrence TEXT NOT NULL,
  next_run_at TEXT NOT NULL,
  stop_at TEXT NOT NULL DEFAULT '',
  carry_incomplete INTEGER NOT NULL DEFAULT 1,
  reminder_days INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'active',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_cycles_user_next_idx ON forge_cycles (owner_username, status, next_run_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_files (
  id TEXT PRIMARY KEY NOT NULL,
  owner_username TEXT NOT NULL,
  object_key TEXT NOT NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sensitivity TEXT NOT NULL DEFAULT 'normal',
  visibility TEXT NOT NULL DEFAULT 'personal',
  source_module TEXT NOT NULL DEFAULT 'files',
  source_id TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  extracted_text TEXT NOT NULL DEFAULT '',
  review_due TEXT NOT NULL DEFAULT '',
  retention_until TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_files_owner_idx ON forge_files (owner_username, updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_files_project_idx ON forge_files (project_id, updated_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_import_batches (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  destination TEXT NOT NULL,
  file_id TEXT NOT NULL DEFAULT '',
  mapping TEXT NOT NULL DEFAULT '{}',
  preview TEXT NOT NULL DEFAULT '[]',
  validation_summary TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'staged',
  error_report TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  confirmed_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_import_batches_user_idx ON forge_import_batches (username, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_approvals (
  id TEXT PRIMARY KEY NOT NULL,
  requester_username TEXT NOT NULL,
  approver_username TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  snapshot_before TEXT NOT NULL DEFAULT '{}',
  snapshot_after TEXT NOT NULL DEFAULT '{}',
  evidence TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  due_at TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_approvals_approver_idx ON forge_approvals (approver_username, status, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_saved_views (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL,
  query TEXT NOT NULL DEFAULT '{}',
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_saved_views_user_idx ON forge_saved_views (username, updated_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS forge_entity_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS forge_entity_revisions_entity_idx ON forge_entity_revisions (entity_type, entity_id, version);
