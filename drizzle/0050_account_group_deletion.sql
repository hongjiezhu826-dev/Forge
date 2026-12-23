-- Platform control records intentionally have no FK to the enterprise being erased.
CREATE TABLE account_group_deletion_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  target_group_id TEXT NOT NULL UNIQUE,
  group_code TEXT NOT NULL UNIQUE,
  group_name TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_token_version INTEGER NOT NULL CHECK(actor_token_version >= 0),
  status TEXT NOT NULL CHECK(status IN ('pending','running','blocked','completed')),
  stage TEXT NOT NULL CHECK(stage IN ('freeze','drain','inventory','objects','rows','identities','verify')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  lease_token TEXT NOT NULL DEFAULT '',
  lease_until TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at TEXT NOT NULL DEFAULT '',
  counts_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(counts_json)),
  processed_objects INTEGER NOT NULL DEFAULT 0 CHECK(processed_objects >= 0),
  processed_rows INTEGER NOT NULL DEFAULT 0 CHECK(processed_rows >= 0),
  error_code TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX account_group_deletion_jobs_queue ON account_group_deletion_jobs(status,next_attempt_at,lease_until);
--> statement-breakpoint
CREATE TABLE account_group_deletion_previews (
  token_hash TEXT PRIMARY KEY NOT NULL,
  target_group_id TEXT NOT NULL,
  group_version INTEGER NOT NULL CHECK(group_version > 0),
  data_revision INTEGER NOT NULL CHECK(data_revision >= 0),
  actor_user_id TEXT NOT NULL,
  actor_token_version INTEGER NOT NULL CHECK(actor_token_version >= 0),
  inventory_digest TEXT NOT NULL,
  counts_json TEXT NOT NULL CHECK(json_valid(counts_json)),
  expires_at TEXT NOT NULL,
  consumed_job_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_group_deletion_previews_expiry ON account_group_deletion_previews(expires_at);
--> statement-breakpoint
CREATE TABLE account_group_deletion_objects (
  job_id TEXT NOT NULL REFERENCES account_group_deletion_jobs(id),
  object_key TEXT NOT NULL,
  source TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes >= 0),
  upload_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','deleted','verified','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  error_code TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(job_id,object_key,upload_id)
);
--> statement-breakpoint
CREATE TABLE account_group_deletion_accounts (
  job_id TEXT NOT NULL REFERENCES account_group_deletion_jobs(id),
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  avatar_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','deleted')),
  PRIMARY KEY(job_id,user_id)
);
--> statement-breakpoint
CREATE TABLE account_group_data_revisions (
  target_group_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0)
);
--> statement-breakpoint
CREATE TABLE account_group_file_io (
  id TEXT PRIMARY KEY NOT NULL,
  target_group_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('put','copy','multipart_create','multipart_part','multipart_complete','multipart_abort')),
  upload_id TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','settled','uncertain','cleaned')),
  lease_until TEXT NOT NULL,
  created_at TEXT NOT NULL,
  settled_at TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX account_group_file_io_drain ON account_group_file_io(target_group_id,state,lease_until);
--> statement-breakpoint
CREATE TRIGGER account_group_deletion_job_identity_immutable
BEFORE UPDATE OF id,target_group_id,group_code,idempotency_key ON account_group_deletion_jobs
WHEN NEW.id<>OLD.id OR NEW.target_group_id<>OLD.target_group_id OR NEW.group_code<>OLD.group_code OR NEW.idempotency_key<>OLD.idempotency_key
BEGIN
  SELECT RAISE(ABORT,'ENTERPRISE_DELETION_TARGET_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER account_group_deletion_accounts_protect_platform_insert
BEFORE INSERT ON account_group_deletion_accounts
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role='platform_owner')
BEGIN
  SELECT RAISE(ABORT,'ENTERPRISE_DELETION_PLATFORM_PROTECTED');
END;
--> statement-breakpoint
CREATE TRIGGER account_group_deletion_accounts_protect_platform_update
BEFORE UPDATE OF user_id ON account_group_deletion_accounts
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role='platform_owner')
BEGIN
  SELECT RAISE(ABORT,'ENTERPRISE_DELETION_PLATFORM_PROTECTED');
END;
