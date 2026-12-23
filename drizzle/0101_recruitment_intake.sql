CREATE TABLE recruitment_intake_invites (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 issuer_scope_json TEXT NOT NULL CHECK(json_valid(issuer_scope_json)),
 position_title TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL,
 revoked_at TEXT NOT NULL DEFAULT '',
 submitted_at TEXT NOT NULL DEFAULT '',
 candidate_id TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX recruitment_intake_invites_expiry ON recruitment_intake_invites(account_group_id,expires_at);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_intake_invites_insert AFTER INSERT ON recruitment_intake_invites
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_intake_invites_insert BEFORE INSERT ON recruitment_intake_invites
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_intake_invites_insert BEFORE INSERT ON recruitment_intake_invites
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.issuer_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_intake_invites_update AFTER UPDATE ON recruitment_intake_invites
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_intake_invites_update BEFORE UPDATE ON recruitment_intake_invites
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_intake_invites_update BEFORE UPDATE ON recruitment_intake_invites
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.issuer_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_intake_invites_delete AFTER DELETE ON recruitment_intake_invites
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
