-- HR may nominate a contact before their first web OAuth callback supplies a web-app open ID.
-- Keep the reservation after disconnect so an obsolete link cannot silently provision a second account.
CREATE TABLE probation_org_accounts (
  account_group_id TEXT NOT NULL REFERENCES account_groups(id),
  person_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES forge_users(id) ON DELETE CASCADE,
  binding_id TEXT NOT NULL, hr_app TEXT NOT NULL, web_app TEXT NOT NULL, tenant_key TEXT NOT NULL,
  hr_open_id TEXT NOT NULL, web_open_id TEXT NOT NULL DEFAULT '', union_id TEXT NOT NULL CHECK (union_id<>''),
  tenant_user_id TEXT NOT NULL DEFAULT '', assigned_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(account_group_id,person_id), UNIQUE(account_group_id,user_id),
  UNIQUE(hr_app,tenant_key,hr_open_id), UNIQUE(web_app,tenant_key,union_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX probation_org_account_web_open ON probation_org_accounts(web_app,tenant_key,web_open_id) WHERE web_open_id<>'';
--> statement-breakpoint
CREATE UNIQUE INDEX probation_org_account_tenant_user ON probation_org_accounts(hr_app,tenant_key,tenant_user_id) WHERE tenant_user_id<>'';
--> statement-breakpoint
-- A manual profile binding and tenant self-service onboarding obey the same reservation as a case assignment.
CREATE TRIGGER probation_org_reserved_identity_insert BEFORE INSERT ON feishu_bindings
WHEN EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.tenant_key=NEW.tenant_key AND NEW.app_id IN (a.hr_app,a.web_app)
  AND (a.account_group_id<>NEW.account_group_id OR a.user_id<>NEW.user_id)
  AND ((NEW.app_id=a.hr_app AND NEW.open_id=a.hr_open_id) OR (NEW.app_id=a.web_app AND NEW.open_id=a.web_open_id)
    OR (NEW.verified_binding_id=NEW.id AND (NEW.verified_union_id=a.union_id OR (a.tenant_user_id<>'' AND NEW.verified_user_id=a.tenant_user_id)))))
BEGIN SELECT RAISE(ABORT,'FEISHU_ORG_ALREADY_BOUND'); END;
--> statement-breakpoint
CREATE TRIGGER probation_org_reserved_identity_update BEFORE UPDATE ON feishu_bindings
WHEN EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.tenant_key=NEW.tenant_key AND NEW.app_id IN (a.hr_app,a.web_app)
  AND (a.account_group_id<>NEW.account_group_id OR a.user_id<>NEW.user_id)
  AND ((NEW.app_id=a.hr_app AND NEW.open_id=a.hr_open_id) OR (NEW.app_id=a.web_app AND NEW.open_id=a.web_open_id)
    OR (NEW.verified_binding_id=NEW.id AND (NEW.verified_union_id=a.union_id OR (a.tenant_user_id<>'' AND NEW.verified_user_id=a.tenant_user_id)))))
BEGIN SELECT RAISE(ABORT,'FEISHU_ORG_ALREADY_BOUND'); END;
--> statement-breakpoint
-- Pausing/resuming delivery rotates the generation even though the authenticated identity is unchanged.
CREATE TRIGGER probation_org_binding_preference AFTER UPDATE OF enabled ON feishu_bindings
WHEN NEW.id<>OLD.id AND NEW.account_group_id=OLD.account_group_id AND NEW.user_id=OLD.user_id
  AND NEW.app_id=OLD.app_id AND NEW.tenant_key=OLD.tenant_key AND NEW.open_id=OLD.open_id
  AND OLD.verified_binding_id=OLD.id AND NEW.verified_binding_id=OLD.verified_binding_id
BEGIN
  UPDATE probation_org_accounts SET binding_id=NEW.id
  WHERE account_group_id=OLD.account_group_id AND user_id=OLD.user_id AND binding_id=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_accounts_insert AFTER INSERT ON probation_org_accounts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_accounts_insert BEFORE INSERT ON probation_org_accounts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_accounts_insert BEFORE INSERT ON probation_org_accounts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_accounts_update AFTER UPDATE ON probation_org_accounts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_probation_org_accounts_update BEFORE UPDATE ON probation_org_accounts
WHEN EXISTS (SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_probation_org_accounts_update BEFORE UPDATE ON probation_org_accounts WHEN 0
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_probation_org_accounts_delete AFTER DELETE ON probation_org_accounts
BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1)
ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
