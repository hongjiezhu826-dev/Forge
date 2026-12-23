CREATE TABLE recruitment_background_checks (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 offer_id TEXT NOT NULL, application_id TEXT NOT NULL, candidate_id TEXT NOT NULL,
 candidate_name TEXT NOT NULL, candidate_email TEXT NOT NULL, position_title TEXT NOT NULL,
 issuer_scope_json TEXT NOT NULL CHECK(json_valid(issuer_scope_json)),
 contact_name TEXT NOT NULL, contact_phone TEXT NOT NULL, contact_email TEXT NOT NULL,
 authorization_version TEXT NOT NULL, authorization_text TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN('sending','sent','failed','unknown','submitted','revoked')),
 version INTEGER NOT NULL DEFAULT 1, token_hash TEXT NOT NULL, attempt_id TEXT NOT NULL,
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 settled_at TEXT NOT NULL DEFAULT '', sent_at TEXT NOT NULL DEFAULT '', submitted_at TEXT NOT NULL DEFAULT '', revoked_at TEXT NOT NULL DEFAULT '',
 payload_cipher TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '', smtp_message_id TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,offer_id), UNIQUE(token_hash),
 FOREIGN KEY(account_group_id,offer_id) REFERENCES recruitment_offer_deliveries(account_group_id,id) ON DELETE CASCADE,
 FOREIGN KEY(account_group_id,application_id) REFERENCES recruitment_applications(account_group_id,id) ON DELETE CASCADE,
 FOREIGN KEY(account_group_id,candidate_id) REFERENCES recruitment_candidates(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER background_check_submission_frozen BEFORE UPDATE OF payload_cipher,submitted_at ON recruitment_background_checks WHEN OLD.submitted_at<>''
BEGIN SELECT RAISE(ABORT,'BACKGROUND_SUBMISSION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER background_check_state BEFORE UPDATE OF status ON recruitment_background_checks
WHEN NOT(NEW.status=OLD.status OR (OLD.status='sending' AND NEW.status IN('sent','failed','unknown','revoked')) OR (OLD.status='sent' AND NEW.status IN('submitted','revoked')) OR (OLD.status='failed' AND NEW.status IN('sending','revoked')) OR (OLD.status IN('unknown','submitted') AND NEW.status='revoked'))
BEGIN SELECT RAISE(ABORT,'BACKGROUND_CHECK_STATE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_background_checks_insert AFTER INSERT ON recruitment_background_checks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_background_checks_update AFTER UPDATE ON recruitment_background_checks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_background_checks_delete AFTER DELETE ON recruitment_background_checks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_background_checks_insert BEFORE INSERT ON recruitment_background_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_background_checks_update BEFORE UPDATE ON recruitment_background_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_background_checks_insert BEFORE INSERT ON recruitment_background_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(SELECT atom FROM json_tree(NEW.issuer_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_background_checks_update BEFORE UPDATE ON recruitment_background_checks
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN(SELECT atom FROM json_tree(NEW.issuer_scope_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
