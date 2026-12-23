CREATE TABLE IF NOT EXISTS forge_relations (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  from_type TEXT NOT NULL,
  from_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  to_type TEXT NOT NULL,
  to_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS forge_relations_project_idx ON forge_relations (project_id, created_at);

CREATE TABLE IF NOT EXISTS forge_activity_events (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  username TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS forge_activity_project_idx ON forge_activity_events (project_id, created_at);

CREATE TABLE IF NOT EXISTS forge_continuity_sessions (
  username TEXT NOT NULL,
  surface TEXT NOT NULL,
  payload TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (username, surface)
);

CREATE TABLE IF NOT EXISTS compensation_models (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL,
  value_base TEXT NOT NULL,
  parameters TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS compensation_models_user_idx ON compensation_models (username, updated_at);

CREATE TABLE IF NOT EXISTS compensation_runs (
  id TEXT PRIMARY KEY NOT NULL,
  model_id TEXT NOT NULL,
  username TEXT NOT NULL,
  input_snapshot TEXT NOT NULL,
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS compensation_runs_model_idx ON compensation_runs (model_id, created_at);

CREATE TABLE IF NOT EXISTS knowledge_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  knowledge_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (knowledge_id, version)
);
CREATE INDEX IF NOT EXISTS knowledge_revisions_item_idx ON knowledge_revisions (knowledge_id, version);
