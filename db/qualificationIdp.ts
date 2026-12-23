import { hasQualificationOwnerAuthority } from "../app/qualification/accessPolicy";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import { expectedHttpError } from "../lib/server/httpErrors";
import { getScopedQualificationWorkspace } from "./qualificationScopedAccess";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { qualificationIdpWriteGuard } from "../features/ai/qualificationIdpRunAccess";
import { getQualificationWorkspace, QualificationWorkspaceConflictError, QUALIFICATION_SHARED_WORKSPACE_KEY } from "./qualification";
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from "./qualificationFiles";
import { validIdpPayload } from "../app/qualification/idpValidation";
import { deriveIdpStrategy } from "../app/qualification/idpStrategy";
import type { QualificationIdp } from "../app/qualification/types";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function text(value: unknown, max = 160) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

const IDP_STATE = `SELECT coalesce(json_group_array(json_object('owner',username,'version',version,'value',value)),'[]') AS snapshot FROM
  (SELECT w.username,w.version,p.value FROM qualification_workspaces w,
    json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.idps') p
    WHERE w.account_group_id=? AND json_extract(p.value,'$.reviewId')=? ORDER BY w.username)`;

/** A browser snapshot never proves that an employee has completed an authorized review. */
export async function loadQualificationIdpSource(database: D1Database, actor: AuthenticatedUser, input: Record<string, unknown>) {
  const scope = requireTenantScope(actor);
  await revalidateTenantScope(database, scope);
  if (!hasQualificationOwnerAuthority(scope.effectiveRole) || !hasQualificationOwnerAuthority(actor.role) || actor.userId !== scope.actorUserId
    || actor.username.toLowerCase() !== scope.actorUsername.toLowerCase()) throw expectedHttpError("access_denied");
  const employeeId = text(input.employeeId || record(input.employee || input.profile).id);
  const reviewId = text(input.reviewId || record(input.review).id);
  const { workspace, access, idpSource } = await getScopedQualificationWorkspace(actor, { employeeId, reviewId });
  if (!access.canSubmitChanges) throw expectedHttpError("access_denied");
  if (!idpSource) throw expectedHttpError("resource_not_found");
  const { employee, review, standard, employeeVersion } = idpSource;
  const sources: Record<string, { username: string; snapshot: string }> = {};
  for (const [collection, entity] of [["reviews", review], ["standards", standard]] as const) {
    const source = await database.prepare(`SELECT w.username,entry.value AS snapshot FROM qualification_workspaces w,
      json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,?) entry
      WHERE w.account_group_id=? AND json_extract(entry.value,'$.id')=? AND json_extract(entry.value,'$.updatedAt')=?
      ORDER BY CASE WHEN w.username=? THEN 0 ELSE 1 END,w.updated_at DESC LIMIT 1`)
      .bind(`$.${collection}`, scope.accountGroupId, entity.id, entity.updatedAt, scope.actorUsername).first<{ username: string; snapshot: string }>();
    if (!source) throw expectedHttpError("state_conflict");
    sources[collection === "reviews" ? "review" : "standard"] = source;
  }
  const canonicalInput = { employeeId, reviewId, standardId: standard.id, employee, review, standard,
    sourceBinding: { employeeRecordId: employee.employeeRecordId, employeeVersion, ...sources },
    ...(text(input.id) ? { id: text(input.id) } : {}),
    ...(text(input.startDate, 10) ? { startDate: text(input.startDate, 10) } : {}),
    ...(text(input.endDate, 10) ? { endDate: text(input.endDate, 10) } : {}) };
  const guard = qualificationIdpWriteGuard(scope, { surface: "qualification", input_snapshot: JSON.stringify({ payload: { action: "idp", input: canonicalInput } }) })!;
  if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw expectedHttpError("state_conflict");
  const planState = await database.prepare(IDP_STATE).bind(scope.accountGroupId, review.id).first<{ snapshot: string }>();
  return { scope, workspace, employee, review, standard, canonicalInput, checks: [tenantTransactionCheck(database, guard.sql, ...guard.bindings),
    tenantTransactionCheck(database, `(${IDP_STATE})=?`, scope.accountGroupId, review.id, planState?.snapshot || "[]")] };
}

