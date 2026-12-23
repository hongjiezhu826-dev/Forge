CREATE TABLE recruitment_recommendations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 application_id TEXT NOT NULL,
 candidate_id TEXT NOT NULL,
 sender_user_id TEXT NOT NULL,
 sender_username TEXT NOT NULL,
 sender_scope_json TEXT NOT NULL CHECK(json_valid(sender_scope_json)),
 idempotency_key TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,sender_user_id,idempotency_key),
 FOREIGN KEY(account_group_id,application_id) REFERENCES recruitment_applications(account_group_id,id) ON DELETE CASCADE,
 FOREIGN KEY(account_group_id,candidate_id) REFERENCES recruitment_candidates(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX recruitment_recommendations_application_idx ON recruitment_recommendations(account_group_id,application_id,created_at);
--> statement-breakpoint
CREATE TABLE recruitment_recommendation_deliveries (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 recommendation_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 username TEXT NOT NULL,
 display_name TEXT NOT NULL,
 binding_id TEXT NOT NULL,
 app_id TEXT NOT NULL,
 tenant_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed','skipped','uncertain')),
 attempts INTEGER NOT NULL DEFAULT 0,
 first_attempt_at TEXT NOT NULL DEFAULT '',
 available_at TEXT NOT NULL,
 lease_until TEXT NOT NULL DEFAULT '',
 lease_token TEXT NOT NULL DEFAULT '',
 message_id TEXT NOT NULL DEFAULT '',
 error_code TEXT NOT NULL DEFAULT '',
 sent_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,recommendation_id,user_id),
 FOREIGN KEY(account_group_id,recommendation_id) REFERENCES recruitment_recommendations(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX recruitment_recommendation_deliveries_dispatch_idx ON recruitment_recommendation_deliveries(account_group_id,status,available_at);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendations_insert AFTER INSERT ON recruitment_recommendations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendations_update AFTER UPDATE ON recruitment_recommendations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendations_delete AFTER DELETE ON recruitment_recommendations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendations_insert BEFORE INSERT ON recruitment_recommendations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendations_insert BEFORE INSERT ON recruitment_recommendations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.sender_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendations_update BEFORE UPDATE ON recruitment_recommendations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendations_update BEFORE UPDATE ON recruitment_recommendations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key') UNION SELECT atom FROM json_tree(NEW.sender_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_deliveries_insert AFTER INSERT ON recruitment_recommendation_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_deliveries_update AFTER UPDATE ON recruitment_recommendation_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_recommendation_deliveries_delete AFTER DELETE ON recruitment_recommendation_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendation_deliveries_insert BEFORE INSERT ON recruitment_recommendation_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendation_deliveries_insert BEFORE INSERT ON recruitment_recommendation_deliveries
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_recommendation_deliveries_update BEFORE UPDATE ON recruitment_recommendation_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;

--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_recommendation_deliveries_update BEFORE UPDATE ON recruitment_recommendation_deliveries
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;

--> statement-breakpoint
CREATE TRIGGER recruitment_recommendation_snapshot_immutable BEFORE UPDATE ON recruitment_recommendations
BEGIN SELECT RAISE(ABORT,'RECOMMENDATION_SNAPSHOT_IMMUTABLE'); END;
