CREATE TABLE tm_companies (
  account_group_id TEXT NOT NULL, id TEXT NOT NULL, role_id TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
  target_title TEXT NOT NULL COLLATE NOCASE, reason TEXT NOT NULL, owner_username TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,role_id,name,target_title),
  FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_leads (
  account_group_id TEXT NOT NULL, id TEXT NOT NULL, role_id TEXT NOT NULL, company_id TEXT NOT NULL,
  name TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL, verified_on TEXT NOT NULL, review_on TEXT NOT NULL,
  verified INTEGER NOT NULL CHECK(verified IN (0,1)), contact TEXT NOT NULL CHECK(contact IN ('pending','allowed','stopped')),
  interested INTEGER NOT NULL DEFAULT 0, contacted INTEGER NOT NULL DEFAULT 0, candidate_id TEXT NOT NULL DEFAULT '',
  owner_username TEXT NOT NULL, next_on TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id),
  FOREIGN KEY(account_group_id,role_id) REFERENCES tm_roles(account_group_id,id),
  FOREIGN KEY(account_group_id,company_id) REFERENCES tm_companies(account_group_id,id)
);
--> statement-breakpoint
CREATE INDEX tm_leads_by_role ON tm_leads(account_group_id,role_id,archived,company_id);
--> statement-breakpoint
CREATE INDEX tm_leads_by_candidate ON tm_leads(account_group_id,candidate_id) WHERE candidate_id<>'';
--> statement-breakpoint
CREATE TABLE tm_followups (
  account_group_id TEXT NOT NULL, id TEXT NOT NULL, lead_id TEXT NOT NULL, outcome TEXT NOT NULL, note TEXT NOT NULL,
  owner_username TEXT NOT NULL, next_on TEXT NOT NULL, actor_username TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,id), FOREIGN KEY(account_group_id,lead_id) REFERENCES tm_leads(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_transfers (
  account_group_id TEXT NOT NULL, lead_id TEXT NOT NULL, position_id TEXT NOT NULL, application_id TEXT NOT NULL,
  actor_username TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,lead_id,position_id),
  FOREIGN KEY(account_group_id,lead_id) REFERENCES tm_leads(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE tm_contact_blocks (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id), candidate_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,candidate_id)
);
--> statement-breakpoint
CREATE TRIGGER tm_candidate_merge AFTER INSERT ON recruitment_audit_events
WHEN NEW.action='merge_external_registration' AND NEW.entity_type='candidate' AND json_valid(NEW.metadata)
 AND EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=NEW.account_group_id AND c.id=json_extract(NEW.metadata,'$.targetCandidateId') AND c.deleted_at='')
BEGIN
 UPDATE tm_transfers SET application_id=json_extract(NEW.metadata,'$.reusedApplicationId') WHERE account_group_id=NEW.account_group_id
   AND application_id=json_extract(NEW.metadata,'$.applicationId') AND coalesce(json_extract(NEW.metadata,'$.reusedApplicationId'),'')<>'';
 INSERT OR IGNORE INTO tm_contact_blocks SELECT account_group_id,json_extract(NEW.metadata,'$.targetCandidateId'),created_at
   FROM tm_contact_blocks WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id;
 DELETE FROM tm_contact_blocks WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id
   AND NEW.entity_id<>json_extract(NEW.metadata,'$.targetCandidateId');
 UPDATE tm_leads SET candidate_id=json_extract(NEW.metadata,'$.targetCandidateId'), version=version+1,updated_at=NEW.created_at
   WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.entity_id;
 UPDATE tm_leads SET contact='stopped',next_on='',version=version+1 WHERE account_group_id=NEW.account_group_id
   AND candidate_id=json_extract(NEW.metadata,'$.targetCandidateId') AND contact<>'stopped'
   AND EXISTS(SELECT 1 FROM tm_contact_blocks b WHERE b.account_group_id=tm_leads.account_group_id AND b.candidate_id=tm_leads.candidate_id);
END;
--> statement-breakpoint
CREATE TRIGGER tm_candidate_deleted AFTER UPDATE OF deleted_at,status ON recruitment_candidates
WHEN NEW.deleted_at<>'' AND NEW.status='deleted' AND (OLD.deleted_at='' OR OLD.status<>'deleted')
BEGIN
 DELETE FROM tm_transfers WHERE account_group_id=NEW.account_group_id AND lead_id IN
   (SELECT id FROM tm_leads WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id);
 DELETE FROM tm_contact_blocks WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id;
 DELETE FROM tm_followups WHERE account_group_id=NEW.account_group_id AND lead_id IN
   (SELECT id FROM tm_leads WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id);
 UPDATE tm_leads SET name='',title='',source='',candidate_id='',contact='stopped',verified=0,interested=0,next_on='',archived=1,version=version+1
   WHERE account_group_id=NEW.account_group_id AND candidate_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_companies_insert AFTER INSERT ON tm_companies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_companies_insert BEFORE INSERT ON tm_companies
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_companies_insert BEFORE INSERT ON tm_companies WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_companies_update AFTER UPDATE ON tm_companies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_companies_update BEFORE UPDATE ON tm_companies
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_companies_update BEFORE UPDATE ON tm_companies WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_companies_delete AFTER DELETE ON tm_companies
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_leads_insert AFTER INSERT ON tm_leads
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_leads_insert BEFORE INSERT ON tm_leads
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_leads_insert BEFORE INSERT ON tm_leads WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_leads_update AFTER UPDATE ON tm_leads
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_leads_update BEFORE UPDATE ON tm_leads
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_leads_update BEFORE UPDATE ON tm_leads WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_leads_delete AFTER DELETE ON tm_leads
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_followups_insert AFTER INSERT ON tm_followups
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_followups_insert BEFORE INSERT ON tm_followups
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_followups_insert BEFORE INSERT ON tm_followups WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_followups_update AFTER UPDATE ON tm_followups
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_followups_update BEFORE UPDATE ON tm_followups
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_followups_update BEFORE UPDATE ON tm_followups WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_followups_delete AFTER DELETE ON tm_followups
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_transfers_insert AFTER INSERT ON tm_transfers
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_transfers_insert BEFORE INSERT ON tm_transfers
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_transfers_insert BEFORE INSERT ON tm_transfers WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_transfers_update AFTER UPDATE ON tm_transfers
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_transfers_update BEFORE UPDATE ON tm_transfers
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_transfers_update BEFORE UPDATE ON tm_transfers WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_transfers_delete AFTER DELETE ON tm_transfers
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_contact_blocks_insert AFTER INSERT ON tm_contact_blocks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_contact_blocks_insert BEFORE INSERT ON tm_contact_blocks
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_contact_blocks_insert BEFORE INSERT ON tm_contact_blocks WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_contact_blocks_update AFTER UPDATE ON tm_contact_blocks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_tm_contact_blocks_update BEFORE UPDATE ON tm_contact_blocks
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_tm_contact_blocks_update BEFORE UPDATE ON tm_contact_blocks WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_tm_contact_blocks_delete AFTER DELETE ON tm_contact_blocks
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
  ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
