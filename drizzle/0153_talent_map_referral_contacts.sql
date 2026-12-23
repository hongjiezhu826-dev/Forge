CREATE TABLE tm_referral_contacts (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, org_position_id TEXT NOT NULL,
  name TEXT NOT NULL, affiliation TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  wechat TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX tm_referral_contacts_by_position ON tm_referral_contacts(account_group_id,org_position_id,name);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_referral_contacts_insert AFTER INSERT ON tm_referral_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_referral_contacts_insert BEFORE INSERT ON tm_referral_contacts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_referral_contacts_insert BEFORE INSERT ON tm_referral_contacts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_referral_contacts_update AFTER UPDATE ON tm_referral_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_referral_contacts_update BEFORE UPDATE ON tm_referral_contacts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_referral_contacts_update BEFORE UPDATE ON tm_referral_contacts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_referral_contacts_delete AFTER DELETE ON tm_referral_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
