import { requireTenantScope } from "../../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import { runTenantTransaction } from "../tenantTransactions";

export async function audit(
  database: D1Database,
  session: AuthenticatedUser,
  caseId: string,
  action: string,
  detail: Record<string, unknown>,
) {
  const scope = requireTenantScope(session);
  await runTenantTransaction(database, scope, [database.prepare(`WITH review_tenant AS (SELECT ? AS id)
    INSERT INTO qualification_review_audit_events
    (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES((SELECT id FROM review_tenant),?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, crypto.randomUUID(), caseId, session.userId, session.username, action, JSON.stringify(detail), new Date().toISOString())], { requiredChanges: [0] });
}
