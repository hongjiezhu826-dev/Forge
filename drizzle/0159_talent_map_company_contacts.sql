CREATE TABLE tm_company_contacts (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  wechat TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  source_checked_on TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id),
  FOREIGN KEY(account_group_id,company_id) REFERENCES tm_companies(account_group_id,id),
  CHECK(name<>'' OR phone<>'' OR wechat<>'' OR email<>'')
);
--> statement-breakpoint
CREATE INDEX tm_company_contacts_by_company ON tm_company_contacts(account_group_id,company_id,name);
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_company_contacts_insert AFTER INSERT ON tm_company_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_company_contacts_insert BEFORE INSERT ON tm_company_contacts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_company_contacts_insert BEFORE INSERT ON tm_company_contacts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_company_contacts_update AFTER UPDATE ON tm_company_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_company_contacts_update BEFORE UPDATE ON tm_company_contacts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_company_contacts_update BEFORE UPDATE ON tm_company_contacts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_company_contacts_delete AFTER DELETE ON tm_company_contacts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
