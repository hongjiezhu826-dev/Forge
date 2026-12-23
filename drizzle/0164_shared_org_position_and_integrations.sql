ALTER TABLE recruitment_positions ADD COLUMN center_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_positions ADD COLUMN department_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_positions ADD COLUMN org_position_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_positions ADD COLUMN org_standard_unbound INTEGER NOT NULL DEFAULT 0 CHECK(org_standard_unbound IN (0,1));
--> statement-breakpoint
ALTER TABLE recruitment_requisitions ADD COLUMN center_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_requisitions ADD COLUMN department_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_requisitions ADD COLUMN org_position_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX idx_recruitment_positions_org_pos ON recruitment_positions(account_group_id, org_position_id)
  WHERE org_position_id <> '';
--> statement-breakpoint
CREATE INDEX idx_recruitment_requisitions_org_pos ON recruitment_requisitions(account_group_id, org_position_id)
  WHERE org_position_id <> '';
--> statement-breakpoint
ALTER TABLE employee_records ADD COLUMN org_position_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX idx_employee_records_org_pos ON employee_records(account_group_id, org_position_id)
  WHERE org_position_id <> '';
--> statement-breakpoint
ALTER TABLE probation_org_people ADD COLUMN phone_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE probation_org_people ADD COLUMN enterprise_email TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_candidates ADD COLUMN identity_indexed INTEGER NOT NULL DEFAULT 0 CHECK(identity_indexed IN (0,1));
--> statement-breakpoint
CREATE INDEX idx_recruitment_candidates_identity_pending ON recruitment_candidates(account_group_id,id)
  WHERE identity_indexed=0 AND deleted_at='' AND status<>'deleted';
