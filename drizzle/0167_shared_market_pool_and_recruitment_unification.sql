-- 1. 租户级共享目标对标公司库（以 normalized_company_key 唯一去重）
CREATE TABLE shared_target_companies (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  normalized_company_key TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  industry TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  scale_label TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  research_cache_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  UNIQUE (account_group_id, normalized_company_key)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_target_companies_insert AFTER INSERT ON shared_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_shared_target_companies_insert BEFORE INSERT ON shared_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_shared_target_companies_insert BEFORE INSERT ON shared_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (
      SELECT atom FROM json_tree(NEW.aliases_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.research_cache_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
    )
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_target_companies_update AFTER UPDATE ON shared_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_shared_target_companies_update BEFORE UPDATE ON shared_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_shared_target_companies_update BEFORE UPDATE ON shared_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (
      SELECT atom FROM json_tree(NEW.aliases_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.research_cache_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
    )
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_target_companies_delete AFTER DELETE ON shared_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 2. 关键岗位/招聘岗位 <-> 共享对标公司多对多关联表
CREATE TABLE role_target_companies (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  role_id TEXT NOT NULL DEFAULT '',
  org_position_id TEXT NOT NULL DEFAULT '',
  company_id TEXT NOT NULL,
  target_title TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 3),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  FOREIGN KEY (account_group_id, company_id) REFERENCES shared_target_companies(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_rtc_company ON role_target_companies(account_group_id, company_id);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_target_companies_insert AFTER INSERT ON role_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_target_companies_insert BEFORE INSERT ON role_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_target_companies_insert BEFORE INSERT ON role_target_companies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_target_companies_update AFTER UPDATE ON role_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_target_companies_update BEFORE UPDATE ON role_target_companies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_target_companies_update BEFORE UPDATE ON role_target_companies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_target_companies_delete AFTER DELETE ON role_target_companies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 3. 共享外部联系人与内推人脉库（整合 tm_company_contacts 与 tm_referral_contacts）
CREATE TABLE shared_external_contacts (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  company_id TEXT NOT NULL DEFAULT '',
  org_position_id TEXT NOT NULL DEFAULT '',
  contact_kind TEXT NOT NULL CHECK(contact_kind IN ('company_contact', 'referral', 'hunter')),
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  contact_info TEXT NOT NULL DEFAULT '',
  relationship_note TEXT NOT NULL DEFAULT '',
  owner_username TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_external_contacts_insert AFTER INSERT ON shared_external_contacts
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_shared_external_contacts_insert BEFORE INSERT ON shared_external_contacts
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_shared_external_contacts_insert BEFORE INSERT ON shared_external_contacts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_external_contacts_update AFTER UPDATE ON shared_external_contacts
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_shared_external_contacts_update BEFORE UPDATE ON shared_external_contacts
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_shared_external_contacts_update BEFORE UPDATE ON shared_external_contacts
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_shared_external_contacts_delete AFTER DELETE ON shared_external_contacts
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 4. 候选人结构化履历索引表（取代 companyPeople.ts 60 条分页正则全表扫描）
CREATE TABLE candidate_work_experiences (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  company_id TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL,
  normalized_company_key TEXT NOT NULL,
  job_title TEXT NOT NULL DEFAULT '',
  start_ym TEXT NOT NULL DEFAULT '',
  end_ym TEXT NOT NULL DEFAULT '',
  is_current INTEGER NOT NULL DEFAULT 0 CHECK(is_current IN (0, 1)),
  source_kind TEXT NOT NULL CHECK(source_kind IN ('resume_confirmed', 'intake', 'mail_parsed', 'sourcing', 'manual')),
  source_doc_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  FOREIGN KEY (account_group_id, candidate_id) REFERENCES recruitment_candidates(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_cwe_company_lookup
  ON candidate_work_experiences(account_group_id, normalized_company_key, candidate_id);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_candidate_work_experiences_insert AFTER INSERT ON candidate_work_experiences
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_candidate_work_experiences_insert BEFORE INSERT ON candidate_work_experiences
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_candidate_work_experiences_insert BEFORE INSERT ON candidate_work_experiences
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_candidate_work_experiences_update AFTER UPDATE ON candidate_work_experiences
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_candidate_work_experiences_update BEFORE UPDATE ON candidate_work_experiences
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_candidate_work_experiences_update BEFORE UPDATE ON candidate_work_experiences
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_candidate_work_experiences_delete AFTER DELETE ON candidate_work_experiences
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 5. 全站共享触达合规/勿联策略表（升级 tm_contact_blocks，双向拦截招聘与人才地图）
CREATE TABLE talent_contact_policies (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  candidate_id TEXT NOT NULL DEFAULT '',
  lead_id TEXT NOT NULL DEFAULT '',
  identity_key_type TEXT NOT NULL DEFAULT '' CHECK(identity_key_type IN ('', 'phone', 'email')),
  identity_key_value TEXT NOT NULL DEFAULT '',
  policy_status TEXT NOT NULL CHECK(policy_status IN ('allowed', 'cooldown', 'do_not_contact')),
  cooldown_until TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  source_module TEXT NOT NULL CHECK(source_module IN ('talent_map', 'recruitment')),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_tcp_candidate ON talent_contact_policies(account_group_id, candidate_id) WHERE candidate_id <> '';
--> statement-breakpoint
CREATE INDEX idx_tcp_identity ON talent_contact_policies(account_group_id, identity_key_type, identity_key_value) WHERE identity_key_value <> '';
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_contact_policies_insert AFTER INSERT ON talent_contact_policies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_talent_contact_policies_insert BEFORE INSERT ON talent_contact_policies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_contact_policies_insert BEFORE INSERT ON talent_contact_policies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_contact_policies_update AFTER UPDATE ON talent_contact_policies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_talent_contact_policies_update BEFORE UPDATE ON talent_contact_policies
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_contact_policies_update BEFORE UPDATE ON talent_contact_policies
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_contact_policies_delete AFTER DELETE ON talent_contact_policies
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 6. 人才地图移交单绑定招聘岗位与需求
ALTER TABLE tm_handoffs ADD COLUMN recruitment_position_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE tm_handoffs ADD COLUMN recruitment_requisition_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE tm_handoffs ADD COLUMN synced_recruitment_status TEXT NOT NULL DEFAULT '';
--> statement-breakpoint

-- 7. [ADR-05] Offer 交付表统一承载「飞书线上交付」与「线下补录」双模式
ALTER TABLE recruitment_offer_deliveries ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'feishu_native'
  CHECK(delivery_mode IN ('feishu_native', 'offline_recorded'));
--> statement-breakpoint
ALTER TABLE recruitment_offer_deliveries ADD COLUMN offline_evidence_doc_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint

-- 8. [ADR-06] 入职特批豁免背调撤回审计列
ALTER TABLE recruitment_applications ADD COLUMN bg_check_override_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_applications ADD COLUMN bg_check_override_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE recruitment_ai_analysis_runs ADD COLUMN source_kind TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX idx_cwe_candidate ON candidate_work_experiences(account_group_id, candidate_id, source_kind, source_doc_id);
--> statement-breakpoint
CREATE INDEX idx_tcp_lead ON talent_contact_policies(account_group_id, lead_id) WHERE lead_id <> '';
--> statement-breakpoint
CREATE INDEX idx_tmh_requisition ON tm_handoffs(account_group_id, recruitment_requisition_id) WHERE recruitment_requisition_id <> '';
--> statement-breakpoint
CREATE TRIGGER sync_talent_map_requisition_status AFTER UPDATE OF status ON recruitment_requisitions
WHEN NEW.status<>OLD.status
BEGIN
  UPDATE tm_handoffs SET synced_recruitment_status=NEW.status
    WHERE account_group_id=NEW.account_group_id AND recruitment_requisition_id<>'' AND recruitment_requisition_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER talent_contact_legacy_block_insert AFTER INSERT ON tm_contact_blocks
WHEN NEW.candidate_id<>'' AND NOT EXISTS (
  SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=NEW.account_group_id
    AND p.candidate_id=NEW.candidate_id AND p.policy_status='do_not_contact'
)
BEGIN
  INSERT INTO talent_contact_policies(account_group_id,id,candidate_id,policy_status,reason,source_module,updated_by,updated_at)
    VALUES(NEW.account_group_id,'legacy-tm-block:'||NEW.candidate_id,NEW.candidate_id,'do_not_contact','人才地图勿联记录','talent_map','',NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER talent_contact_legacy_block_delete AFTER DELETE ON tm_contact_blocks
BEGIN
  DELETE FROM talent_contact_policies WHERE account_group_id=OLD.account_group_id AND id='legacy-tm-block:'||OLD.candidate_id;
END;
--> statement-breakpoint
CREATE TRIGGER phase3_candidate_merged AFTER INSERT ON recruitment_audit_events
WHEN NEW.action='merge_external_registration' AND NEW.entity_type='candidate' AND json_valid(NEW.metadata)
  AND NEW.entity_id<>json_extract(NEW.metadata,'$.targetCandidateId')
  AND EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=NEW.account_group_id
    AND c.id=json_extract(NEW.metadata,'$.targetCandidateId') AND c.deleted_at='')
BEGIN
  UPDATE candidate_work_experiences SET candidate_id=json_extract(NEW.metadata,'$.targetCandidateId'),updated_at=NEW.created_at
    WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id;
  UPDATE talent_contact_policies SET candidate_id=json_extract(NEW.metadata,'$.targetCandidateId'),updated_at=NEW.created_at
    WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id AND id<>'legacy-tm-block:'||NEW.entity_id;
  UPDATE person_lifecycle_links SET candidate_id=json_extract(NEW.metadata,'$.targetCandidateId'),updated_at=NEW.created_at,
    application_id=coalesce(nullif(application_id,nullif(json_extract(NEW.metadata,'$.applicationId'),'')),
      nullif(json_extract(NEW.metadata,'$.reusedApplicationId'),''),application_id)
    WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id AND lead_id<>'';
END;
--> statement-breakpoint
CREATE TRIGGER phase3_candidate_purged AFTER DELETE ON recruitment_candidates
BEGIN
  DELETE FROM talent_contact_policies WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id;
  DELETE FROM person_lifecycle_links WHERE account_group_id=OLD.account_group_id AND candidate_id=OLD.id AND lead_id<>'';
END;