/** The plan, employee projection and audit are one mutation, never a follow-up best-effort sync. */
export async function saveQualificationIdp(database: D1Database, actor: AuthenticatedUser, value: unknown, expectedVersion: number) {
  if (!validIdpPayload(value)||value.source?.type==='talent_assessment'||!value.reviewId) throw expectedHttpError("invalid_request");
  const source = await loadQualificationIdpSource(database, actor, { employeeId: value.employeeId, reviewId: value.reviewId });
  const { scope, employee, review, standard } = source;
  const current = await getQualificationWorkspace(actor);
  if (!Number.isInteger(expectedVersion) || expectedVersion !== current.version) throw new QualificationWorkspaceConflictError();
  const existing = source.workspace.idps.find((item) => item.reviewId === review.id);
  if (existing && (existing.id !== value.id || existing.updatedAt !== value.updatedAt)) throw new QualificationWorkspaceConflictError();
  const strategy = deriveIdpStrategy(review, employee, standard);
  const now = new Date().toISOString();
  const plan: QualificationIdp = { ...value, id: existing?.id || `IDP-${review.id}`, employeeId: employee.id, reviewId: review.id,
    source:{type:'qualification_review',reviewId:review.id,strategy:strategy.strategy},
    employeeName: employee.name, employeePosition: employee.position, targetLevel: review.targetLevel,
    employeeSnapshot: employee, reviewSnapshot: review, updatedAt: now,
    strategy: strategy.strategy, strategyLabel: strategy.strategyLabel, currentLevel: strategy.currentLevel,
    comparisonLevel: strategy.comparisonLevel, strategyRationale: strategy.rationale };
  const auditId = crypto.randomUUID();
  const next = { ...current, version: current.version + 1, idps: [plan, ...current.idps.filter((item) => item.id !== plan.id)],
    audit: [{ id: auditId, action: "save_idp", actor: scope.actorUsername, entityId: plan.id, entityType: "idp" as const,
      detail: "保存发展计划并同步员工档案", createdAt: now }, ...current.audit].slice(0, 1200) };
  const progress = Math.round(plan.actions.reduce((sum, action) => sum + Math.min(100, Math.max(0, Number(action.progress))), 0) / plan.actions.length);
  const payload = JSON.stringify(next);
  if (payload.length > 2_000_000) throw expectedHttpError("payload_too_large");
  const before = await database.prepare("SELECT idp_plan_payload FROM employee_records WHERE account_group_id=? AND id=?")
    .bind(scope.accountGroupId, employee.employeeRecordId).first<{ idp_plan_payload: string }>();
  await runTenantTransaction(database, scope, [
    database.prepare("UPDATE qualification_workspaces SET payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND username=? AND version=?")
      .bind(payload, now, scope.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY, expectedVersion),
    database.prepare("UPDATE employee_records SET idp_plan_payload=?,idp_progress=?,version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='active'")
      .bind(JSON.stringify({ ...plan, progress }), progress, scope.actorUsername, now, scope.accountGroupId, employee.employeeRecordId, source.canonicalInput.sourceBinding.employeeVersion),
    database.prepare("INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at) VALUES(?,?,?,?,'idp_save',?,?,?,?)")
      .bind(scope.accountGroupId, auditId, employee.employeeRecordId, scope.actorUsername, "保存发展计划", before?.idp_plan_payload || "{}", JSON.stringify(plan), now),
  ], { requiredChanges: [0, 1, 2], checks: [...source.checks, ...qualificationMaterialReferenceChecks(database, scope, qualificationReferenceKeys(next))] });
  return next;
}
