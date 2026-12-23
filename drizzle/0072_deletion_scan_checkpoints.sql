-- Platform-owned candidate checkpoints only. No job activation, deletion, or recovery proof.
CREATE TABLE account_group_deletion_scans (
  job_id TEXT NOT NULL REFERENCES account_group_deletion_jobs(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('inventory','verify')),
  generation INTEGER NOT NULL CHECK (generation>=1),
  version INTEGER NOT NULL CHECK (version>=1),
  cursor_json TEXT NOT NULL CHECK (json_valid(cursor_json)),
  status TEXT NOT NULL CHECK (status IN ('scanning','complete')),
  schema_snapshot TEXT NOT NULL,
  reference_snapshot TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(job_id,purpose)
);
CREATE TABLE account_group_deletion_scan_objects (
  job_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK(generation>=1),
  object_key TEXT NOT NULL,
  source TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0),
  etag TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(job_id,purpose,generation,object_key),
  FOREIGN KEY(job_id,purpose) REFERENCES account_group_deletion_scans(job_id,purpose)
);
