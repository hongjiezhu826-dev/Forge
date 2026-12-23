ALTER TABLE probation_org_people ADD COLUMN staff_status TEXT NOT NULL DEFAULT 'unknown' CHECK(staff_status IN ('unknown','employed','blocked','review'));
--> statement-breakpoint
ALTER TABLE probation_org_people ADD COLUMN staff_evidence TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE probation_org_people ADD COLUMN status_visible INTEGER NOT NULL DEFAULT 0 CHECK(status_visible IN (0,1));
--> statement-breakpoint
ALTER TABLE probation_org_state ADD COLUMN staff_observed_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE administration_supply_identities (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), requester_id TEXT NOT NULL,
 person_id TEXT NOT NULL, union_id TEXT NOT NULL, hr_app TEXT NOT NULL, tenant_key TEXT NOT NULL,
 created_at TEXT NOT NULL, legacy_verified INTEGER NOT NULL DEFAULT 0 CHECK(legacy_verified IN (0,1)),
 PRIMARY KEY(account_group_id,requester_id), UNIQUE(account_group_id,union_id), UNIQUE(account_group_id,person_id)
);
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN requester_directory_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN requester_union_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN requester_department_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE administration_requests ADD COLUMN requester_department_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX administration_requests_department_snapshot ON administration_requests(account_group_id,warehouse_id,requester_department_id,created_at);
--> statement-breakpoint
INSERT INTO administration_supply_identities(account_group_id,requester_id,person_id,union_id,hr_app,tenant_key,created_at,legacy_verified)
 SELECT p.account_group_id,'hr-bot:'||p.hr_app||':'||p.hr_open_id,p.id,p.union_id,p.hr_app,p.tenant_key,strftime('%Y-%m-%dT%H:%M:%fZ','now'),1
 FROM probation_org_people p JOIN probation_org_state s ON s.account_group_id=p.account_group_id
  AND s.hr_app=p.hr_app AND s.web_app=p.web_app AND s.tenant_key=p.tenant_key AND s.observed_at=p.observed_at
 WHERE p.account_group_id='ag_example' AND p.union_id<>'' AND p.hr_app='cli_example_hr'
  AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=p.account_group_id AND g.status='active')
  AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id)
  AND (EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=p.account_group_id AND r.requester_id='hr-bot:'||p.hr_app||':'||p.hr_open_id)
    OR EXISTS(SELECT 1 FROM administration_purchase_requests q WHERE q.account_group_id=p.account_group_id AND q.actor_id='hr-bot:'||p.hr_app||':'||p.hr_open_id)
    OR EXISTS(SELECT 1 FROM administration_monthly_limits l WHERE l.account_group_id=p.account_group_id AND l.scope='person' AND l.subject_id='hr-bot:'||p.hr_app||':'||p.hr_open_id)
    OR EXISTS(SELECT 1 FROM administration_preferences v WHERE v.account_group_id=p.account_group_id AND v.principal_id='hr-bot:'||p.hr_app||':'||p.hr_open_id))
 ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_supply_identities_insert AFTER INSERT ON administration_supply_identities
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_supply_identities_insert BEFORE INSERT ON administration_supply_identities
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_supply_identities_insert BEFORE INSERT ON administration_supply_identities
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER administration_supply_identities_immutable BEFORE UPDATE ON administration_supply_identities
BEGIN SELECT RAISE(ABORT,'SUPPLY_IDENTITY_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_supply_identities_update AFTER UPDATE ON administration_supply_identities
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_administration_supply_identities_update BEFORE UPDATE ON administration_supply_identities
WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_administration_supply_identities_update BEFORE UPDATE ON administration_supply_identities
WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_administration_supply_identities_delete AFTER DELETE ON administration_supply_identities
BEGIN
 INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
 ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1;
END;
