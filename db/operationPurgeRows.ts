import type { TenantScope } from "./accountGroupTypes";
import { tenantTransactionCheck } from "./tenantTransactions";

const TABLES = ["forge_entity_revisions", "forge_relations", "forge_purge_jobs", "forge_cycle_occurrence_keys", "compensation_runs",
  "forge_event_deliveries", "forge_import_batches", "compensation_models", "forge_automation_runs", "forge_automation_rules",
  "forge_activity_tombstones", "forge_event_outbox", "forge_activity_events", "project_notifications", "project_feedback",
  "knowledge_usage_events", "forge_approvals", "forge_ai_runs", "forge_action_items", "forge_cycles", "forge_files", "project_deliverables", "project_members",
  "project_stakeholder_plans", "project_stakeholder_tasks", "project_stakeholder_alerts"] as const;

/** Internal predicates only. Each delete is followed by an empty-set assertion in the caller's tenant transaction. */
export function purgeRows(db: D1Database, scope: TenantScope, table: typeof TABLES[number], predicate: string, ...bindings: unknown[]) {
  if (!TABLES.includes(table)) throw new TypeError("Unsupported purge table");
  return [db.prepare(`DELETE FROM ${table} WHERE account_group_id=? AND (${predicate})`).bind(scope.accountGroupId, ...bindings),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND (${predicate}))`, scope.accountGroupId, ...bindings)];
}
