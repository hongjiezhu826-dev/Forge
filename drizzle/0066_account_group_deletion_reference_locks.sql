-- Prevent new references to each original once its destructive storage operation is authorized.
ALTER TABLE account_group_deletion_objects ADD COLUMN reference_locked INTEGER NOT NULL DEFAULT 0 CHECK(reference_locked IN(0,1));
--> statement-breakpoint
CREATE TRIGGER deletion_object_reference_lock_immutable BEFORE UPDATE OF reference_locked ON account_group_deletion_objects
WHEN OLD.reference_locked=1 AND NEW.reference_locked<>1
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_updates_insert BEFORE INSERT ON "performance_updates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."values_json") THEN NEW."values_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_updates_update BEFORE UPDATE ON "performance_updates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."values_json") THEN NEW."values_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_coaching_insert BEFORE INSERT ON "performance_coaching"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."topics_json") THEN NEW."topics_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_coaching_update BEFORE UPDATE ON "performance_coaching"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."topics_json") THEN NEW."topics_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_feedback_insert BEFORE INSERT ON "performance_feedback"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_feedback_update BEFORE UPDATE ON "performance_feedback"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_action_links_insert BEFORE INSERT ON "performance_action_links"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_action_links_update BEFORE UPDATE ON "performance_action_links"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_files_insert BEFORE INSERT ON "performance_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_files_update BEFORE UPDATE ON "performance_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_progress_insert BEFORE INSERT ON "performance_progress"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_progress_update BEFORE UPDATE ON "performance_progress"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goals_insert BEFORE INSERT ON "performance_goals"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goals_update BEFORE UPDATE ON "performance_goals"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goal_metrics_insert BEFORE INSERT ON "performance_goal_metrics"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goal_metrics_update BEFORE UPDATE ON "performance_goal_metrics"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goal_revisions_insert BEFORE INSERT ON "performance_goal_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_json") THEN NEW."snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_goal_revisions_update BEFORE UPDATE ON "performance_goal_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_json") THEN NEW."snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_commands_insert BEFORE INSERT ON "performance_commands"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."command_json") THEN NEW."command_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_commands_update BEFORE UPDATE ON "performance_commands"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."command_json") THEN NEW."command_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_grants_insert BEFORE INSERT ON "performance_grants"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_grants_update BEFORE UPDATE ON "performance_grants"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_analysis_runs_v2_insert BEFORE INSERT ON "compensation_analysis_runs_v2"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."primary_file_ids") THEN NEW."primary_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."correction_file_ids") THEN NEW."correction_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_summary") THEN NEW."input_summary" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_payload") THEN NEW."result_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."skill_receipt") THEN NEW."skill_receipt" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_analysis_runs_v2_update BEFORE UPDATE ON "compensation_analysis_runs_v2"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."primary_file_ids") THEN NEW."primary_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."correction_file_ids") THEN NEW."correction_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_summary") THEN NEW."input_summary" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_payload") THEN NEW."result_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."skill_receipt") THEN NEW."skill_receipt" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_intelligence_files_insert BEFORE INSERT ON "compensation_intelligence_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_intelligence_files_update BEFORE UPDATE ON "compensation_intelligence_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_models_insert BEFORE INSERT ON "compensation_models"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."parameters") THEN NEW."parameters" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_models_update BEFORE UPDATE ON "compensation_models"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."parameters") THEN NEW."parameters" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_runs_insert BEFORE INSERT ON "compensation_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_snapshot") THEN NEW."result_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_compensation_runs_update BEFORE UPDATE ON "compensation_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_snapshot") THEN NEW."result_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_audit_events_insert BEFORE INSERT ON "employee_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_audit_events_update BEFORE UPDATE ON "employee_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_change_requests_insert BEFORE INSERT ON "employee_change_requests"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."patch_payload") THEN NEW."patch_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_change_requests_update BEFORE UPDATE ON "employee_change_requests"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."patch_payload") THEN NEW."patch_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_hrbp_scopes_insert BEFORE INSERT ON "employee_hrbp_scopes"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_hrbp_scopes_update BEFORE UPDATE ON "employee_hrbp_scopes"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_manager_scopes_insert BEFORE INSERT ON "employee_manager_scopes"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_manager_scopes_update BEFORE UPDATE ON "employee_manager_scopes"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_records_insert BEFORE INSERT ON "employee_records"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_history_payload") THEN NEW."qualification_history_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_materials_payload") THEN NEW."qualification_materials_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."idp_plan_payload") THEN NEW."idp_plan_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."performance_history_payload") THEN NEW."performance_history_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."talent_review_payload") THEN NEW."talent_review_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_records_update BEFORE UPDATE ON "employee_records"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_history_payload") THEN NEW."qualification_history_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_materials_payload") THEN NEW."qualification_materials_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."idp_plan_payload") THEN NEW."idp_plan_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."performance_history_payload") THEN NEW."performance_history_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."talent_review_payload") THEN NEW."talent_review_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_file_storage_compensations_insert BEFORE INSERT ON "file_storage_compensations"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_file_storage_compensations_update BEFORE UPDATE ON "file_storage_compensations"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_action_items_insert BEFORE INSERT ON "forge_action_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_action_items_update BEFORE UPDATE ON "forge_action_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_activity_events_insert BEFORE INSERT ON "forge_activity_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_activity_events_update BEFORE UPDATE ON "forge_activity_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_activity_tombstones_insert BEFORE INSERT ON "forge_activity_tombstones"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_activity_tombstones_update BEFORE UPDATE ON "forge_activity_tombstones"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_apply_receipts_insert BEFORE INSERT ON "forge_ai_apply_receipts"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."planned_snapshot") THEN NEW."planned_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_apply_receipts_update BEFORE UPDATE ON "forge_ai_apply_receipts"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."planned_snapshot") THEN NEW."planned_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_run_events_insert BEFORE INSERT ON "forge_ai_run_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_run_events_update BEFORE UPDATE ON "forge_ai_run_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_runs_insert BEFORE INSERT ON "forge_ai_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_runs_update BEFORE UPDATE ON "forge_ai_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_approval_decision_claims_insert BEFORE INSERT ON "forge_approval_decision_claims"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_metadata") THEN NEW."result_metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_approval_decision_claims_update BEFORE UPDATE ON "forge_approval_decision_claims"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_metadata") THEN NEW."result_metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_approvals_insert BEFORE INSERT ON "forge_approvals"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_before") THEN NEW."snapshot_before" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_after") THEN NEW."snapshot_after" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_approvals_update BEFORE UPDATE ON "forge_approvals"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_before") THEN NEW."snapshot_before" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_after") THEN NEW."snapshot_after" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_automation_rules_insert BEFORE INSERT ON "forge_automation_rules"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."action_config") THEN NEW."action_config" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_automation_rules_update BEFORE UPDATE ON "forge_automation_rules"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."action_config") THEN NEW."action_config" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_automation_runs_insert BEFORE INSERT ON "forge_automation_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_automation_runs_update BEFORE UPDATE ON "forge_automation_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_continuity_sessions_insert BEFORE INSERT ON "forge_continuity_sessions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_continuity_sessions_update BEFORE UPDATE ON "forge_continuity_sessions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_cycle_occurrence_keys_insert BEFORE INSERT ON "forge_cycle_occurrence_keys"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_cycle_occurrence_keys_update BEFORE UPDATE ON "forge_cycle_occurrence_keys"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_cycles_insert BEFORE INSERT ON "forge_cycles"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_cycles_update BEFORE UPDATE ON "forge_cycles"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_entity_revisions_insert BEFORE INSERT ON "forge_entity_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot") THEN NEW."snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_entity_revisions_update BEFORE UPDATE ON "forge_entity_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot") THEN NEW."snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_event_deliveries_insert BEFORE INSERT ON "forge_event_deliveries"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_event_deliveries_update BEFORE UPDATE ON "forge_event_deliveries"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_event_outbox_insert BEFORE INSERT ON "forge_event_outbox"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_event_outbox_update BEFORE UPDATE ON "forge_event_outbox"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_files_insert BEFORE INSERT ON "forge_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_files_update BEFORE UPDATE ON "forge_files"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_import_batches_insert BEFORE INSERT ON "forge_import_batches"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."mapping") THEN NEW."mapping" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."preview") THEN NEW."preview" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."validation_summary") THEN NEW."validation_summary" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."error_report") THEN NEW."error_report" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_import_batches_update BEFORE UPDATE ON "forge_import_batches"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."mapping") THEN NEW."mapping" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."preview") THEN NEW."preview" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."validation_summary") THEN NEW."validation_summary" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."error_report") THEN NEW."error_report" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_import_idempotency_insert BEFORE INSERT ON "forge_import_idempotency"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_import_idempotency_update BEFORE UPDATE ON "forge_import_idempotency"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_messages_insert BEFORE INSERT ON "forge_messages"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_messages_update BEFORE UPDATE ON "forge_messages"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_organization_options_insert BEFORE INSERT ON "forge_organization_options"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_organization_options_update BEFORE UPDATE ON "forge_organization_options"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_performance_metrics_insert BEFORE INSERT ON "forge_performance_metrics"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_performance_metrics_update BEFORE UPDATE ON "forge_performance_metrics"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_projects_insert BEFORE INSERT ON "forge_projects"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_projects_update BEFORE UPDATE ON "forge_projects"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_purge_jobs_insert BEFORE INSERT ON "forge_purge_jobs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_purge_jobs_update BEFORE UPDATE ON "forge_purge_jobs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_relations_insert BEFORE INSERT ON "forge_relations"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_relations_update BEFORE UPDATE ON "forge_relations"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_runtime_state_insert BEFORE INSERT ON "forge_runtime_state"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_runtime_state_update BEFORE UPDATE ON "forge_runtime_state"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_saved_views_insert BEFORE INSERT ON "forge_saved_views"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."query") THEN NEW."query" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_saved_views_update BEFORE UPDATE ON "forge_saved_views"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."query") THEN NEW."query" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_search_documents_insert BEFORE INSERT ON "forge_search_documents"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_search_documents_update BEFORE UPDATE ON "forge_search_documents"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_templates_insert BEFORE INSERT ON "forge_templates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_templates_update BEFORE UPDATE ON "forge_templates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_user_summaries_insert BEFORE INSERT ON "forge_user_summaries"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_user_summaries_update BEFORE UPDATE ON "forge_user_summaries"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_workspace_members_insert BEFORE INSERT ON "forge_workspace_members"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_workspace_members_update BEFORE UPDATE ON "forge_workspace_members"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_workspaces_insert BEFORE INSERT ON "forge_workspaces"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_workspaces_update BEFORE UPDATE ON "forge_workspaces"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_job_grade_frameworks_insert BEFORE INSERT ON "job_grade_frameworks"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_file_ids") THEN NEW."source_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."bands_payload") THEN NEW."bands_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."model_payload") THEN NEW."model_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_job_grade_frameworks_update BEFORE UPDATE ON "job_grade_frameworks"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_file_ids") THEN NEW."source_file_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."bands_payload") THEN NEW."bands_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."model_payload") THEN NEW."model_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_candidates_insert BEFORE INSERT ON "knowledge_candidates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."source_object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_locations") THEN NEW."source_locations" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_candidates_update BEFORE UPDATE ON "knowledge_candidates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."source_object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_locations") THEN NEW."source_locations" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_comments_insert BEFORE INSERT ON "knowledge_comments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_comments_update BEFORE UPDATE ON "knowledge_comments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_item_tombstones_insert BEFORE INSERT ON "knowledge_item_tombstones"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_item_tombstones_update BEFORE UPDATE ON "knowledge_item_tombstones"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_items_insert BEFORE INSERT ON "knowledge_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_items_update BEFORE UPDATE ON "knowledge_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."tags") THEN NEW."tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_revisions_insert BEFORE INSERT ON "knowledge_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot") THEN NEW."snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_revisions_update BEFORE UPDATE ON "knowledge_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot") THEN NEW."snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_usage_events_insert BEFORE INSERT ON "knowledge_usage_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_knowledge_usage_events_update BEFORE UPDATE ON "knowledge_usage_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_mascot_conversation_turns_insert BEFORE INSERT ON "mascot_conversation_turns"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_mascot_conversation_turns_update BEFORE UPDATE ON "mascot_conversation_turns"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_mascot_user_language_profiles_insert BEFORE INSERT ON "mascot_user_language_profiles"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_json") THEN NEW."profile_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_mascot_user_language_profiles_update BEFORE UPDATE ON "mascot_user_language_profiles"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_json") THEN NEW."profile_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_message_attachments_insert BEFORE INSERT ON "message_attachments"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_message_attachments_update BEFORE UPDATE ON "message_attachments"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverables_insert BEFORE INSERT ON "project_deliverables"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."source_object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_review") THEN NEW."ai_review" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_deliverables_update BEFORE UPDATE ON "project_deliverables"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."source_object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_review") THEN NEW."ai_review" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_feedback_insert BEFORE INSERT ON "project_feedback"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_feedback_update BEFORE UPDATE ON "project_feedback"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_hubs_insert BEFORE INSERT ON "project_hubs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_hubs_update BEFORE UPDATE ON "project_hubs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_members_insert BEFORE INSERT ON "project_members"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_members_update BEFORE UPDATE ON "project_members"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_notifications_insert BEFORE INSERT ON "project_notifications"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_project_notifications_update BEFORE UPDATE ON "project_notifications"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_material_uploads_insert BEFORE INSERT ON "qualification_material_uploads"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_material_uploads_update BEFORE UPDATE ON "qualification_material_uploads"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_assignments_insert BEFORE INSERT ON "qualification_review_assignments"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."review_payload") THEN NEW."review_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_assignments_update BEFORE UPDATE ON "qualification_review_assignments"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."review_payload") THEN NEW."review_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_audit_events_insert BEFORE INSERT ON "qualification_review_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."detail") THEN NEW."detail" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_audit_events_update BEFORE UPDATE ON "qualification_review_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."detail") THEN NEW."detail" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_cases_insert BEFORE INSERT ON "qualification_review_cases"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."employee_snapshot") THEN NEW."employee_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."standard_snapshot") THEN NEW."standard_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_pre_review_snapshot") THEN NEW."ai_pre_review_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_review_cases_update BEFORE UPDATE ON "qualification_review_cases"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."employee_snapshot") THEN NEW."employee_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."standard_snapshot") THEN NEW."standard_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_pre_review_snapshot") THEN NEW."ai_pre_review_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_reviewer_pool_insert BEFORE INSERT ON "qualification_reviewer_pool"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."expertise_tags") THEN NEW."expertise_tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_reviewer_pool_update BEFORE UPDATE ON "qualification_reviewer_pool"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."expertise_tags") THEN NEW."expertise_tags" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_workspaces_insert BEFORE INSERT ON "qualification_workspaces"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_qualification_workspaces_update BEFORE UPDATE ON "qualification_workspaces"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_ai_analysis_runs_insert BEFORE INSERT ON "recruitment_ai_analysis_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_ai_analysis_runs_update BEFORE UPDATE ON "recruitment_ai_analysis_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_snapshot") THEN NEW."input_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."output_snapshot") THEN NEW."output_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_applications_insert BEFORE INSERT ON "recruitment_applications"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_applications_update BEFORE UPDATE ON "recruitment_applications"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_assignments_insert BEFORE INSERT ON "recruitment_assignments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_assignments_update BEFORE UPDATE ON "recruitment_assignments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_audit_events_insert BEFORE INSERT ON "recruitment_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_audit_events_update BEFORE UPDATE ON "recruitment_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."metadata") THEN NEW."metadata" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidate_archives_insert BEFORE INSERT ON "recruitment_candidate_archives"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidate_archives_update BEFORE UPDATE ON "recruitment_candidate_archives"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidates_insert BEFORE INSERT ON "recruitment_candidates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_payload") THEN NEW."profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_candidates_update BEFORE UPDATE ON "recruitment_candidates"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_payload") THEN NEW."profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_decisions_insert BEFORE INSERT ON "recruitment_decisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_payload") THEN NEW."evidence_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_run_ids") THEN NEW."ai_run_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_decisions_update BEFORE UPDATE ON "recruitment_decisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_payload") THEN NEW."evidence_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ai_run_ids") THEN NEW."ai_run_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_documents_insert BEFORE INSERT ON "recruitment_documents"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."proposed_fields") THEN NEW."proposed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."confirmed_fields") THEN NEW."confirmed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_documents_update BEFORE UPDATE ON "recruitment_documents"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."proposed_fields") THEN NEW."proposed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."confirmed_fields") THEN NEW."confirmed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_extraction_runs_insert BEFORE INSERT ON "recruitment_extraction_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."proposed_fields") THEN NEW."proposed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_extraction_runs_update BEFORE UPDATE ON "recruitment_extraction_runs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."proposed_fields") THEN NEW."proposed_fields" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_feedback_insert BEFORE INSERT ON "recruitment_interview_feedback"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_payload") THEN NEW."evidence_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_feedback_update BEFORE UPDATE ON "recruitment_interview_feedback"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_payload") THEN NEW."evidence_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interviews_insert BEFORE INSERT ON "recruitment_interviews"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."interviewer_usernames") THEN NEW."interviewer_usernames" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rubric_snapshot") THEN NEW."rubric_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interviews_update BEFORE UPDATE ON "recruitment_interviews"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."interviewer_usernames") THEN NEW."interviewer_usernames" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rubric_snapshot") THEN NEW."rubric_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_job_profile_versions_insert BEFORE INSERT ON "recruitment_job_profile_versions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_job_profile_versions_update BEFORE UPDATE ON "recruitment_job_profile_versions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_legacy_id_map_insert BEFORE INSERT ON "recruitment_legacy_id_map"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."relationship_snapshot") THEN NEW."relationship_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_legacy_id_map_update BEFORE UPDATE ON "recruitment_legacy_id_map"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."relationship_snapshot") THEN NEW."relationship_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_library_records_insert BEFORE INSERT ON "recruitment_library_records"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."linked_job_ids") THEN NEW."linked_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_library_records_update BEFORE UPDATE ON "recruitment_library_records"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."linked_job_ids") THEN NEW."linked_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload") THEN NEW."payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_analyses_insert BEFORE INSERT ON "recruitment_mail_analyses"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."analysis_payload") THEN NEW."analysis_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_analyses_update BEFORE UPDATE ON "recruitment_mail_analyses"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."analysis_payload") THEN NEW."analysis_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_connections_insert BEFORE INSERT ON "recruitment_mail_connections"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_connections_update BEFORE UPDATE ON "recruitment_mail_connections"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."execution_scope") THEN NEW."execution_scope" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_inbox_insert BEFORE INSERT ON "recruitment_mail_inbox"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."linked_job_ids") THEN NEW."linked_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."suggested_job_ids") THEN NEW."suggested_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."duplicate_talent_ids") THEN NEW."duplicate_talent_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_inbox_update BEFORE UPDATE ON "recruitment_mail_inbox"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."linked_job_ids") THEN NEW."linked_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."suggested_job_ids") THEN NEW."suggested_job_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."duplicate_talent_ids") THEN NEW."duplicate_talent_ids" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_runs_insert BEFORE INSERT ON "recruitment_mail_runs"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_mail_runs_update BEFORE UPDATE ON "recruitment_mail_runs"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_memberships_insert BEFORE INSERT ON "recruitment_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_memberships_update BEFORE UPDATE ON "recruitment_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_migration_runs_insert BEFORE INSERT ON "recruitment_migration_runs"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_migration_runs_update BEFORE UPDATE ON "recruitment_migration_runs"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_openings_insert BEFORE INSERT ON "recruitment_openings"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."channels") THEN NEW."channels" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_openings_update BEFORE UPDATE ON "recruitment_openings"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."channels") THEN NEW."channels" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_participants_insert BEFORE INSERT ON "recruitment_participants"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_participants_update BEFORE UPDATE ON "recruitment_participants"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_position_requisitions_insert BEFORE INSERT ON "recruitment_position_requisitions"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_position_requisitions_update BEFORE UPDATE ON "recruitment_position_requisitions"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_positions_insert BEFORE INSERT ON "recruitment_positions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_payload") THEN NEW."profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_positions_update BEFORE UPDATE ON "recruitment_positions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."profile_payload") THEN NEW."profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recycle_items_insert BEFORE INSERT ON "recruitment_recycle_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_payload") THEN NEW."snapshot_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recycle_items_update BEFORE UPDATE ON "recruitment_recycle_items"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_payload") THEN NEW."snapshot_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_requisitions_insert BEFORE INSERT ON "recruitment_requisitions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."job_profile_payload") THEN NEW."job_profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_requisitions_update BEFORE UPDATE ON "recruitment_requisitions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."job_profile_payload") THEN NEW."job_profile_payload" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_stage_events_insert BEFORE INSERT ON "recruitment_stage_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_stage_events_update BEFORE UPDATE ON "recruitment_stage_events"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_tasks_insert BEFORE INSERT ON "talent_values_tasks"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."model_snapshot_json") THEN NEW."model_snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."employee_snapshot_json") THEN NEW."employee_snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ratings_json") THEN NEW."ratings_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_tasks_update BEFORE UPDATE ON "talent_values_tasks"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."model_snapshot_json") THEN NEW."model_snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."employee_snapshot_json") THEN NEW."employee_snapshot_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ratings_json") THEN NEW."ratings_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_revisions_insert BEFORE INSERT ON "talent_values_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."request_json") THEN NEW."request_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ratings_json") THEN NEW."ratings_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_revisions_update BEFORE UPDATE ON "talent_values_revisions"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."request_json") THEN NEW."request_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."ratings_json") THEN NEW."ratings_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_account_bindings_insert BEFORE INSERT ON "employee_account_bindings"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_employee_account_bindings_update BEFORE UPDATE ON "employee_account_bindings"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_models_insert BEFORE INSERT ON "talent_values_models"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."content_json") THEN NEW."content_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_models_update BEFORE UPDATE ON "talent_values_models"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."content_json") THEN NEW."content_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_assignments_insert BEFORE INSERT ON "talent_values_assignments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_assignments_update BEFORE UPDATE ON "talent_values_assignments"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_governance_events_insert BEFORE INSERT ON "talent_governance_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."command_json") THEN NEW."command_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_governance_events_update BEFORE UPDATE ON "talent_governance_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."command_json") THEN NEW."command_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_qualification_evidence_sets_insert BEFORE INSERT ON "talent_qualification_evidence_sets"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_json") THEN NEW."qualification_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_qualification_evidence_sets_update BEFORE UPDATE ON "talent_qualification_evidence_sets"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."qualification_json") THEN NEW."qualification_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_qualification_evidence_refs_insert BEFORE INSERT ON "talent_qualification_evidence_refs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_qualification_evidence_refs_update BEFORE UPDATE ON "talent_qualification_evidence_refs"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."object_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_publications_insert BEFORE INSERT ON "talent_values_publications"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_publications_update BEFORE UPDATE ON "talent_values_publications"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."summary_json") THEN NEW."summary_json" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_reviews_insert BEFORE INSERT ON "talent_values_reviews"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_reviews_update BEFORE UPDATE ON "talent_values_reviews"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_review_requests_insert BEFORE INSERT ON "talent_values_review_requests"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_talent_values_review_requests_update BEFORE UPDATE ON "talent_values_review_requests"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_memberships_insert BEFORE INSERT ON "account_group_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_memberships_update BEFORE UPDATE ON "account_group_memberships"
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_audit_events_insert BEFORE INSERT ON "account_group_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_account_group_audit_events_update BEFORE UPDATE ON "account_group_audit_events"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."before_snapshot") THEN NEW."before_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
      UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."after_snapshot") THEN NEW."after_snapshot" ELSE '{}' END)
      WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_users_insert BEFORE INSERT ON "forge_users"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."avatar_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_users_update BEFORE UPDATE ON "forge_users"
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1
    AND locked.object_key IN (SELECT NEW."avatar_key" AS object_key))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
