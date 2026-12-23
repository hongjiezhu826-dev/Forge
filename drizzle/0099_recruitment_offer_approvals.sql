CREATE TABLE recruitment_offer_approval_policy (
 account_group_id TEXT PRIMARY KEY NOT NULL REFERENCES account_groups(id),
 enforcement_enabled_at TEXT NOT NULL DEFAULT '', accept_new_requests INTEGER NOT NULL DEFAULT 0 CHECK(accept_new_requests IN (0,1)),
 approval_ttl_hours INTEGER NOT NULL DEFAULT 72 CHECK(approval_ttl_hours>0 AND approval_ttl_hours<=8760),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER recruitment_offer_policy_monotonic BEFORE UPDATE ON recruitment_offer_approval_policy
WHEN OLD.enforcement_enabled_at<>'' AND NEW.enforcement_enabled_at<>OLD.enforcement_enabled_at
BEGIN SELECT RAISE(ABORT,'RECRUITMENT_APPROVAL_ENFORCEMENT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE recruitment_offer_drafts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 application_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0), terms_json TEXT NOT NULL CHECK(json_valid(terms_json)),
 created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,application_id) REFERENCES recruitment_applications(account_group_id,id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_draft_version ON recruitment_offer_drafts(account_group_id,application_id,version);
--> statement-breakpoint
CREATE TRIGGER recruitment_offer_draft_immutable BEFORE UPDATE ON recruitment_offer_drafts
BEGIN SELECT RAISE(ABORT,'RECRUITMENT_OFFER_DRAFT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TABLE recruitment_offer_approval_links (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), approval_id TEXT NOT NULL, application_id TEXT NOT NULL,
 offer_draft_id TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), approver_user_id TEXT NOT NULL REFERENCES forge_users(id),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)), snapshot_hash TEXT NOT NULL,
 request_key TEXT NOT NULL, request_hash TEXT NOT NULL, decision_request_key TEXT NOT NULL DEFAULT '', decision_request_hash TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL, retired_at TEXT NOT NULL DEFAULT '', consumed_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,approval_id),
 FOREIGN KEY(account_group_id,approval_id) REFERENCES forge_approvals(account_group_id,id),
 FOREIGN KEY(account_group_id,application_id) REFERENCES recruitment_applications(account_group_id,id),
 FOREIGN KEY(account_group_id,offer_draft_id) REFERENCES recruitment_offer_drafts(account_group_id,id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_request_once ON recruitment_offer_approval_links(account_group_id,request_key);
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_active_once ON recruitment_offer_approval_links(account_group_id,application_id) WHERE retired_at='';

--> statement-breakpoint

CREATE TRIGGER deletion_revision_recruitment_offer_approval_policy_insert AFTER INSERT ON recruitment_offer_approval_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_approval_policy_insert BEFORE INSERT ON recruitment_offer_approval_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_approval_policy_insert BEFORE INSERT ON recruitment_offer_approval_policy
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_approval_policy_update AFTER UPDATE ON recruitment_offer_approval_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_approval_policy_update BEFORE UPDATE ON recruitment_offer_approval_policy
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_approval_policy_update BEFORE UPDATE ON recruitment_offer_approval_policy
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_approval_policy_delete AFTER DELETE ON recruitment_offer_approval_policy
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint


--> statement-breakpoint

CREATE TRIGGER deletion_revision_recruitment_offer_drafts_insert AFTER INSERT ON recruitment_offer_drafts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_drafts_insert BEFORE INSERT ON recruitment_offer_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_drafts_insert BEFORE INSERT ON recruitment_offer_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.terms_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_drafts_update AFTER UPDATE ON recruitment_offer_drafts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_drafts_update BEFORE UPDATE ON recruitment_offer_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_drafts_update BEFORE UPDATE ON recruitment_offer_drafts
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.terms_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_drafts_delete AFTER DELETE ON recruitment_offer_drafts
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint


--> statement-breakpoint

CREATE TRIGGER deletion_revision_recruitment_offer_approval_links_insert AFTER INSERT ON recruitment_offer_approval_links
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_approval_links_insert BEFORE INSERT ON recruitment_offer_approval_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_approval_links_insert BEFORE INSERT ON recruitment_offer_approval_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_approval_links_update AFTER UPDATE ON recruitment_offer_approval_links
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_group_data_revisions(target_group_id,revision) SELECT OLD.account_group_id,1 WHERE OLD.account_group_id<>NEW.account_group_id ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_approval_links_update BEFORE UPDATE ON recruitment_offer_approval_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_approval_links_update BEFORE UPDATE ON recruitment_offer_approval_links
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(NEW.snapshot_json) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_approval_links_delete AFTER DELETE ON recruitment_offer_approval_links
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
