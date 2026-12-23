CREATE TRIGGER deletion_revision_performance_applications_insert AFTER INSERT ON performance_applications
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_applications_insert BEFORE INSERT ON performance_applications
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_applications_insert BEFORE INSERT ON performance_applications
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload_json") THEN NEW."payload_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_applications_update AFTER UPDATE ON performance_applications
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_applications_update BEFORE UPDATE ON performance_applications
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_applications_update BEFORE UPDATE ON performance_applications
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload_json") THEN NEW."payload_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_applications_delete AFTER DELETE ON performance_applications
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_application_events_insert AFTER INSERT ON performance_application_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_application_events_insert BEFORE INSERT ON performance_application_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_application_events_insert BEFORE INSERT ON performance_application_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload_json") THEN NEW."payload_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_application_events_update AFTER UPDATE ON performance_application_events
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_application_events_update BEFORE UPDATE ON performance_application_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_application_events_update BEFORE UPDATE ON performance_application_events
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."payload_json") THEN NEW."payload_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_application_events_delete AFTER DELETE ON performance_application_events
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_surveys_insert AFTER INSERT ON performance_surveys
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_surveys_insert BEFORE INSERT ON performance_surveys
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_surveys_insert BEFORE INSERT ON performance_surveys
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."questions_json") THEN NEW."questions_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."participant_snapshot_json") THEN NEW."participant_snapshot_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_surveys_update AFTER UPDATE ON performance_surveys
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_surveys_update BEFORE UPDATE ON performance_surveys
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_surveys_update BEFORE UPDATE ON performance_surveys
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."questions_json") THEN NEW."questions_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."participant_snapshot_json") THEN NEW."participant_snapshot_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_surveys_delete AFTER DELETE ON performance_surveys
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_survey_responses_insert AFTER INSERT ON performance_survey_responses
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_survey_responses_insert BEFORE INSERT ON performance_survey_responses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_survey_responses_insert BEFORE INSERT ON performance_survey_responses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."answers_json") THEN NEW."answers_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_survey_responses_update AFTER UPDATE ON performance_survey_responses
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_survey_responses_update BEFORE UPDATE ON performance_survey_responses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_survey_responses_update BEFORE UPDATE ON performance_survey_responses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."answers_json") THEN NEW."answers_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_survey_responses_delete AFTER DELETE ON performance_survey_responses
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_ai_drafts_insert AFTER INSERT ON performance_ai_drafts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_ai_drafts_insert BEFORE INSERT ON performance_ai_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_ai_drafts_insert BEFORE INSERT ON performance_ai_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_refs_json") THEN NEW."input_refs_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."user_input_json") THEN NEW."user_input_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_ai_drafts_update AFTER UPDATE ON performance_ai_drafts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_ai_drafts_update BEFORE UPDATE ON performance_ai_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_ai_drafts_update BEFORE UPDATE ON performance_ai_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."input_refs_json") THEN NEW."input_refs_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."user_input_json") THEN NEW."user_input_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_ai_drafts_delete AFTER DELETE ON performance_ai_drafts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_analyses_insert AFTER INSERT ON performance_analyses
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_analyses_insert BEFORE INSERT ON performance_analyses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_analyses_insert BEFORE INSERT ON performance_analyses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_refs_json") THEN NEW."source_refs_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_analyses_update AFTER UPDATE ON performance_analyses
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_analyses_update BEFORE UPDATE ON performance_analyses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_analyses_update BEFORE UPDATE ON performance_analyses
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."source_refs_json") THEN NEW."source_refs_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_json") THEN NEW."result_json" ELSE '{}' END) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key'))) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_analyses_delete AFTER DELETE ON performance_analyses
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
