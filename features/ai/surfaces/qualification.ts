import { env } from "cloudflare:workers";
import { validIdpPayload } from "../../../app/qualification/idpValidation";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../../db/qualification";
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from "../../../db/qualificationFiles";
import { runTenantTransaction, tenantTransactionCheck } from "../../../db/tenantTransactions";
import { AiApplyVersionConflictError } from "../errors";
import { getAiApplyReceiptContext } from "../runRepository";
import type { AiApplyReceipt, AiRunView } from "../runTypes";
import { isRecord, json, providerInput, type AiApplyInspection, type AiApplyResult, type AiExecutor, type AiSurfaceHandler } from "./shared";

type QualificationGenerationEnvelope = Readonly<{
  action: "standard" | "profile" | "review" | "idp";
  input: Record<string, unknown>;
  source: "provider" | "rules-fallback";
  workspaceVersion: number;
}>;

const QUALIFICATION_FULL_EDIT_ROLES = new Set(["department_manager", "owner", "hrbp", "hrvp", "admin", "compensation_performance", "member"]);

function qualificationPayload(run: AiRunView): QualificationGenerationEnvelope {
  const snapshot = isRecord(run.inputSnapshot) && isRecord(run.inputSnapshot.data)
    ? run.inputSnapshot.data
    : run.inputSnapshot;
  if (!isRecord(snapshot)) throw new AiApplyVersionConflictError("Qualification AI input changed");
  const rawPayload = snapshot.contract === "forge-ai-provider/v1"
    ? providerInput(run.inputSnapshot).payload
    : snapshot.contract === "qualification-rules/v1"
      ? snapshot.payload
      : null;
  if (!isRecord(rawPayload)
    || !isRecord(rawPayload.input)
    || (rawPayload.source !== "provider" && rawPayload.source !== "rules-fallback")
    || !["standard", "profile", "review", "idp"].includes(String(rawPayload.action))) {
    throw new AiApplyVersionConflictError("Qualification AI input changed");
  }
  return {
    action: rawPayload.action as QualificationGenerationEnvelope["action"],
    input: rawPayload.input,
    source: rawPayload.source,
    workspaceVersion: Math.max(0, Math.trunc(Number(rawPayload.workspaceVersion) || 0)),
  };
}

function qualificationOutput(run: AiRunView) {
  const output = isRecord(run.outputSnapshot) ? run.outputSnapshot : null;
  const result = output && isRecord(output.result) ? output.result : null;
  if (!output || !result || typeof result.id !== "string" || !result.id.trim()) {
    throw new AiApplyVersionConflictError("Qualification generated result is incomplete");
  }
  return { output, result };
}

function qualificationWorkspace(value: unknown) {
  if (!isRecord(value)
    || !Array.isArray(value.standards)
    || !Array.isArray(value.employees)
    || !Array.isArray(value.reviews)
    || !Array.isArray(value.idps)
    || !Array.isArray(value.trash)
    || !Array.isArray(value.audit)) {
    throw new AiApplyVersionConflictError("Qualification workspace is invalid");
  }
  return value;
}

function replaceQualificationEntity(items: unknown[], result: Record<string, unknown>) {
  const index = items.findIndex((item) => isRecord(item) && item.id === result.id);
  if (index < 0) return [result, ...items];
  return items.map((item, itemIndex) => itemIndex === index ? result : item);
}

