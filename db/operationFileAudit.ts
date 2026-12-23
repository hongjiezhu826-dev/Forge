import type { TenantScope } from "./accountGroupTypes";

/** Structured file governance history excludes object keys and extracted document contents. */
export function fileAuditStatement(db: D1Database, scope: TenantScope, action: string, id: string, before: unknown, after: unknown) {
  return db.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,actor_platform_role,
    action,entity_type,entity_id,before_snapshot,after_snapshot,created_at) VALUES(?,?,?,?,?,?,'file',?,?,?,?)`)
    .bind(crypto.randomUUID(), scope.accountGroupId, scope.actorUserId, scope.actorUsername, scope.platformRole,
      action, id, JSON.stringify(before), JSON.stringify(after), new Date().toISOString());
}
