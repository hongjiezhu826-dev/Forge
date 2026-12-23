CREATE TABLE role_standards (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  org_position_id TEXT,
  center_id TEXT, center_name TEXT, department_id TEXT, department_name TEXT,
  owner_name TEXT, job_family TEXT NOT NULL, position TEXT NOT NULL,
  sequence_code TEXT, sequence_name TEXT, source_name TEXT, source_note TEXT,
  version TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','published','retired')),
  attachments_json TEXT NOT NULL CHECK(json_type(attachments_json)='array'),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX idx_role_standards_pos_status ON role_standards(account_group_id,org_position_id,status);
--> statement-breakpoint
CREATE INDEX idx_role_standards_published_pos_ver ON role_standards(account_group_id,org_position_id,updated_at DESC,version DESC,id) WHERE status='published';
--> statement-breakpoint
CREATE TABLE role_standard_levels (
  account_group_id TEXT NOT NULL, standard_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
  level TEXT NOT NULL, summary TEXT NOT NULL, title TEXT, decision_grade INTEGER, decision_scope TEXT,
  qualification_code TEXT, qualification_name TEXT, applicable_job_levels_json TEXT,
  PRIMARY KEY(account_group_id,standard_id,ordinal),
  FOREIGN KEY(account_group_id,standard_id) REFERENCES role_standards(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE role_standard_criteria (
  account_group_id TEXT NOT NULL, standard_id TEXT NOT NULL, level_ordinal INTEGER NOT NULL, ordinal INTEGER NOT NULL,
  id TEXT, draft_group_id TEXT, category TEXT, group_code TEXT, dimension TEXT, code TEXT, name TEXT,
  description TEXT NOT NULL, evidence TEXT,
  PRIMARY KEY(account_group_id,standard_id,level_ordinal,ordinal),
  FOREIGN KEY(account_group_id,standard_id,level_ordinal) REFERENCES role_standard_levels(account_group_id,standard_id,ordinal) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX idx_role_standard_criteria_std ON role_standard_criteria(account_group_id,standard_id,category,group_code);
--> statement-breakpoint
CREATE TABLE role_jd_versions (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
  org_position_id TEXT, recruitment_position_id TEXT, title TEXT NOT NULL, content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK(status IN ('draft','published','retired')), updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id),
  CHECK(org_position_id IS NOT NULL OR recruitment_position_id IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX idx_role_jd_org_pos ON role_jd_versions(account_group_id,org_position_id,status,version DESC);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standards_insert AFTER INSERT ON role_standards
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standards_insert BEFORE INSERT ON role_standards
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standards_insert BEFORE INSERT ON role_standards WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom FROM json_tree(NEW.attachments_json)
      WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standards_update AFTER UPDATE ON role_standards
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standards_update BEFORE UPDATE ON role_standards
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standards_update BEFORE UPDATE ON role_standards WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom FROM json_tree(NEW.attachments_json)
      WHERE type='text' AND key IN ('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standards_delete AFTER DELETE ON role_standards
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_levels_insert AFTER INSERT ON role_standard_levels
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standard_levels_insert BEFORE INSERT ON role_standard_levels
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standard_levels_insert BEFORE INSERT ON role_standard_levels WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_levels_update AFTER UPDATE ON role_standard_levels
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standard_levels_update BEFORE UPDATE ON role_standard_levels
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standard_levels_update BEFORE UPDATE ON role_standard_levels WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_levels_delete AFTER DELETE ON role_standard_levels
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_criteria_insert AFTER INSERT ON role_standard_criteria
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standard_criteria_insert BEFORE INSERT ON role_standard_criteria
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standard_criteria_insert BEFORE INSERT ON role_standard_criteria WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_criteria_update AFTER UPDATE ON role_standard_criteria
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_standard_criteria_update BEFORE UPDATE ON role_standard_criteria
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_standard_criteria_update BEFORE UPDATE ON role_standard_criteria WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_standard_criteria_delete AFTER DELETE ON role_standard_criteria
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_jd_versions_insert AFTER INSERT ON role_jd_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_jd_versions_insert BEFORE INSERT ON role_jd_versions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_jd_versions_insert BEFORE INSERT ON role_jd_versions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_jd_versions_update AFTER UPDATE ON role_jd_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_role_jd_versions_update BEFORE UPDATE ON role_jd_versions
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_role_jd_versions_update BEFORE UPDATE ON role_jd_versions WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_role_jd_versions_delete AFTER DELETE ON role_jd_versions
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
DROP VIEW IF EXISTS recruitment_position_qualification_standards;
--> statement-breakpoint
DROP VIEW IF EXISTS org_role_qualification_standards;
--> statement-breakpoint
CREATE VIEW org_role_qualification_standards AS
WITH published AS (
  SELECT s.*,row_number() OVER(PARTITION BY s.account_group_id,s.org_position_id ORDER BY s.updated_at DESC,
    CAST(ltrim(s.version,'Vv') AS INTEGER) DESC,CAST(substr(s.version,instr(s.version,'.')+1) AS INTEGER) DESC,s.id DESC) ranking
  FROM role_standards s WHERE s.status='published' AND s.org_position_id IS NOT NULL
), legacy AS (
  SELECT w.account_group_id,e.value doc,
    count(*) OVER(PARTITION BY w.account_group_id,json_extract(e.value,'$.id'),json_extract(e.value,'$.version')) copies,
    row_number() OVER(PARTITION BY w.account_group_id,json_extract(e.value,'$.positionId')
      ORDER BY json_extract(e.value,'$.updatedAt') DESC,e.key) ranking
  FROM qualification_workspaces w,json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.standards') e
  WHERE w.username='__qualification_shared__' AND e.type='object' AND json_extract(e.value,'$.status')='published'
), sources AS (
  SELECT p.account_group_id,p.id org_position_id,r.id role_id,p.center_id,p.department_id,
    json_object('id',s.id,'version',s.version,'orgPositionId',p.id,'centerId',p.center_id,'departmentId',p.department_id,'title',s.position,
      'requirements',json((SELECT json_group_array(line) FROM (
        SELECT DISTINCT CASE WHEN trim(l.level)='' THEN '' ELSE trim(l.level)||' · ' END ||
          trim(coalesce(c.description,l.summary)) AS line
        FROM role_standard_levels l LEFT JOIN role_standard_criteria c ON c.account_group_id=l.account_group_id
          AND c.standard_id=l.standard_id AND c.level_ordinal=l.ordinal AND trim(c.description)<>''
        WHERE l.account_group_id=s.account_group_id AND l.standard_id=s.id AND trim(coalesce(c.description,l.summary))<>''
        ORDER BY l.ordinal,c.ordinal)))) snapshot
  FROM published s JOIN forge_organization_options p ON p.account_group_id=s.account_group_id AND p.id=s.org_position_id AND p.kind='position' AND p.status='active'
  LEFT JOIN tm_roles r ON r.account_group_id=p.account_group_id AND r.org_position_id=p.id
  WHERE s.ranking=1
  UNION ALL
  -- Before a position is migrated, retain its explicitly approved talent-map binding.
  SELECT p.account_group_id,p.id,CASE WHEN json_type(v.snapshot_json,'$.qualificationStandard')='object' THEN r.id END,p.center_id,p.department_id,
    json_object('id',json_extract(h.doc,'$.id'),'version',json_extract(h.doc,'$.version'),'orgPositionId',p.id,
      'centerId',p.center_id,'departmentId',p.department_id,'title',json_extract(h.doc,'$.position'),
      'requirements',json((SELECT json_group_array(line) FROM (
        SELECT DISTINCT CASE WHEN trim(json_extract(l.value,'$.level'))<>'' THEN trim(json_extract(l.value,'$.level'))||' · ' ELSE '' END ||
          trim(coalesce(json_extract(c.value,'$.description'),json_extract(l.value,'$.summary'))) AS line
        FROM json_each(h.doc,'$.levels') l LEFT JOIN json_each(l.value,'$.requirements') c ON trim(json_extract(c.value,'$.description'))<>''
        WHERE trim(coalesce(json_extract(c.value,'$.description'),json_extract(l.value,'$.summary')))<>''
        ORDER BY l.key,c.key)))) snapshot
  FROM legacy h JOIN forge_organization_options p ON p.account_group_id=h.account_group_id AND p.id=json_extract(h.doc,'$.positionId')
    AND p.center_id=json_extract(h.doc,'$.centerId') AND p.department_id=json_extract(h.doc,'$.departmentId') AND p.kind='position' AND p.status='active'
  LEFT JOIN tm_roles r ON r.account_group_id=p.account_group_id AND r.org_position_id=p.id
  LEFT JOIN tm_role_versions v ON v.account_group_id=r.account_group_id AND v.role_id=r.id AND v.version=r.version
  WHERE h.copies=1 AND NOT EXISTS(SELECT 1 FROM role_standards s WHERE s.account_group_id=p.account_group_id
    AND (s.id=json_extract(h.doc,'$.id') OR (s.org_position_id=p.id AND s.status='published')))
    AND ((json_extract(v.snapshot_json,'$.qualificationStandard.orgPositionId')=p.id
      AND json_extract(v.snapshot_json,'$.qualificationStandard.centerId')=p.center_id
      AND json_extract(v.snapshot_json,'$.qualificationStandard.departmentId')=p.department_id
      AND json_extract(v.snapshot_json,'$.qualificationStandard.id')=json_extract(h.doc,'$.id')
      AND json_extract(v.snapshot_json,'$.qualificationStandard.version')=json_extract(h.doc,'$.version'))
    OR (json_extract(v.snapshot_json,'$.qualificationStandard.id') IS NULL AND h.ranking=1))
)
SELECT s.* FROM sources s
JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.center_id=s.center_id AND d.kind='department' AND d.status='active'
JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active';
--> statement-breakpoint
CREATE VIEW recruitment_position_qualification_standards AS
SELECT p.account_group_id,p.id position_id,s.snapshot FROM recruitment_positions p
JOIN org_role_qualification_standards s ON s.account_group_id=p.account_group_id AND s.org_position_id=p.org_position_id
UNION ALL
SELECT p.account_group_id,p.id,s.snapshot FROM recruitment_positions p
JOIN tm_role_positions l ON l.account_group_id=p.account_group_id AND l.position_id=p.id
JOIN org_role_qualification_standards s ON s.account_group_id=l.account_group_id AND s.role_id=l.role_id
WHERE p.org_position_id='' AND p.org_standard_unbound=0 AND NOT EXISTS(SELECT 1 FROM tm_role_positions other WHERE other.account_group_id=l.account_group_id AND other.position_id=l.position_id AND other.role_id<>l.role_id);
