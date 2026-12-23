CREATE TRIGGER deletion_fence_membership_identity_insert BEFORE INSERT ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role<>'platform_owner')
 AND EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j ON j.id=a.job_id WHERE a.user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_membership_identity_update BEFORE UPDATE ON account_group_memberships
WHEN EXISTS(SELECT 1 FROM forge_users WHERE id=NEW.user_id AND platform_role<>'platform_owner')
 AND EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j ON j.id=a.job_id WHERE a.user_id=NEW.user_id OR a.user_id=OLD.user_id)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
