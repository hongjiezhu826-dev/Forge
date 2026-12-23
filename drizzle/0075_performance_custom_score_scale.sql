-- Remove only fixed score ceilings; preserve history, percentage constraints and all existing guards.
-- Executed atomically by the migration runner. No table has inbound foreign-key references.
CREATE TABLE performance_review_items_score_scale (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),review_id TEXT NOT NULL,id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('KPI','OKR','behavior')),source_goal_id TEXT,source_goal_version INTEGER,
 weight REAL NOT NULL CHECK(weight>=0 AND weight<=100),self_score REAL CHECK(self_score>=0),
 manager_score REAL CHECK(manager_score>=0),evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 self_comment TEXT NOT NULL,manager_comment TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,review_id,id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,source_goal_id) REFERENCES performance_goals(account_group_id,id),
 CHECK((source_goal_id IS NULL AND source_goal_version IS NULL) OR (source_goal_id IS NOT NULL AND source_goal_version>0))
);
--> statement-breakpoint
INSERT INTO performance_review_items_score_scale SELECT * FROM performance_review_items;
--> statement-breakpoint
DROP TABLE performance_review_items;
--> statement-breakpoint
ALTER TABLE performance_review_items_score_scale RENAME TO performance_review_items;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_review_items_insert AFTER INSERT ON performance_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_review_items_insert BEFORE INSERT ON performance_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_review_items_insert BEFORE INSERT ON performance_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_json") THEN NEW."evidence_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_review_items_update AFTER UPDATE ON performance_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_performance_review_items_update BEFORE UPDATE ON performance_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_performance_review_items_update BEFORE UPDATE ON performance_review_items
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom AS object_key FROM json_tree(CASE WHEN json_valid(NEW."evidence_json") THEN NEW."evidence_json" ELSE '{}' END)
 WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_performance_review_items_delete AFTER DELETE ON performance_review_items
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES (OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TABLE performance_organization_review_items_score_scale (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),review_id TEXT NOT NULL,id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('KPI','OKR','behavior')),source_goal_id TEXT NOT NULL,source_goal_version INTEGER NOT NULL CHECK(source_goal_version>0),
 source_progress_version INTEGER CHECK(source_progress_version IS NULL OR source_progress_version>0),
 source_progress_source_version INTEGER CHECK(source_progress_source_version IS NULL OR source_progress_source_version>=0),
 weight REAL NOT NULL CHECK(weight>=0 AND weight<=100),frozen_progress REAL CHECK(frozen_progress>=0 AND frozen_progress<=100),
 frozen_weight_total REAL NOT NULL CHECK(frozen_weight_total>=0),frozen_weight_valid INTEGER NOT NULL CHECK(frozen_weight_valid IN (0,1)),
 frozen_missing INTEGER NOT NULL CHECK(frozen_missing IN (0,1)),goal_snapshot_json TEXT NOT NULL CHECK(json_valid(goal_snapshot_json)),
 progress_snapshot_json TEXT NOT NULL CHECK(json_valid(progress_snapshot_json)),evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 reviewer_score REAL CHECK(reviewer_score>=0),reviewer_comment TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),
 created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,review_id,id),
 FOREIGN KEY(account_group_id,review_id) REFERENCES performance_organization_reviews(account_group_id,id),
 FOREIGN KEY(account_group_id,source_goal_id) REFERENCES performance_goals(account_group_id,id),
 CHECK((source_progress_version IS NULL AND source_progress_source_version IS NULL)
  OR (source_progress_version IS NOT NULL AND source_progress_source_version IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO performance_organization_review_items_score_scale SELECT * FROM performance_organization_review_items;
--> statement-breakpoint
DROP TABLE performance_organization_review_items;
--> statement-breakpoint
ALTER TABLE performance_organization_review_items_score_scale RENAME TO performance_organization_review_items;
--> statement-breakpoint
CREATE INDEX performance_organization_review_items_goal ON performance_organization_review_items(account_group_id,source_goal_id,source_goal_version);
--> statement-breakpoint
CREATE TRIGGER performance_organization_review_item_source_immutable BEFORE UPDATE ON performance_organization_review_items
WHEN NEW.kind<>OLD.kind OR NEW.source_goal_id<>OLD.source_goal_id OR NEW.source_goal_version<>OLD.source_goal_version
 OR NEW.source_progress_version IS NOT OLD.source_progress_version OR NEW.source_progress_source_version IS NOT OLD.source_progress_source_version
 OR NEW.weight<>OLD.weight OR NEW.frozen_progress IS NOT OLD.frozen_progress OR NEW.frozen_weight_total<>OLD.frozen_weight_total
 OR NEW.frozen_weight_valid<>OLD.frozen_weight_valid OR NEW.frozen_missing<>OLD.frozen_missing
 OR NEW.goal_snapshot_json<>OLD.goal_snapshot_json OR NEW.progress_snapshot_json<>OLD.progress_snapshot_json
BEGIN SELECT RAISE(ABORT,'PERFORMANCE_ORGANIZATION_REVIEW_ITEM_SOURCE_IMMUTABLE'); END;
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