export async function qualificationWorkspaceApply(
  database: D1Database,
  run: AiRunView,
  receipt: AiApplyReceipt,
): Promise<AiApplyResult> {
  const context = await getAiApplyReceiptContext(database, receipt);
  const scope = context.scope;
  if (context.run.runKey !== run.runKey) throw new AiApplyVersionConflictError("Qualification apply run changed");
  run = context.run;
  receipt = context.receipt;
  const payload = qualificationPayload(run);
  const { result: generatedResult } = qualificationOutput(run);
  let result: Record<string, unknown> = payload.action === "standard"
    ? { ...generatedResult, id: `STD-AI-${run.ref.id}`, status: "draft", version: "V1.0" }
    : generatedResult;
  const sourceChecks: D1PreparedStatement[] = [];
  let idpEmployee: { id: string; version: number; before: string } | undefined;
  if (payload.action === "idp") {
    const { loadQualificationIdpSource } = await import("../../../db/qualificationIdp");
    const source = await loadQualificationIdpSource(database, {
      userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope,
      platformRole: scope.platformRole, tokenVersion: scope.actorTokenVersion, displayName: scope.actorUsername, avatarKey: "",
    }, payload.input);
    const { deriveIdpStrategy } = await import("../../../app/qualification/idpStrategy");
    const strategy = deriveIdpStrategy(source.review, source.employee, source.standard);
    const existing = source.workspace.idps.find((item) => item.reviewId === source.review.id);
    result = { ...result, id: existing?.id || `IDP-${source.review.id}`, employeeId: source.employee.id, reviewId: source.review.id,
      source: { type: "qualification_review", reviewId: source.review.id, strategy: strategy.strategy },
      employeeName: source.employee.name, employeePosition: source.employee.position, targetLevel: source.review.targetLevel,
      employeeSnapshot: source.employee, reviewSnapshot: source.review, strategy: strategy.strategy,
      strategyLabel: strategy.strategyLabel, currentLevel: strategy.currentLevel, comparisonLevel: strategy.comparisonLevel, strategyRationale: strategy.rationale };
    if (!validIdpPayload(result)) throw new AiApplyVersionConflictError("IDP must contain two complete four-quarter goals");
    sourceChecks.push(...source.checks);
    const master = await database.prepare("SELECT idp_plan_payload FROM employee_records WHERE account_group_id=? AND id=? AND version=?")
      .bind(scope.accountGroupId, source.employee.employeeRecordId, source.canonicalInput.sourceBinding.employeeVersion).first<{idp_plan_payload:string}>();
    if (!master) throw new AiApplyVersionConflictError("IDP employee version changed");
    idpEmployee = { id: source.employee.employeeRecordId, version: source.canonicalInput.sourceBinding.employeeVersion, before: master.idp_plan_payload };
  }
  if (receipt.targetType !== "qualification-workspace"
    || (receipt.targetId !== "self" && receipt.targetId.toLowerCase() !== run.username.toLowerCase())
    || payload.workspaceVersion !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Qualification workspace apply target changed");
  }
  const row = await database.prepare("SELECT payload,version FROM qualification_workspaces WHERE account_group_id=? AND lower(username)=lower(?)")
    .bind(scope.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY).first<{ payload: string; version: number }>();
  if (!row || Number(row.version) !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Qualification workspace version changed");
  }
  if (payload.action !== "idp" && !QUALIFICATION_FULL_EDIT_ROLES.has(scope.effectiveRole)) {
    throw new AiApplyVersionConflictError("Qualification apply access changed");
  }
  let workspace: Record<string, unknown>;
  try {
    workspace = qualificationWorkspace(JSON.parse(row.payload));
  } catch (error) {
    if (error instanceof AiApplyVersionConflictError) throw error;
    throw new AiApplyVersionConflictError("Qualification workspace is invalid");
  }
  if (Number(workspace.version) !== receipt.targetVersionBefore) {
    throw new AiApplyVersionConflictError("Qualification workspace version changed");
  }
  const collectionByAction = {
    idp: "idps",
    profile: "employees",
    review: "reviews",
    standard: "standards",
  } as const;
  const entityTypeByAction = {
    idp: "idp",
    profile: "employee",
    review: "review",
    standard: "standard",
  } as const;
  const collection = collectionByAction[payload.action];
  const nextVersion = receipt.targetVersionBefore + 1;
  const appliedAt = new Date().toISOString();
  const auditId = `qualification-ai:${receipt.id}`;
  const nextWorkspace = {
    ...workspace,
    [collection]: replaceQualificationEntity(workspace[collection] as unknown[], result),
    audit: [{
      action: `apply_${payload.source}_${payload.action}`,
      actor: receipt.reviewerUsername,
      createdAt: appliedAt,
      detail: payload.source === "provider"
        ? "已审核并应用 AI 服务商生成的任职资格候选结果。"
        : "已审核并应用规则生成的候选结果（非 AI）。",
      entityId: result.id,
      entityType: entityTypeByAction[payload.action],
      id: auditId,
    }, ...(workspace.audit as unknown[])].slice(0, 1_200),
    version: nextVersion,
  };
  const checks = [...sourceChecks, ...qualificationMaterialReferenceChecks(database, scope, qualificationReferenceKeys(nextWorkspace))];
  if (typeof result.employeeRecordId === "string" && result.employeeRecordId) {
    checks.push(tenantTransactionCheck(database,
      "EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND status='active')",
      scope.accountGroupId, result.employeeRecordId));
  }
  const mutations = [
    database.prepare("UPDATE qualification_workspaces SET payload=?,version=?,updated_at=? WHERE account_group_id=? AND lower(username)=lower(?) AND version=?")
      .bind(json(nextWorkspace), nextVersion, appliedAt, scope.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY, receipt.targetVersionBefore),
  ];
  if (idpEmployee) {
    if (!validIdpPayload(result)) throw new AiApplyVersionConflictError("IDP plan changed");
    const progress = Math.round(result.actions.reduce((sum, action) => sum + action.progress, 0) / result.actions.length);
    mutations.push(
      database.prepare("UPDATE employee_records SET idp_plan_payload=?,idp_progress=?,version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='active'")
        .bind(json({...result, progress}), progress, scope.actorUsername, appliedAt, scope.accountGroupId, idpEmployee.id, idpEmployee.version),
      database.prepare("INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at) VALUES(?,?,?,?,'idp_ai_apply','确认并回填发展计划',?,?,?)")
        .bind(scope.accountGroupId, auditId, idpEmployee.id, scope.actorUsername, idpEmployee.before,
          json({plan:result, employeeVersion:idpEmployee.version+1, workspaceVersion:nextVersion, receiptId:receipt.id}), appliedAt),
    );
  }
  const [statement] = await runTenantTransaction(database, scope, mutations,
    { requiredChanges: mutations.map((_, index) => index), checks });
  if (!statement.meta.changes) throw new AiApplyVersionConflictError("Qualification workspace version changed");
  return {
    afterSnapshot: {
      action: payload.action,
      entityId: result.id,
      source: payload.source,
      workspaceVersion: nextVersion,
    },
    auditId,
    targetVersionAfter: nextVersion,
  };
}

