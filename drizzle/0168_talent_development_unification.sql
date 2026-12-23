-- 1. 共享岗位技能矩阵与员工技能评估表（彻底分离：标准升版永不清空历史评估）
CREATE TABLE role_skills (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  org_position_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'core',
  required_level TEXT NOT NULL DEFAULT 'L2',
  linked_criterion_id TEXT NOT NULL DEFAULT '',
  needs_review_after_standard_update INTEGER NOT NULL DEFAULT 0 CHECK(needs_review_after_standard_update IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_role_skills_pos ON role_skills(account_group_id, org_position_id, status);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_skills_insert AFTER INSERT ON role_skills
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_skills_insert BEFORE INSERT ON role_skills
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_skills_insert BEFORE INSERT ON role_skills
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_skills_update AFTER UPDATE ON role_skills
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_skills_update BEFORE UPDATE ON role_skills
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_skills_update BEFORE UPDATE ON role_skills
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_skills_delete AFTER DELETE ON role_skills
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

CREATE TABLE employee_skill_assessments (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  role_skill_id TEXT NOT NULL,
  assessed_level TEXT NOT NULL,
  standard_version_at_assess TEXT NOT NULL DEFAULT '',
  evidence_note TEXT NOT NULL DEFAULT '',
  assessed_by TEXT NOT NULL,
  assessed_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  FOREIGN KEY (account_group_id, role_skill_id) REFERENCES role_skills(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_esa_employee ON employee_skill_assessments(account_group_id, employee_id, assessed_at DESC);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_skill_assessments_insert AFTER INSERT ON employee_skill_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_skill_assessments_insert BEFORE INSERT ON employee_skill_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_skill_assessments_insert BEFORE INSERT ON employee_skill_assessments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_skill_assessments_update AFTER UPDATE ON employee_skill_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_skill_assessments_update BEFORE UPDATE ON employee_skill_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_skill_assessments_update BEFORE UPDATE ON employee_skill_assessments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_skill_assessments_delete AFTER DELETE ON employee_skill_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 2. [ADR-11] 统一九宫格评估表（含当前生效态 + 全量周期历史零丢数）
CREATE TABLE talent_nine_box_assessments (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  period_id TEXT NOT NULL DEFAULT '',
  period_label TEXT NOT NULL DEFAULT '',
  performance_band TEXT NOT NULL,
  potential_band TEXT NOT NULL,
  performance_evidence_json TEXT NOT NULL DEFAULT '{}',
  potential_evidence_json TEXT NOT NULL DEFAULT '{}',
  calibration_history_json TEXT NOT NULL DEFAULT '[]',
  is_current INTEGER NOT NULL DEFAULT 0 CHECK(is_current IN (0, 1)),
  source_origin TEXT NOT NULL CHECK(source_origin IN ('standalone_nine_box', 'review_period', 'unified')),
  published_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_nine_box_current_employee
  ON talent_nine_box_assessments(account_group_id, employee_id)
  WHERE is_current = 1;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_nine_box_assessments_insert AFTER INSERT ON talent_nine_box_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_talent_nine_box_assessments_insert BEFORE INSERT ON talent_nine_box_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_nine_box_assessments_insert BEFORE INSERT ON talent_nine_box_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (
      SELECT atom FROM json_tree(NEW.performance_evidence_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.potential_evidence_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.calibration_history_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
    )
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_nine_box_assessments_update AFTER UPDATE ON talent_nine_box_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_talent_nine_box_assessments_update BEFORE UPDATE ON talent_nine_box_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_nine_box_assessments_update BEFORE UPDATE ON talent_nine_box_assessments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (
      SELECT atom FROM json_tree(NEW.performance_evidence_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.potential_evidence_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL
      SELECT atom FROM json_tree(NEW.calibration_history_json)
        WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
    )
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_talent_nine_box_assessments_delete AFTER DELETE ON talent_nine_box_assessments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 3. 统一动态继任关系表
CREATE TABLE tm_succession_assignments (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  period_id TEXT NOT NULL DEFAULT '',
  roster_group TEXT NOT NULL DEFAULT 'successors' CHECK(roster_group IN ('incumbents', 'successors', 'highPotential')),
  readiness TEXT NOT NULL CHECK(readiness IN ('ready', '1_2_years', 'developing', 'emergency')),
  willingness TEXT NOT NULL DEFAULT 'pending' CHECK(willingness IN ('yes', 'no', 'pending')),
  willingness_confirmed_on TEXT NOT NULL DEFAULT '',
  gap_summary TEXT NOT NULL DEFAULT '',
  next_review_on TEXT NOT NULL DEFAULT '',
  is_cross_department INTEGER NOT NULL DEFAULT 0 CHECK(is_cross_department IN (0, 1)),
  is_priority_target INTEGER NOT NULL DEFAULT 0 CHECK(is_priority_target IN (0, 1)),
  is_current INTEGER NOT NULL DEFAULT 1 CHECK(is_current IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived', 'employee_inactive_alert')),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  FOREIGN KEY (account_group_id, role_id) REFERENCES tm_roles(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_tm_succession_current
  ON tm_succession_assignments(account_group_id, role_id, employee_id)
  WHERE is_current = 1;
--> statement-breakpoint
CREATE INDEX idx_tm_succession_employee
  ON tm_succession_assignments(account_group_id, employee_id, is_current);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_succession_assignments_insert AFTER INSERT ON tm_succession_assignments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_succession_assignments_insert BEFORE INSERT ON tm_succession_assignments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_succession_assignments_insert BEFORE INSERT ON tm_succession_assignments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_succession_assignments_update AFTER UPDATE ON tm_succession_assignments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_succession_assignments_update BEFORE UPDATE ON tm_succession_assignments
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_succession_assignments_update BEFORE UPDATE ON tm_succession_assignments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_succession_assignments_delete AFTER DELETE ON tm_succession_assignments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 4. [ADR-02 / ADR-11] 统一员工发展计划与培养行动表（合并任职资格 IDP + 人才地图继任行动）
CREATE TABLE employee_development_plans (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('qualification_review', 'succession_plan', 'manual')),
  source_id TEXT NOT NULL DEFAULT '',
  target_org_position_id TEXT NOT NULL DEFAULT '',
  target_level TEXT NOT NULL DEFAULT '',
  strategy_code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'active', 'completed', 'archived')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_edp_employee ON employee_development_plans(account_group_id, employee_id, status);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_plans_insert AFTER INSERT ON employee_development_plans
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_development_plans_insert BEFORE INSERT ON employee_development_plans
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_development_plans_insert BEFORE INSERT ON employee_development_plans
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_plans_update AFTER UPDATE ON employee_development_plans
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_development_plans_update BEFORE UPDATE ON employee_development_plans
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_development_plans_update BEFORE UPDATE ON employee_development_plans
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_plans_delete AFTER DELETE ON employee_development_plans
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

CREATE TABLE employee_development_actions (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  task_title TEXT NOT NULL,
  acceptance_criteria TEXT NOT NULL DEFAULT '',
  assignee_user_id TEXT NOT NULL DEFAULT '',
  reviewer_user_id TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL DEFAULT '',
  communicated INTEGER NOT NULL DEFAULT 0 CHECK(communicated IN (0, 1)),
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
  evidence_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'submitted', 'signed', 'cancelled')),
  signed_by_user_id TEXT NOT NULL DEFAULT '',
  signed_at TEXT NOT NULL DEFAULT '',
  sign_note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_group_id, id),
  FOREIGN KEY (account_group_id, plan_id) REFERENCES employee_development_plans(account_group_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_eda_employee_open ON employee_development_actions(account_group_id, employee_id, communicated, status);
--> statement-breakpoint
CREATE INDEX idx_eda_reviewer ON employee_development_actions(account_group_id, reviewer_user_id, status);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_actions_insert AFTER INSERT ON employee_development_actions
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_development_actions_insert BEFORE INSERT ON employee_development_actions
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_development_actions_insert BEFORE INSERT ON employee_development_actions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_actions_update AFTER UPDATE ON employee_development_actions
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_employee_development_actions_update BEFORE UPDATE ON employee_development_actions
WHEN EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_development_actions_update BEFORE UPDATE ON employee_development_actions
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_employee_development_actions_delete AFTER DELETE ON employee_development_actions
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
    ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint

-- 账号侧写入、主档导入和试用期结案均经过同一员工状态转换。
CREATE TRIGGER tm_succession_employee_departure AFTER UPDATE OF employment_status ON employee_records
WHEN OLD.employment_status NOT IN ('leave','terminated') AND NEW.employment_status IN ('leave','terminated')
BEGIN
  UPDATE tm_succession_assignments SET status='employee_inactive_alert'
    WHERE account_group_id=NEW.account_group_id AND employee_id=NEW.id AND is_current=1 AND status='active';
END;
--> statement-breakpoint
CREATE TRIGGER tm_succession_employee_transfer AFTER UPDATE OF center_id,department_id ON employee_records
WHEN NEW.center_id<>OLD.center_id OR NEW.department_id<>OLD.department_id
BEGIN
  UPDATE tm_succession_assignments SET is_cross_department=(
    SELECT role.center_id<>NEW.center_id OR role.department_id<>NEW.department_id
    FROM tm_roles role WHERE role.account_group_id=NEW.account_group_id AND role.id=tm_succession_assignments.role_id
  ) WHERE account_group_id=NEW.account_group_id AND employee_id=NEW.id AND is_current=1;
END;
--> statement-breakpoint
CREATE TRIGGER tm_succession_gap_insert AFTER INSERT ON tm_succession_assignments
WHEN NEW.is_current=1 AND NEW.status='employee_inactive_alert'
BEGIN
  INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,source_type,source_id,title,detail,priority,created_at,updated_at)
  SELECT NEW.account_group_id,'succession-gap:' || json_array(NEW.account_group_id,NEW.id,owner.id),
    NEW.updated_by,owner.username,'task','succession_gap',NEW.id,'继任缺口：' || role.title,
    '继任人已离职，请复核后备安排。','high',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM tm_roles role
  JOIN forge_users owner ON owner.username=role.owner_username COLLATE NOCASE AND owner.status='active'
  WHERE role.account_group_id=NEW.account_group_id AND role.id=NEW.role_id
    AND (owner.platform_role='platform_owner' OR EXISTS(
      SELECT 1 FROM account_group_memberships m
      WHERE m.account_group_id=role.account_group_id AND m.user_id=owner.id AND m.status='active' AND m.role<>'visitor'
    ))
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=owner.id AND reset.resolved_at='')
  ON CONFLICT DO NOTHING;
  UPDATE forge_user_summaries SET is_stale=1
    WHERE account_group_id=NEW.account_group_id AND changes()>0
      AND username=(SELECT owner_username FROM tm_roles WHERE account_group_id=NEW.account_group_id AND id=NEW.role_id) COLLATE NOCASE;
END;
--> statement-breakpoint
CREATE TRIGGER tm_succession_gap_update AFTER UPDATE ON tm_succession_assignments
WHEN NEW.is_current=1 AND NEW.status='employee_inactive_alert' AND (OLD.is_current=0 OR OLD.status<>'employee_inactive_alert')
BEGIN
  INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,source_type,source_id,title,detail,priority,created_at,updated_at)
  SELECT NEW.account_group_id,'succession-gap:' || json_array(NEW.account_group_id,NEW.id,owner.id),
    NEW.updated_by,owner.username,'task','succession_gap',NEW.id,'继任缺口：' || role.title,
    '继任人已离职，请复核后备安排。','high',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM tm_roles role
  JOIN forge_users owner ON owner.username=role.owner_username COLLATE NOCASE AND owner.status='active'
  WHERE role.account_group_id=NEW.account_group_id AND role.id=NEW.role_id
    AND (owner.platform_role='platform_owner' OR EXISTS(
      SELECT 1 FROM account_group_memberships m
      WHERE m.account_group_id=role.account_group_id AND m.user_id=owner.id AND m.status='active' AND m.role<>'visitor'
    ))
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=owner.id AND reset.resolved_at='')
  ON CONFLICT DO NOTHING;
  UPDATE forge_user_summaries SET is_stale=1
    WHERE account_group_id=NEW.account_group_id AND changes()>0
      AND username=(SELECT owner_username FROM tm_roles WHERE account_group_id=NEW.account_group_id AND id=NEW.role_id) COLLATE NOCASE;
END;
--> statement-breakpoint
UPDATE forge_user_summaries SET is_stale=1
WHERE is_stale=0 AND NOT EXISTS (
  SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=forge_user_summaries.account_group_id
);
