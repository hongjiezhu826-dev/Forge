CREATE TABLE recruitment_offer_deliveries (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL, application_id TEXT NOT NULL, candidate_id TEXT NOT NULL,
 application_version INTEGER NOT NULL, candidate_version INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL CHECK(status IN('draft','pending_owner','approved','rejected','sending','sent','uncertain','accepted','declined','revoked')),
 template_kind TEXT NOT NULL CHECK(template_kind IN('social','campus')),
 issuer_user_id TEXT NOT NULL, issuer_username TEXT NOT NULL, issuer_scope_json TEXT NOT NULL CHECK(json_valid(issuer_scope_json)),
 source_json TEXT NOT NULL CHECK(json_valid(source_json)), source_hash TEXT NOT NULL,
 manual_json TEXT NOT NULL CHECK(json_valid(manual_json)), values_json TEXT NOT NULL CHECK(json_valid(values_json)),
 document_base64 TEXT NOT NULL, document_hash TEXT NOT NULL, template_hash TEXT NOT NULL, template_version TEXT NOT NULL,
 filename TEXT NOT NULL, paragraphs_json TEXT NOT NULL CHECK(json_valid(paragraphs_json)),
 mail_snapshot_json TEXT NOT NULL CHECK(json_valid(mail_snapshot_json)),
 owner_scope_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(owner_scope_json)), approved_document_hash TEXT NOT NULL DEFAULT '', owner_comment TEXT NOT NULL DEFAULT '',
 token_hash TEXT NOT NULL DEFAULT '', attempt_id TEXT NOT NULL DEFAULT '', smtp_message_id TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 approved_at TEXT NOT NULL DEFAULT '', sent_at TEXT NOT NULL DEFAULT '', responded_at TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,application_id) REFERENCES recruitment_applications(account_group_id,id) ON DELETE CASCADE,
 FOREIGN KEY(account_group_id,candidate_id) REFERENCES recruitment_candidates(account_group_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_deliveries_token ON recruitment_offer_deliveries(token_hash) WHERE token_hash<>'';
--> statement-breakpoint
CREATE UNIQUE INDEX recruitment_offer_deliveries_active ON recruitment_offer_deliveries(account_group_id,application_id) WHERE status NOT IN('revoked','rejected');
--> statement-breakpoint
CREATE TRIGGER offer_delivery_frozen BEFORE UPDATE OF application_id,candidate_id,application_version,candidate_version,template_kind,issuer_user_id,issuer_username,issuer_scope_json,source_json,source_hash,manual_json,values_json,document_base64,document_hash,template_hash,template_version,filename,paragraphs_json,mail_snapshot_json,expires_at ON recruitment_offer_deliveries
BEGIN SELECT RAISE(ABORT,'OFFER_DELIVERY_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER offer_delivery_state BEFORE UPDATE OF status ON recruitment_offer_deliveries
WHEN NOT(NEW.status=OLD.status OR (OLD.status='draft' AND NEW.status IN('pending_owner','revoked')) OR (OLD.status='pending_owner' AND NEW.status IN('approved','rejected','revoked')) OR (OLD.status='approved' AND NEW.status IN('sending','revoked')) OR (OLD.status='sending' AND NEW.status IN('sent','uncertain','revoked')) OR (OLD.status='sent' AND NEW.status IN('accepted','declined','revoked')) OR (OLD.status IN('uncertain','rejected') AND NEW.status='revoked'))
BEGIN SELECT RAISE(ABORT,'OFFER_DELIVERY_STATE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_deliveries_insert AFTER INSERT ON recruitment_offer_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_deliveries_update AFTER UPDATE ON recruitment_offer_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_recruitment_offer_deliveries_delete AFTER DELETE ON recruitment_offer_deliveries
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_deliveries_insert BEFORE INSERT ON recruitment_offer_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_recruitment_offer_deliveries_update BEFORE UPDATE ON recruitment_offer_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_deliveries_insert BEFORE INSERT ON recruitment_offer_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(json_array(json(NEW.issuer_scope_json),json(NEW.source_json),json(NEW.manual_json),json(NEW.values_json),json(NEW.paragraphs_json),json(NEW.mail_snapshot_json),json(NEW.owner_scope_json))) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_recruitment_offer_deliveries_update BEFORE UPDATE ON recruitment_offer_deliveries
WHEN EXISTS(SELECT 1 FROM account_group_deletion_objects locked WHERE locked.reference_locked=1 AND locked.object_key IN (SELECT atom FROM json_tree(json_array(json(NEW.issuer_scope_json),json(NEW.source_json),json(NEW.manual_json),json(NEW.values_json),json(NEW.paragraphs_json),json(NEW.mail_snapshot_json),json(NEW.owner_scope_json))) WHERE type='text' AND key IN('objectKey','object_key','sourceObjectKey','source_object_key','avatarKey','avatar_key')))
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
