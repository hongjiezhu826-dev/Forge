import { revalidateTenantScope, resolveAccountGroupContext } from "../../app/auth/accountGroupContext";
import { hasOwnerPermissions } from "../../app/auth/roles";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { runRecruitmentRetention, synchronizeHiredCandidateStates } from "./repository/core";
import { recruitmentLegacyMigrationPersistence } from "./repository/legacy";
import { backfillCandidateIdentityKeys } from "./candidateIdentityKeys";

export async function runRecruitmentMaintenance(db: D1Database, scope: TenantScope, referenceAt = new Date().toISOString()) {
  const live = await revalidateTenantScope(db, scope);
  if (!hasOwnerPermissions(live.effectiveRole)) throw expectedHttpError("access_denied");
  const actor = { userId: live.actorUserId, username: live.actorUsername, role: live.effectiveRole, accountGroup: live };
  await synchronizeHiredCandidateStates(db, referenceAt, actor);
  await runRecruitmentRetention(db, referenceAt, actor);
  const pending = await db.prepare(`SELECT 1 FROM recruitment_library_records s
    WHERE s.account_group_id=?1 AND s.kind IN ('job','talent','talent-map')
      AND s.updated_at>coalesce((SELECT max(finished_at) FROM recruitment_migration_runs
        WHERE account_group_id=?1 AND status='succeeded'),'')
      AND NOT EXISTS(SELECT 1 FROM recruitment_migration_runs WHERE account_group_id=?1 AND status='running')
    LIMIT 1`).bind(live.accountGroupId).first();
  const migration = pending ? await recruitmentLegacyMigrationPersistence.migrateLegacyRecruitment(actor, db) : null;
  await backfillCandidateIdentityKeys(db, live, referenceAt);
  return { migrated: Boolean(migration) };
}

export async function runScheduledRecruitmentMaintenance(db: D1Database) {
  const actors = await db.prepare(`SELECT account_group_id,user_id,username FROM (
    SELECT m.account_group_id,m.user_id,u.username,row_number() OVER (PARTITION BY m.account_group_id
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'site_admin' THEN 1 ELSE 2 END,m.user_id) AS priority
    FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
    JOIN account_groups g ON g.id=m.account_group_id
    WHERE m.status='active' AND m.role IN ('owner','site_admin','hrvp') AND u.status='active'
      AND u.platform_role='standard' AND g.status='active'
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
  ) WHERE priority=1 ORDER BY account_group_id`).all<{ account_group_id: string; user_id: string; username: string }>();
  const at = new Date().toISOString();
  const results = await Promise.allSettled(actors.results.map(async row => {
    const scope = await resolveAccountGroupContext(db, { userId: row.user_id, username: row.username }, row.account_group_id);
    if (!scope) throw expectedHttpError("access_denied");
    return runRecruitmentMaintenance(db, scope, at);
  }));
  const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : []);
  if (failures.length) throw new AggregateError(failures, "Recruitment maintenance failed");
  return { tenants: results.length };
}
