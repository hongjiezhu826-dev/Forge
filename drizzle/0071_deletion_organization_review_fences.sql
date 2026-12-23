-- Organization performance 0070: tenant revisions, freeze guards and exact original-reference locks.
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_cycles_insert AFTER INSERT ON performance_organization_cycles
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_cycles_insert BEFORE INSERT ON performance_organization_cycles
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_cycles_insert BEFORE INSERT ON performance_organization_cycles
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rule_snapshot_json") THEN NEW."rule_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_cycles_update AFTER UPDATE ON performance_organization_cycles
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_cycles_update BEFORE UPDATE ON performance_organization_cycles
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_cycles_update BEFORE UPDATE ON performance_organization_cycles
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rule_snapshot_json") THEN NEW."rule_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_cycles_delete AFTER DELETE ON performance_organization_cycles
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_reviews_insert AFTER INSERT ON performance_organization_reviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_reviews_insert BEFORE INSERT ON performance_organization_reviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_reviews_insert BEFORE INSERT ON performance_organization_reviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."organization_snapshot_json") THEN NEW."organization_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."reviewer_snapshot_json") THEN NEW."reviewer_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rule_snapshot_json") THEN NEW."rule_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."goals_snapshot_json") THEN NEW."goals_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_reviews_update AFTER UPDATE ON performance_organization_reviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_reviews_update BEFORE UPDATE ON performance_organization_reviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_reviews_update BEFORE UPDATE ON performance_organization_reviews
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."organization_snapshot_json") THEN NEW."organization_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."reviewer_snapshot_json") THEN NEW."reviewer_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."rule_snapshot_json") THEN NEW."rule_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."goals_snapshot_json") THEN NEW."goals_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_reviews_delete AFTER DELETE ON performance_organization_reviews
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_items_insert AFTER INSERT ON performance_organization_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_review_items_insert BEFORE INSERT ON performance_organization_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_review_items_insert BEFORE INSERT ON performance_organization_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."goal_snapshot_json") THEN NEW."goal_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."progress_snapshot_json") THEN NEW."progress_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_json") THEN NEW."evidence_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_items_update AFTER UPDATE ON performance_organization_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_review_items_update BEFORE UPDATE ON performance_organization_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_review_items_update BEFORE UPDATE ON performance_organization_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."goal_snapshot_json") THEN NEW."goal_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."progress_snapshot_json") THEN NEW."progress_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION ALL SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_json") THEN NEW."evidence_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_items_delete AFTER DELETE ON performance_organization_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_revisions_insert AFTER INSERT ON performance_organization_review_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_review_revisions_insert BEFORE INSERT ON performance_organization_review_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_review_revisions_insert BEFORE INSERT ON performance_organization_review_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_json") THEN NEW."snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_revisions_update AFTER UPDATE ON performance_organization_review_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_review_revisions_update BEFORE UPDATE ON performance_organization_review_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_review_revisions_update BEFORE UPDATE ON performance_organization_review_revisions
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."snapshot_json") THEN NEW."snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_review_revisions_delete AFTER DELETE ON performance_organization_review_revisions
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_results_insert AFTER INSERT ON performance_organization_results
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_results_insert BEFORE INSERT ON performance_organization_results
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_results_insert BEFORE INSERT ON performance_organization_results
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_snapshot_json") THEN NEW."result_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_results_update AFTER UPDATE ON performance_organization_results
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_organization_results_update BEFORE UPDATE ON performance_organization_results
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_organization_results_update BEFORE UPDATE ON performance_organization_results
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."result_snapshot_json") THEN NEW."result_snapshot_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_organization_results_delete AFTER DELETE ON performance_organization_results
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
