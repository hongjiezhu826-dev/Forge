import { hasCompensationPermissions, hasOwnerPermissions } from "../../app/auth/roles";
import type { TenantScope } from "../../db/accountGroupTypes";
import type { AiRunRow } from "./runAdapters";

/** Static source predicate, shared by foreground creation and captured-context worker execution. */
export function compensationAiWriteGuard(scope: TenantScope, row: AiRunRow) {
  return { sql: `?=1 AND (?=1 OR lower(?)=lower(?))
    AND EXISTS(SELECT 1 FROM compensation_analysis_runs_v2 source
      WHERE source.account_group_id=? AND source.id=? AND source.analysis_type IN ('payroll_audit','offer_pricing'))`,
  bindings: [hasCompensationPermissions(scope.effectiveRole) ? 1 : 0, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    scope.actorUsername, String(row.username || ""), scope.accountGroupId, String(row.source_id || "")] };
}

/** Historical specialists have no payroll archive; retain their original project/creator scope. */
export function specialistCompensationAiGuard(scope: TenantScope, row: AiRunRow, write = false) {
  if (!row.project_id) return { sql: '?=1 AND (?=1 OR lower(?)=lower(?))', bindings: [
    hasCompensationPermissions(scope.effectiveRole) ? 1 : 0, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
    scope.actorUsername, String(row.username || ''),
  ] };
  const creator = String(row.username || '').toLowerCase() === scope.actorUsername.toLowerCase();
  return { sql: `?=1 AND EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    AND (?=1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active' AND (?=1 OR m.project_role IN ('sponsor','pm','pmo')))))`,
    bindings: [hasCompensationPermissions(scope.effectiveRole) ? 1 : 0, scope.accountGroupId, String(row.project_id),
      hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, !write || creator ? 1 : 0] };
}
