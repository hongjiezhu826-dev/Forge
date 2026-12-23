-- The ordinary identity stays frozen even after the processor removes its membership.
DROP TRIGGER deletion_fence_identity;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_identity BEFORE UPDATE ON forge_users
WHEN OLD.platform_role<>'platform_owner' AND (
 EXISTS(SELECT 1 FROM account_group_memberships m JOIN account_group_deletion_jobs j
   ON j.target_group_id=m.account_group_id WHERE m.user_id=OLD.id)
 OR EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j
   ON j.id=a.job_id WHERE a.user_id=OLD.id)
)
BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
