CREATE TABLE person_lifecycle_links (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  lead_id TEXT NOT NULL DEFAULT '',
  candidate_id TEXT NOT NULL DEFAULT '',
  application_id TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL DEFAULT '',
  probation_case_id TEXT NOT NULL DEFAULT '',
  qualification_employee_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_pll_candidate ON person_lifecycle_links(account_group_id, candidate_id) WHERE candidate_id <> '';
--> statement-breakpoint
CREATE INDEX idx_pll_employee ON person_lifecycle_links(account_group_id, employee_id) WHERE employee_id <> '';
--> statement-breakpoint
CREATE INDEX idx_pll_probation ON person_lifecycle_links(account_group_id, probation_case_id) WHERE probation_case_id <> '';
--> statement-breakpoint
CREATE TRIGGER deletion_revision_person_lifecycle_links_insert AFTER INSERT ON person_lifecycle_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_person_lifecycle_links_insert BEFORE INSERT ON person_lifecycle_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_person_lifecycle_links_insert BEFORE INSERT ON person_lifecycle_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_person_lifecycle_links_update AFTER UPDATE ON person_lifecycle_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_person_lifecycle_links_update BEFORE UPDATE ON person_lifecycle_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_person_lifecycle_links_update BEFORE UPDATE ON person_lifecycle_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_person_lifecycle_links_delete AFTER DELETE ON person_lifecycle_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint

-- 2. [ADR-09] 跨模块统一证据引用层（只存指针与脱敏摘要，绝不泄露薪资/敏感附件）
CREATE TABLE hr_evidence_links (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  target_module TEXT NOT NULL CHECK(target_module IN ('probation', 'qualification', 'talent_map', 'recruitment', 'idp')),
  target_entity_id TEXT NOT NULL,
  source_module TEXT NOT NULL CHECK(source_module IN ('recruitment', 'probation', 'qualification', 'talent_map')),
  source_entity_type TEXT NOT NULL,
  source_entity_id TEXT NOT NULL,
  source_version TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'hr_only' CHECK(visibility IN ('hr_only', 'manager_summary', 'self_visible')),
  hidden_by_hr INTEGER NOT NULL DEFAULT 0 CHECK(hidden_by_hr IN (0, 1)),
  label TEXT NOT NULL,
  summary_excerpt TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_hr_evidence_target
  ON hr_evidence_links(account_group_id, target_module, target_entity_id, hidden_by_hr);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_evidence_links_insert AFTER INSERT ON hr_evidence_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_evidence_links_insert BEFORE INSERT ON hr_evidence_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_evidence_links_insert BEFORE INSERT ON hr_evidence_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_evidence_links_update AFTER UPDATE ON hr_evidence_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_evidence_links_update BEFORE UPDATE ON hr_evidence_links
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_evidence_links_update BEFORE UPDATE ON hr_evidence_links WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_evidence_links_delete AFTER DELETE ON hr_evidence_links
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint

-- 3. 招聘入职 -> 试用期自动预建档队列（绝不存储薪资字段）
CREATE TABLE probation_intake_queue (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  source_application_id TEXT NOT NULL DEFAULT '',
  source_offer_delivery_id TEXT NOT NULL DEFAULT '',
  org_position_id TEXT NOT NULL DEFAULT '',
  suggested_starts_on TEXT NOT NULL DEFAULT '',
  suggested_ends_on TEXT NOT NULL DEFAULT '',
  suggested_probation_months INTEGER NOT NULL DEFAULT 3,
  suggested_manager_user_id TEXT NOT NULL DEFAULT '',
  suggested_manager_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'converted', 'dismissed')),
  probation_case_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  UNIQUE (account_group_id, employee_id, source_application_id)
);
--> statement-breakpoint
CREATE INDEX idx_probation_intake_pending
  ON probation_intake_queue(account_group_id, status, suggested_starts_on);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_intake_queue_insert AFTER INSERT ON probation_intake_queue
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_intake_queue_insert BEFORE INSERT ON probation_intake_queue
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_intake_queue_insert BEFORE INSERT ON probation_intake_queue WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_intake_queue_update AFTER UPDATE ON probation_intake_queue
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_intake_queue_update BEFORE UPDATE ON probation_intake_queue
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_intake_queue_update BEFORE UPDATE ON probation_intake_queue WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_intake_queue_delete AFTER DELETE ON probation_intake_queue
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint

