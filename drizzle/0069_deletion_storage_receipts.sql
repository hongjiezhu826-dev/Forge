-- Platform control state. Migration does not activate a runtime or clear legacy uncertainty.
CREATE TABLE account_group_deletion_runtime (
  id TEXT PRIMARY KEY NOT NULL CHECK(id='local'),
  epoch INTEGER NOT NULL CHECK(epoch>0),
  runtime_id TEXT NOT NULL CHECK(length(runtime_id)>0),
  state TEXT NOT NULL CHECK(state IN('running','quiescing','offline','recovery')),
  deployment_sha TEXT NOT NULL,
  data_root_fingerprint TEXT NOT NULL,
  quiescence_generation INTEGER NOT NULL DEFAULT 0 CHECK(quiescence_generation>=0),
  proof_digest TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
);
--> statement-breakpoint
CREATE TABLE account_group_deletion_storage_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES account_group_deletion_jobs(id),
  object_key TEXT NOT NULL CHECK(length(object_key)>0),
  upload_id TEXT NOT NULL DEFAULT '',
  operation TEXT NOT NULL CHECK(operation IN('delete','abort')),
  runtime_id TEXT NOT NULL CHECK(length(runtime_id)>0),
  runtime_epoch INTEGER NOT NULL CHECK(runtime_epoch>0),
  claim_version INTEGER NOT NULL CHECK(claim_version>0),
  claim_token TEXT NOT NULL CHECK(length(claim_token)>0),
  state TEXT NOT NULL DEFAULT 'issued' CHECK(state IN('issued','uncertain','settled','recovered')),
  issued_at TEXT NOT NULL,
  settled_at TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'unknown' CHECK(outcome IN('unknown','success','not_found','failure')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  error_code TEXT NOT NULL DEFAULT '',
  CHECK((operation='delete' AND upload_id='') OR (operation='abort' AND upload_id<>''))
);
--> statement-breakpoint
CREATE UNIQUE INDEX deletion_storage_attempt_unresolved ON account_group_deletion_storage_attempts(job_id,object_key,upload_id,operation) WHERE state IN('issued','uncertain');
--> statement-breakpoint
CREATE INDEX deletion_storage_attempt_job_state ON account_group_deletion_storage_attempts(job_id,state);
--> statement-breakpoint
CREATE TRIGGER deletion_storage_attempt_identity_immutable
BEFORE UPDATE OF id,job_id,object_key,upload_id,operation,runtime_id,runtime_epoch,claim_version,claim_token,issued_at ON account_group_deletion_storage_attempts
WHEN NEW.id<>OLD.id OR NEW.job_id<>OLD.job_id OR NEW.object_key<>OLD.object_key OR NEW.upload_id<>OLD.upload_id
  OR NEW.operation<>OLD.operation OR NEW.runtime_id<>OLD.runtime_id OR NEW.runtime_epoch<>OLD.runtime_epoch
  OR NEW.claim_version<>OLD.claim_version OR NEW.claim_token<>OLD.claim_token OR NEW.issued_at<>OLD.issued_at
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_ATTEMPT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_storage_attempt_unresolved_delete
BEFORE DELETE ON account_group_deletion_storage_attempts WHEN OLD.state IN('issued','uncertain')
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_STORAGE_UNCERTAIN'); END;
--> statement-breakpoint
ALTER TABLE account_group_file_io ADD COLUMN runtime_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE account_group_file_io ADD COLUMN runtime_epoch INTEGER NOT NULL DEFAULT 0 CHECK(runtime_epoch>=0);
--> statement-breakpoint
ALTER TABLE account_group_file_io ADD COLUMN recovery_generation INTEGER NOT NULL DEFAULT 0 CHECK(recovery_generation>=0);
--> statement-breakpoint
ALTER TABLE account_group_file_io ADD COLUMN recovery_outcome TEXT NOT NULL DEFAULT '';