async function qualificationReceiptRun(receipt: AiApplyReceipt) {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) throw new Error("AI_APPLY_DATABASE_UNAVAILABLE");
  const context = await getAiApplyReceiptContext(database, receipt);
  receipt = context.receipt;
  const run = context.run;
  const ref = run.ref;
  if (!run || run.runKey !== receipt.runKey || run.surface !== "qualification" || ref.store !== "generic") {
    throw new AiApplyVersionConflictError("Qualification AI apply run changed");
  }
  return { database, run };
}

async function applyQualificationSurface(receipt: AiApplyReceipt) {
  const { database, run } = await qualificationReceiptRun(receipt);
  return qualificationWorkspaceApply(database, run, receipt);
}

async function inspectQualificationApply(receipt: AiApplyReceipt): Promise<AiApplyInspection> {
  const { database, run } = await qualificationReceiptRun(receipt);
  qualificationPayload(run);
  const row = await database.prepare("SELECT payload,version FROM qualification_workspaces WHERE account_group_id=? AND lower(username)=lower(?)")
    .bind(run.ref.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY).first<{ payload: string; version: number }>();
  if (!row) return { state: "diverged" };
  let workspace: Record<string, unknown>;
  try { workspace = qualificationWorkspace(JSON.parse(row.payload)); } catch { return { state: "diverged" }; }
  const auditId = `qualification-ai:${receipt.id}`;
  const applied = (workspace.audit as unknown[]).find((item): item is Record<string, unknown> => isRecord(item) && item.id === auditId);
  if (applied) {
    const payload = qualificationPayload(run);
    const entityId = applied.entityId;
    if (typeof entityId !== "string" || !entityId) return { state: "diverged" };
    const targetVersionAfter = receipt.targetVersionBefore + 1;
    return {
      state: "applied",
      afterSnapshot: { action: payload.action, entityId, source: payload.source, workspaceVersion: targetVersionAfter },
      auditId,
      targetVersionAfter,
    };
  }
  return Number(row.version) === receipt.targetVersionBefore ? { state: "before" } : { state: "diverged" };
}

export function qualificationProviderHandler(executeProvider: AiExecutor): AiSurfaceHandler {
  return {
    apply: applyQualificationSurface,
    execute: executeProvider,
    inspectApply: inspectQualificationApply,
  };
}
