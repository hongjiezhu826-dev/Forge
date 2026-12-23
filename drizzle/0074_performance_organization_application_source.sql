CREATE TRIGGER performance_application_exact_organization_source_insert BEFORE INSERT ON performance_applications
WHEN NEW.source_type='organization_result' AND NOT EXISTS(
 SELECT 1 FROM performance_organization_results r WHERE r.account_group_id=NEW.account_group_id AND r.id=NEW.result_id
 AND r.version=NEW.result_version AND r.center_id=NEW.center_id AND r.department_id IS NEW.department_id
 AND r.state IN ('published','acknowledged','closed','archived'))
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_APPLICATION_STALE_ORGANIZATION_SOURCE'); END;
--> statement-breakpoint
CREATE TRIGGER performance_organization_result_application_reference_delete BEFORE DELETE ON performance_organization_results
WHEN EXISTS(SELECT 1 FROM performance_applications a WHERE a.account_group_id=OLD.account_group_id AND a.source_type='organization_result' AND a.result_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_RESULT_IN_USE'); END;
