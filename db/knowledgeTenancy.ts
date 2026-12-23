import { hasOwnerPermissions } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";

export type KnowledgeActor = { username: string; role: string; accountGroup?: AccountGroupContext };
export const knowledgeScope = (db: D1Database, actor?: KnowledgeActor) => projectScope(db, actor?.username, actor?.accountGroup, actor?.role);

/** Knowledge alias k. Platform oversight is still restricted to one selected enterprise. */
export function knowledgeReadPredicate(scope: TenantScope, includePaused = false) {
  const owner = hasOwnerPermissions(scope.effectiveRole);
  const platform = scope.platformRole === "platform_owner";
  return {
    sql: `k.account_group_id=? AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=k.account_group_id AND z.id=k.id)
      AND (?=1 OR (?=1 AND (k.visibility='members' OR (k.visibility='owner' AND ?=1)
        OR (k.visibility='personal' AND lower(k.owner_username)=lower(?)))))
      AND (k.status='approved' OR (?=1 AND (?=1 OR lower(k.owner_username)=lower(?))))`,
    bindings: [scope.accountGroupId, platform ? 1 : 0, owner || scope.effectiveRole === "member" ? 1 : 0, owner ? 1 : 0,
      scope.actorUsername, includePaused ? 1 : 0, owner ? 1 : 0, scope.actorUsername],
  };
}

export function knowledgeWritePredicate(scope: TenantScope) {
  return { sql: `k.account_group_id=? AND ? NOT IN ('visitor','recruitment_specialist') AND (?=1 OR (k.visibility='personal' AND lower(k.owner_username)=lower(?))
    OR (?=1 AND k.visibility<>'personal'))`,
  bindings: [scope.accountGroupId, scope.effectiveRole, scope.platformRole === "platform_owner" ? 1 : 0, scope.actorUsername, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0] };
}
