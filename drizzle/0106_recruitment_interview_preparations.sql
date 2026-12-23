CREATE TABLE recruitment_interview_preparations (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), interview_id TEXT NOT NULL,
 source_hash TEXT NOT NULL, actor_hash TEXT NOT NULL, input_hash TEXT NOT NULL,
 actor_json TEXT NOT NULL CHECK(json_valid(actor_json)), input_json TEXT NOT NULL CHECK(json_valid(input_json)),
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN('queued','running','succeeded','failed','canceled')),
 html TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '', attempt_count INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT NOT NULL DEFAULT '', lease_until TEXT NOT NULL DEFAULT '', retry_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,interview_id,source_hash,actor_hash),
 CHECK((state='succeeded' AND html<>'') OR (state<>'succeeded' AND html='')),
 FOREIGN KEY(account_group_id,interview_id) REFERENCES recruitment_interviews(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX recruitment_interview_preparations_work ON recruitment_interview_preparations(account_group_id,state,lease_until,retry_at);
--> statement-breakpoint
CREATE TRIGGER recruitment_interview_preparation_identity BEFORE UPDATE ON recruitment_interview_preparations
WHEN NEW.account_group_id<>OLD.account_group_id OR NEW.interview_id<>OLD.interview_id OR NEW.source_hash<>OLD.source_hash OR NEW.actor_hash<>OLD.actor_hash OR NEW.input_hash<>OLD.input_hash OR NEW.actor_json<>OLD.actor_json OR NEW.input_json<>OLD.input_json
BEGIN SELECT RAISE(ABORT,'INTERVIEW_PREPARATION_IDENTITY'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_preparations_insert AFTER INSERT ON recruitment_interview_preparations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_preparations_update AFTER UPDATE ON recruitment_interview_preparations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_interview_preparations_delete AFTER DELETE ON recruitment_interview_preparations
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_interview_preparations_insert BEFORE INSERT ON recruitment_interview_preparations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_interview_preparations_update BEFORE UPDATE ON recruitment_interview_preparations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_preparations_insert BEFORE INSERT ON recruitment_interview_preparations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(
 SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION SELECT atom FROM json_tree(NEW.actor_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_interview_preparations_update BEFORE UPDATE ON recruitment_interview_preparations
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(
 SELECT atom FROM json_tree(NEW.input_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')
 UNION SELECT atom FROM json_tree(NEW.actor_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
