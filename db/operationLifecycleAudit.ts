import type { TenantScope } from "./accountGroupTypes";

/** Included in the same transaction as recovery/deletion; never derives scope from a snapshot. */
export function lifecycleAudit(db: D1Database, scope: TenantScope, action: string, type: string, id: string, before: unknown, after: unknown) {
  return db.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,actor_platform_role,
    action,entity_type,entity_id,before_snapshot,after_snapshot,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), scope.accountGroupId, scope.actorUserId, scope.actorUsername, scope.platformRole,
      action, type, id, JSON.stringify(before ?? null), JSON.stringify(after ?? null), new Date().toISOString());
}
