import type { TenantScope } from "./accountGroupTypes";
import { hasOwnerPermissions } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { approvalSubject, prepareApprovalTargetCheck, resolveApprovalTarget } from "./approvalTargets";
import { tenantTransactionCheck } from "./tenantTransactions";

/** Each parent is resolved once per response; queue membership alone never grants target access. */
export async function readableApprovalIds(db: D1Database, scope: TenantScope, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  const allowed = new Set<string>();
  if (!unique.length) return allowed;
  const rows = await db.prepare(`SELECT a.id,a.project_id,a.entity_type,a.entity_id FROM forge_approvals a
    WHERE a.account_group_id=? AND a.id IN (SELECT value FROM json_each(?))
      AND (?=1 OR lower(a.requester_username)=lower(?) OR lower(a.approver_username)=lower(?))`)
    .bind(scope.accountGroupId, JSON.stringify(unique), hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.actorUsername)
    .all<{ id: string; project_id: string; entity_type: string; entity_id: string }>();
  const targets = new Map<string, Awaited<ReturnType<typeof resolveApprovalTarget>> | null>();
  for (const row of rows.results ?? []) {
    if (row.entity_type === 'recruitment-offer') {
      try { const { getOfferApproval } = await import('./recruitment/offerApprovals'); await getOfferApproval(db,scope,row.id); allowed.add(row.id); }
      catch (cause) { if (!(cause instanceof DomainError && [403,404].includes(cause.status))) throw cause; }
      continue;
    }
    const key = JSON.stringify([row.entity_type, row.entity_id]);
    if (!targets.has(key)) {
      try { targets.set(key, await resolveApprovalTarget(db, { kind: row.entity_type, id: row.entity_id }, scope, true)); }
      catch (cause) {
        if (!(cause instanceof DomainError && (cause.status === 404 || ["APPROVAL_TARGET_ACCESS_DENIED", "APPROVAL_TARGET_INVALID", "APPROVAL_TARGET_UNAVAILABLE"].includes(cause.code)))) throw cause;
        targets.set(key, null);
      }
    }
    const target = targets.get(key);
    if (target && target.projectId === row.project_id) allowed.add(row.id);
  }
  await revalidateTenantScope(db, scope);
  return allowed;
}

/** References participate in the caller's transaction, including both target and queue access. */
export async function approvalReferenceChecks(db: D1Database, scope: TenantScope, id: string, projectId: string) {
  const predicate = `account_group_id=? AND id=? AND project_id=? AND (?=1 OR lower(requester_username)=lower(?) OR lower(approver_username)=lower(?))`;
  const bindings = [scope.accountGroupId, id, projectId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.actorUsername];
  const row = await db.prepare(`SELECT entity_type,entity_id FROM forge_approvals WHERE ${predicate}`).bind(...bindings).first<{ entity_type: string; entity_id: string }>();
  if (!row) throw expectedHttpError("resource_not_found");
  if (row.entity_type === 'recruitment-offer') {
    const {getOfferApproval}=await import('./recruitment/offerApprovals');
    const {recruitmentAuthorizationSnapshot,recruitmentAuthorizationCheck}=await import('./recruitment/tenancy');
    const snapshot=await recruitmentAuthorizationSnapshot(db,scope);await getOfferApproval(db,scope,id);
    return [recruitmentAuthorizationCheck(db,scope,snapshot),tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM forge_approvals WHERE ${predicate} AND entity_type='recruitment-offer')`,...bindings)];
  }
  const target = await resolveApprovalTarget(db, { kind: row.entity_type, id: row.entity_id }, scope, true);
  if (target.projectId !== projectId) throw expectedHttpError("resource_not_found");
  return [prepareApprovalTargetCheck(db, scope, approvalSubject(scope), target), tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM forge_approvals WHERE ${predicate} AND entity_type=? AND entity_id=?)`, ...bindings, target.kind, target.id)];
}
