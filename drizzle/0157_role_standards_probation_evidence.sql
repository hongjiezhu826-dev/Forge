ALTER TABLE recruitment_applications ADD COLUMN qualification_standard_snapshot TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE qualification_review_cases ADD COLUMN probation_evidence TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE VIEW org_role_qualification_standards AS
SELECT r.account_group_id,r.org_position_id,r.id role_id,p.center_id,p.department_id,
       json_extract(v.snapshot_json,'$.qualificationStandard') snapshot
FROM tm_roles r JOIN tm_role_versions v ON v.account_group_id=r.account_group_id AND v.role_id=r.id AND v.version=r.version
JOIN forge_organization_options p ON p.account_group_id=r.account_group_id AND p.id=r.org_position_id AND p.kind='position' AND p.status='active'
JOIN forge_organization_options d ON d.account_group_id=p.account_group_id AND d.id=p.department_id AND d.center_id=p.center_id AND d.kind='department' AND d.status='active'
JOIN forge_organization_options c ON c.account_group_id=p.account_group_id AND c.id=p.center_id AND c.kind='center' AND c.status='active'
WHERE json_type(v.snapshot_json,'$.qualificationStandard')='object'
  AND json_extract(v.snapshot_json,'$.qualificationStandard.orgPositionId')=p.id
  AND json_extract(v.snapshot_json,'$.qualificationStandard.centerId')=c.id
  AND json_extract(v.snapshot_json,'$.qualificationStandard.departmentId')=d.id
  AND 1=(SELECT COUNT(*) FROM qualification_workspaces w, json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.standards') s
    WHERE w.account_group_id=r.account_group_id AND w.username='__qualification_shared__' AND s.type='object'
      AND json_extract(s.value,'$.status')='published' AND json_extract(s.value,'$.id')=json_extract(v.snapshot_json,'$.qualificationStandard.id')
      AND json_extract(s.value,'$.version')=json_extract(v.snapshot_json,'$.qualificationStandard.version')
      AND json_extract(s.value,'$.positionId')=p.id AND json_extract(s.value,'$.centerId')=c.id AND json_extract(s.value,'$.departmentId')=d.id);
--> statement-breakpoint
CREATE VIEW recruitment_position_qualification_standards AS
SELECT l.account_group_id,l.position_id,s.snapshot FROM tm_role_positions l
JOIN org_role_qualification_standards s ON s.account_group_id=l.account_group_id AND s.role_id=l.role_id
WHERE NOT EXISTS(SELECT 1 FROM tm_role_positions other WHERE other.account_group_id=l.account_group_id AND other.position_id=l.position_id AND other.role_id<>l.role_id);
--> statement-breakpoint
CREATE TRIGGER recruitment_capture_application_standard AFTER INSERT ON recruitment_applications
WHEN NEW.qualification_standard_snapshot='' AND NEW.source<>'legacy-library' AND EXISTS(
  SELECT 1 FROM recruitment_position_requisitions l JOIN recruitment_position_qualification_standards s
    ON s.account_group_id=l.account_group_id AND s.position_id=l.position_id
  WHERE l.account_group_id=NEW.account_group_id AND l.requisition_id=NEW.requisition_id)
BEGIN
  UPDATE recruitment_applications SET qualification_standard_snapshot=(
    SELECT s.snapshot FROM recruitment_position_requisitions l JOIN recruitment_position_qualification_standards s
      ON s.account_group_id=l.account_group_id AND s.position_id=l.position_id
    WHERE l.account_group_id=NEW.account_group_id AND l.requisition_id=NEW.requisition_id)
  WHERE account_group_id=NEW.account_group_id AND id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER recruitment_preserve_application_standard BEFORE UPDATE OF qualification_standard_snapshot ON recruitment_applications
WHEN OLD.qualification_standard_snapshot<>'' AND NEW.qualification_standard_snapshot<>OLD.qualification_standard_snapshot
BEGIN SELECT RAISE(ABORT,'APPLICATION_STANDARD_IMMUTABLE'); END;
