import type { RecruitmentActor } from "../types";
import { recruitmentTenant, recruitmentAuthorizationSnapshot, recruitmentAuthorizationCheck } from "../tenancy";
import { tenantTransactionCheck } from "../../tenantTransactions";
import { expectedHttpError } from "../../../lib/server/httpErrors";

const PARENTS = { candidate: "recruitment_candidates", requisition: "recruitment_requisitions", application: "recruitment_applications",
  interview: "recruitment_interviews", job: "recruitment_openings" } as const;

/** Captured before object authorization, checked again inside the final write. */
export async function prepareRecruitmentDocumentGuard(database: D1Database, actor: RecruitmentActor, entityType: string, entityId: string, document?: Record<string, unknown>) {
  const scope = await recruitmentTenant(database, actor);
  const group = scope.accountGroupId;
  const authorization = await recruitmentAuthorizationSnapshot(database, scope);
  const checks = [recruitmentAuthorizationCheck(database, scope, authorization)];
  const seen = new Set<string>();
  async function parent(type: string, id: string) {
    if (!Object.hasOwn(PARENTS, type) || !id) throw expectedHttpError("resource_not_found");
    const table = PARENTS[type as keyof typeof PARENTS];
    if (seen.has(`${table}:${id}`)) return;
    seen.add(`${table}:${id}`);
    const active = type === "interview" ? "status<>'cancelled'" : type === "job" ? "1" : "deleted_at=''";
    const row = await database.prepare(`SELECT * FROM ${table} WHERE account_group_id=? AND id=? AND ${active}`).bind(group, id).first<Record<string, unknown>>();
    if (!row) throw expectedHttpError("resource_not_found");
    checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND id=? AND version=? AND ${active})`, group, id, Number(row.version)));
    if (type === "job" || type === "application") await parent("requisition", String(row.requisition_id));
    if (type === "application") await parent("candidate", String(row.candidate_id));
    if (type === "interview") await parent("application", String(row.application_id));
  }
  await parent(entityType, entityId);
  if (document) {
    if (document.account_group_id !== group || document.entity_type !== entityType || document.entity_id !== entityId) throw expectedHttpError("access_denied");
    checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM recruitment_documents
      WHERE account_group_id=? AND id=? AND version=? AND entity_type=? AND entity_id=? AND object_key=? AND deleted_at='')`,
      group, document.id as string, Number(document.version), entityType, entityId, String(document.object_key)));
  }
  return { scope, checks };
}
