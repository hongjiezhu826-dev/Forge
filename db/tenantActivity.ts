import type { TenantScope } from "./accountGroupTypes";
import type { ProjectActivityInput } from "./operatingMemory";

/** The caller includes these statements in its guarded tenant business transaction. */
export function tenantActivityStatements(database: D1Database, scope: TenantScope, input: Omit<ProjectActivityInput, "username">) {
  const clip = (value: string, max: number) => value.trim().slice(0, max);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const entityType = clip(input.entityType, 40);
  const entityId = clip(input.entityId, 160);
  const action = clip(input.action, 60);
  const summary = clip(input.summary, 320);
  const detail = clip(input.detail, 2000);
  return [
    database.prepare(`INSERT INTO forge_activity_events
      (account_group_id,id,project_id,username,entity_type,entity_id,action,summary,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, id, input.projectId, scope.actorUsername, entityType, entityId, action, summary, detail, now),
    database.prepare(`INSERT INTO forge_event_outbox
      (account_group_id,id,event_id,project_id,event_type,entity_type,entity_id,payload,status,attempts,available_at,processed_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,'pending',0,?,'',?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), id, input.projectId, `${entityType}.${action}`, entityType, entityId,
        JSON.stringify({ username: scope.actorUsername, summary, detail }), now, now),
  ];
}