-- 4. [ADR-10] 招聘入职后质量回流表（供质量看板与关键岗预警，不反改 filled_headcount）
CREATE TABLE recruitment_hire_outcomes (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  position_id TEXT NOT NULL DEFAULT '',
  requisition_id TEXT NOT NULL DEFAULT '',
  org_position_id TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL,
  probation_case_id TEXT NOT NULL DEFAULT '',
  channel_source TEXT NOT NULL DEFAULT '',
  interviewer_usernames_json TEXT NOT NULL DEFAULT '[]',
  hired_on TEXT NOT NULL,
  probation_outcome TEXT NOT NULL DEFAULT 'in_progress'
    CHECK(probation_outcome IN ('in_progress', 'regularized', 'extended', 'not_passed', 'resigned_in_probation', 'manual_closed')),
  probation_decided_at TEXT NOT NULL DEFAULT '',
  retention_days INTEGER NOT NULL DEFAULT 0,
  first_qualification_level TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  UNIQUE (account_group_id, application_id)
);
--> statement-breakpoint
CREATE INDEX idx_hire_outcomes_analytics
  ON recruitment_hire_outcomes(account_group_id, probation_outcome, hired_on);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_hire_outcomes_insert AFTER INSERT ON recruitment_hire_outcomes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_hire_outcomes_insert BEFORE INSERT ON recruitment_hire_outcomes
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_hire_outcomes_insert BEFORE INSERT ON recruitment_hire_outcomes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_hire_outcomes_update AFTER UPDATE ON recruitment_hire_outcomes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_hire_outcomes_update BEFORE UPDATE ON recruitment_hire_outcomes
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_hire_outcomes_update BEFORE UPDATE ON recruitment_hire_outcomes WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_hire_outcomes_delete AFTER DELETE ON recruitment_hire_outcomes
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint

-- 5. [BOT-ADR-07] 假期余额网页一键上传快照表（替代 SSH 命令行导入，严格配齐 7 个删除围栏触发器）
CREATE TABLE hr_bot_leave_balance_snapshots (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  exported_at TEXT NOT NULL,
  source_file_name TEXT NOT NULL DEFAULT '',
  -- The bot's wire format includes the digest of the uploaded workbook.
  source_sha256 TEXT NOT NULL DEFAULT '',
  row_count INTEGER NOT NULL DEFAULT 0 CHECK(row_count >= 0),
  is_current INTEGER NOT NULL DEFAULT 1 CHECK(is_current IN (0, 1)),
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_hr_bot_lbs_current
  ON hr_bot_leave_balance_snapshots(account_group_id, is_current, version DESC);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_snapshots_insert AFTER INSERT ON hr_bot_leave_balance_snapshots
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_leave_balance_snapshots_insert BEFORE INSERT ON hr_bot_leave_balance_snapshots
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_leave_balance_snapshots_insert BEFORE INSERT ON hr_bot_leave_balance_snapshots WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_snapshots_update AFTER UPDATE ON hr_bot_leave_balance_snapshots
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_leave_balance_snapshots_update BEFORE UPDATE ON hr_bot_leave_balance_snapshots
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_leave_balance_snapshots_update BEFORE UPDATE ON hr_bot_leave_balance_snapshots WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_snapshots_delete AFTER DELETE ON hr_bot_leave_balance_snapshots
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TABLE hr_bot_leave_balance_rows (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  snapshot_id TEXT NOT NULL,
  feishu_user_id TEXT NOT NULL,
  employee_no TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  balances_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (account_group_id, snapshot_id, feishu_user_id),
  FOREIGN KEY (account_group_id, snapshot_id)
    REFERENCES hr_bot_leave_balance_snapshots(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_rows_insert AFTER INSERT ON hr_bot_leave_balance_rows
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_leave_balance_rows_insert BEFORE INSERT ON hr_bot_leave_balance_rows
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_leave_balance_rows_insert BEFORE INSERT ON hr_bot_leave_balance_rows WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_rows_update AFTER UPDATE ON hr_bot_leave_balance_rows
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_hr_bot_leave_balance_rows_update BEFORE UPDATE ON hr_bot_leave_balance_rows
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_hr_bot_leave_balance_rows_update BEFORE UPDATE ON hr_bot_leave_balance_rows WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_hr_bot_leave_balance_rows_delete AFTER DELETE ON hr_bot_leave_balance_rows
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