--> statement-breakpoint
CREATE TABLE org_unit_external_links (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_dept_id TEXT NOT NULL,
  external_dept_name TEXT NOT NULL DEFAULT '',
  center_id TEXT NOT NULL DEFAULT '',
  department_id TEXT NOT NULL DEFAULT '',
  match_mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id, id),
  UNIQUE(account_group_id, provider, external_dept_id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_org_unit_external_links_insert AFTER INSERT ON org_unit_external_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_org_unit_external_links_insert BEFORE INSERT ON org_unit_external_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_org_unit_external_links_insert BEFORE INSERT ON org_unit_external_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_org_unit_external_links_update AFTER UPDATE ON org_unit_external_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_org_unit_external_links_update BEFORE UPDATE ON org_unit_external_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_org_unit_external_links_update BEFORE UPDATE ON org_unit_external_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_org_unit_external_links_delete AFTER DELETE ON org_unit_external_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TABLE tenant_integration_mappings (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  integration_key TEXT NOT NULL CHECK(integration_key IN ('feishu_offer_approval','feishu_directory_sync')),
  config_version INTEGER NOT NULL DEFAULT 1 CHECK(config_version > 0),
  mapping_json TEXT NOT NULL CHECK(json_valid(mapping_json)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id, id),
  UNIQUE(account_group_id, integration_key)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tenant_integration_mappings_insert AFTER INSERT ON tenant_integration_mappings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tenant_integration_mappings_insert BEFORE INSERT ON tenant_integration_mappings
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tenant_integration_mappings_insert BEFORE INSERT ON tenant_integration_mappings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tenant_integration_mappings_update AFTER UPDATE ON tenant_integration_mappings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tenant_integration_mappings_update BEFORE UPDATE ON tenant_integration_mappings
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tenant_integration_mappings_update BEFORE UPDATE ON tenant_integration_mappings WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tenant_integration_mappings_delete AFTER DELETE ON tenant_integration_mappings
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TABLE recruitment_candidate_identity_keys (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  candidate_id TEXT NOT NULL,
  key_type TEXT NOT NULL CHECK(key_type IN ('phone','email','id_card_hash','resume_sha256','normalized_name')),
  key_value TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id, candidate_id, key_type, key_value),
  FOREIGN KEY(account_group_id, candidate_id) REFERENCES recruitment_candidates(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_rcik_lookup ON recruitment_candidate_identity_keys(account_group_id, key_type, key_value, candidate_id);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_candidate_identity_keys_insert AFTER INSERT ON recruitment_candidate_identity_keys
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_candidate_identity_keys_insert BEFORE INSERT ON recruitment_candidate_identity_keys
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidate_identity_keys_insert BEFORE INSERT ON recruitment_candidate_identity_keys WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_candidate_identity_keys_update AFTER UPDATE ON recruitment_candidate_identity_keys
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_candidate_identity_keys_update BEFORE UPDATE ON recruitment_candidate_identity_keys
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidate_identity_keys_update BEFORE UPDATE ON recruitment_candidate_identity_keys WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_candidate_identity_keys_delete AFTER DELETE ON recruitment_candidate_identity_keys
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER recruitment_candidate_resume_key_insert AFTER INSERT ON recruitment_documents
WHEN NEW.entity_type='candidate' AND NEW.document_type='resume' AND NEW.deleted_at='' AND NEW.sha256<>''
BEGIN
  INSERT INTO recruitment_candidate_identity_keys(account_group_id,candidate_id,key_type,key_value,created_at)
    SELECT account_group_id,id,'resume_sha256',lower(NEW.sha256),NEW.created_at FROM recruitment_candidates
    WHERE account_group_id=NEW.account_group_id AND id=NEW.entity_id
    ON CONFLICT(account_group_id,candidate_id,key_type,key_value) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER recruitment_candidate_resume_key_update
AFTER UPDATE OF account_group_id,entity_type,entity_id,document_type,deleted_at,sha256 ON recruitment_documents
WHEN (OLD.entity_type='candidate' AND OLD.document_type='resume' AND OLD.sha256<>'')
  OR (NEW.entity_type='candidate' AND NEW.document_type='resume' AND NEW.sha256<>'')
BEGIN
  DELETE FROM recruitment_candidate_identity_keys
    WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.entity_id
      AND OLD.entity_type='candidate' AND OLD.document_type='resume' AND OLD.deleted_at=''
      AND key_type='resume_sha256' AND key_value=lower(OLD.sha256)
      AND NOT EXISTS(SELECT 1 FROM recruitment_documents
        WHERE account_group_id=OLD.account_group_id AND entity_type='candidate' AND entity_id=OLD.entity_id
          AND document_type='resume' AND deleted_at='' AND lower(sha256)=lower(OLD.sha256));
  INSERT INTO recruitment_candidate_identity_keys(account_group_id,candidate_id,key_type,key_value,created_at)
    SELECT account_group_id,id,'resume_sha256',lower(NEW.sha256),NEW.created_at FROM recruitment_candidates
    WHERE account_group_id=NEW.account_group_id AND id=NEW.entity_id
      AND NEW.entity_type='candidate' AND NEW.document_type='resume' AND NEW.deleted_at='' AND NEW.sha256<>''
    ON CONFLICT(account_group_id,candidate_id,key_type,key_value) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER recruitment_candidate_resume_key_delete AFTER DELETE ON recruitment_documents
WHEN OLD.entity_type='candidate' AND OLD.document_type='resume' AND OLD.deleted_at='' AND OLD.sha256<>''
BEGIN
  DELETE FROM recruitment_candidate_identity_keys
    WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.entity_id
      AND key_type='resume_sha256' AND key_value=lower(OLD.sha256)
      AND NOT EXISTS(SELECT 1 FROM recruitment_documents
        WHERE account_group_id=OLD.account_group_id AND entity_type='candidate' AND entity_id=OLD.entity_id
          AND document_type='resume' AND deleted_at='' AND lower(sha256)=lower(OLD.sha256));
END;
--> statement-breakpoint
ALTER TABLE hr_bot_logs ADD COLUMN workflow_type TEXT NOT NULL DEFAULT 'qa'
  CHECK(workflow_type IN ('qa','handoff','supplies','probation','leave','remedy','travel_draft','mail','system'));
--> statement-breakpoint
CREATE INDEX idx_hr_bot_logs_workflow ON hr_bot_logs(account_group_id, workflow_type, occurred_at DESC);
