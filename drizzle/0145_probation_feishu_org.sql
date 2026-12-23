-- One watermark per group also records successful refreshes of an empty authorization scope.
CREATE TABLE probation_org_state (
  account_group_id TEXT PRIMARY KEY NOT NULL REFERENCES account_groups(id),
  hr_app TEXT NOT NULL, web_app TEXT NOT NULL, tenant_key TEXT NOT NULL, observed_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE probation_org_departments (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
  parent_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', leader_id TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0, observed_at INTEGER NOT NULL,
  PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE probation_org_people (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL CHECK(length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
  hr_app TEXT NOT NULL, web_app TEXT NOT NULL, tenant_key TEXT NOT NULL, hr_open_id TEXT NOT NULL,
  union_id TEXT NOT NULL DEFAULT '', tenant_user_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
  leader_id TEXT NOT NULL DEFAULT '',
  department_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(department_ids_json) AND json_type(department_ids_json)='array'),
  observed_at INTEGER NOT NULL,
  PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,hr_open_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX probation_org_people_union ON probation_org_people(account_group_id,union_id) WHERE union_id<>'';
--> statement-breakpoint
CREATE UNIQUE INDEX probation_org_people_user ON probation_org_people(account_group_id,tenant_user_id) WHERE tenant_user_id<>'';
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_state_insert AFTER INSERT ON probation_org_state
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_state_insert BEFORE INSERT ON probation_org_state
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_state_insert BEFORE INSERT ON probation_org_state
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_state_update AFTER UPDATE ON probation_org_state
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_state_update BEFORE UPDATE ON probation_org_state
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_state_update BEFORE UPDATE ON probation_org_state
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_state_delete AFTER DELETE ON probation_org_state
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_departments_insert AFTER INSERT ON probation_org_departments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_departments_insert BEFORE INSERT ON probation_org_departments
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_departments_insert BEFORE INSERT ON probation_org_departments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_departments_update AFTER UPDATE ON probation_org_departments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_departments_update BEFORE UPDATE ON probation_org_departments
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_departments_update BEFORE UPDATE ON probation_org_departments
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_departments_delete AFTER DELETE ON probation_org_departments
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_people_insert AFTER INSERT ON probation_org_people
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_people_insert BEFORE INSERT ON probation_org_people
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_people_insert BEFORE INSERT ON probation_org_people
WHEN EXISTS (SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
  AND locked.object_key IN (SELECT atom FROM json_tree(NEW.department_ids_json)
    WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_people_update AFTER UPDATE ON probation_org_people
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_people_update BEFORE UPDATE ON probation_org_people
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_people_update BEFORE UPDATE ON probation_org_people
WHEN EXISTS (SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
  AND locked.object_key IN (SELECT atom FROM json_tree(NEW.department_ids_json)
    WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_people_delete AFTER DELETE ON probation_org_people
BEGIN
  INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
