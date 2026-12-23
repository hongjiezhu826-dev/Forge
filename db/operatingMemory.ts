import { hasOwnerPermissions } from "../app/auth/roles";
import { env } from "cloudflare:workers";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { compensationScope, type CompensationActor } from "./compensationTenant";
import { canAccessCompensationModels, canManageCompensationModels } from "./approvalTargets";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantActivityStatements } from "./tenantActivity";

export { publishPendingDomainEvents } from "./domainEvents";

export type ForgeRelation = {
  id: string;
  projectId: string;
  fromType: string;
  fromId: string;
  relationType: string;
  toType: string;
  toId: string;
  label: string;
  createdBy: string;
  createdAt: string;
};

export type ForgeActivity = {
  id: string;
  projectId: string;
  username: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  detail: string;
  createdAt: string;
};

export type ForgeRelationTarget = {
  id: string;
  type: string;
  title: string;
  subtitle: string;
  href: string;
};

export type CompensationParameters = {
  targetValue: number;
  thresholdPct: number;
  baseRatePct: number;
  acceleratorRatePct: number;
  capAmount: number;
};

export type CompensationModel = {
  id: string;
  projectId: string;
  name: string;
  scope: string;
  valueBase: string;
  parameters: CompensationParameters;
  version: number;
  effectiveFrom: string;
  status: "draft" | "active" | "archived";
  createdAt: string;
  updatedAt: string;
};

export type CompensationRun = {
  id: string;
  modelId: string;
  inputSnapshot: unknown;
  resultSnapshot: unknown;
  createdAt: string;
};

export type ProjectActivityInput = Omit<ForgeActivity, "id" | "createdAt"> & { accountGroup?: AccountGroupContext };

function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

export async function ensureOperatingMemoryFoundation(db: D1Database) {
  await db.prepare("SELECT account_group_id FROM forge_activity_events LIMIT 0").all();
}

function clip(value: unknown, max = 1_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseJson(value: string) {
  try { return JSON.parse(value) as unknown; } catch { return null; }
}

export { prepareProjectActivityStatements, recordProjectActivity, listProjectMemory, listProjectRelationTargets,
  createProjectRelation, deleteProjectRelation, deleteProjectActivity } from "./projectMemory";

export async function getContinuity(username: string, surface: "quickstart" | "rookie", accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, username, accountGroup);
  const row = await db.prepare(`SELECT payload,summary,updated_at FROM forge_continuity_sessions WHERE account_group_id=? AND lower(username)=lower(?) AND surface=?`)
    .bind(scope.accountGroupId, scope.actorUsername, surface).first<{ payload: string; summary: string; updated_at: string }>();
  return row ? { payload: parseJson(row.payload), summary: row.summary, updatedAt: row.updated_at } : null;
}

export async function saveContinuity(username: string, surface: "quickstart" | "rookie", payload: unknown, summary: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, accountGroup);
  const serialized = JSON.stringify(payload);
  if (serialized.length > 450_000) throw expectedHttpError("payload_too_large");
  const updatedAt = new Date().toISOString();
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_continuity_sessions(account_group_id,username,surface,payload,summary,updated_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(account_group_id,username,surface) DO UPDATE SET payload=excluded.payload,summary=excluded.summary,updated_at=excluded.updated_at`)
    .bind(scope.accountGroupId, scope.actorUsername, surface, serialized, clip(summary, 320), updatedAt)], { requiredChanges: [0] });
  return updatedAt;
}

export async function clearContinuity(username: string, surface: "quickstart" | "rookie", accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return;
  const scope = await projectScope(db, username, accountGroup);
  await runTenantTransaction(db, scope, [db.prepare("DELETE FROM forge_continuity_sessions WHERE account_group_id=? AND lower(username)=lower(?) AND surface=?")
    .bind(scope.accountGroupId, scope.actorUsername, surface)]);
}

type ModelRow = { id: string; project_id: string; name: string; scope: string; value_base: string; parameters: string; version: number; effective_from: string; status: CompensationModel["status"]; created_at: string; updated_at: string };
type RunRow = { id: string; model_id: string; input_snapshot: string; result_snapshot: string; created_at: string };

function modelFromRow(row: ModelRow): CompensationModel {
  return { id: row.id, projectId: row.project_id, name: row.name, scope: row.scope, valueBase: row.value_base, parameters: (parseJson(row.parameters) ?? {}) as CompensationParameters, version: row.version, effectiveFrom: row.effective_from, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at };
}

function compensationProjectAccess(scope: TenantScope) {
  return {
    sql: `project.account_group_id=? AND project.deleted_at='' AND (?=1 OR EXISTS(
      SELECT 1 FROM project_members member WHERE member.account_group_id=project.account_group_id
        AND member.project_id=project.id AND member.status='active' AND lower(member.username)=lower(?)
    ))`,
    bindings: [scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername],
  };
}

function compensationModelAccess(scope: TenantScope) {
  const project = compensationProjectAccess(scope);
  return {
    sql: `model.account_group_id=? AND (?=1 OR lower(model.username)=lower(?))
      AND (model.project_id='' OR EXISTS(SELECT 1 FROM project_hubs project WHERE project.id=model.project_id AND ${project.sql}))`,
    bindings: [scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, ...project.bindings],
  };
}

async function compensationModelScope(db: D1Database, actor: CompensationActor, write = false) {
  const scope = await compensationScope(db, actor);
  if (!(write ? canManageCompensationModels(scope.effectiveRole) : canAccessCompensationModels(scope.effectiveRole))) {
    throw expectedHttpError("access_denied");
  }
  return scope;
}

export async function listCompensationWorkbench(actor: CompensationActor) {
  const db = getD1();
  if (!db) return { models: [] as CompensationModel[], runs: [] as CompensationRun[] };
  const scope = await compensationModelScope(db, actor);
  const access = compensationModelAccess(scope);
  const [models, runs] = await Promise.all([
    db.prepare(`SELECT model.* FROM compensation_models model WHERE ${access.sql} ORDER BY model.updated_at DESC LIMIT 40`)
      .bind(...access.bindings).all<ModelRow>(),
    db.prepare(`SELECT run.id,run.model_id,run.input_snapshot,run.result_snapshot,run.created_at
      FROM compensation_runs run JOIN compensation_models model ON model.account_group_id=run.account_group_id AND model.id=run.model_id
      WHERE ${access.sql} AND (?=1 OR lower(run.username)=lower(?)) ORDER BY run.created_at DESC LIMIT 60`)
      .bind(...access.bindings, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername).all<RunRow>(),
  ]);
  return {
    models: (models.results ?? []).map(modelFromRow),
    runs: (runs.results ?? []).map((row) => ({ id: row.id, modelId: row.model_id, inputSnapshot: parseJson(row.input_snapshot), resultSnapshot: parseJson(row.result_snapshot), createdAt: row.created_at })),
  };
}

function cleanParameters(value: Partial<CompensationParameters>): CompensationParameters {
  const number = (input: unknown, min: number, max: number) => Math.max(min, Math.min(max, Number(input) || 0));
  return { targetValue: number(value.targetValue, 0, 1e12), thresholdPct: number(value.thresholdPct, 0, 200), baseRatePct: number(value.baseRatePct, 0, 100), acceleratorRatePct: number(value.acceleratorRatePct, 0, 200), capAmount: number(value.capAmount, 0, 1e12) };
}

export async function createCompensationModel(actor: CompensationActor, input: { projectId: string; name: string; scope: string; valueBase: string; parameters: Partial<CompensationParameters>; effectiveFrom?: string; basedOnId?: string }) {
  const db = getD1();
  if (!db) throw unexpectedDomainError();
  const scope = await compensationModelScope(db, actor, true);
  const projectId = clip(input.projectId, 100);
  const project = compensationProjectAccess(scope);
  if (!projectId || !await db.prepare(`SELECT project.id FROM project_hubs project WHERE project.id=? AND ${project.sql}`)
    .bind(projectId, ...project.bindings).first()) throw expectedHttpError("resource_not_found");
  const checks = [tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM project_hubs project WHERE project.id=? AND ${project.sql})`, projectId, ...project.bindings)];
  let version = 1;
  if (input.basedOnId) {
    const access = compensationModelAccess(scope);
    const base = await db.prepare(`SELECT model.version FROM compensation_models model WHERE model.id=? AND model.project_id=? AND ${access.sql}`)
      .bind(input.basedOnId, projectId, ...access.bindings).first<{ version: number }>();
    if (!base) throw expectedHttpError("resource_not_found");
    version = base.version + 1;
    checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM compensation_models model WHERE model.id=? AND model.project_id=? AND model.version=? AND ${access.sql})`,
      input.basedOnId, projectId, base.version, ...access.bindings));
  }
  const now = new Date().toISOString();
  const model: CompensationModel = { id: crypto.randomUUID(), projectId, name: clip(input.name, 160) || "未命名薪酬模型", scope: clip(input.scope, 200), valueBase: clip(input.valueBase, 200), parameters: cleanParameters(input.parameters), version, effectiveFrom: clip(input.effectiveFrom, 20), status: "draft", createdAt: now, updatedAt: now };
  await runTenantTransaction(db, scope, [
    db.prepare(`INSERT INTO compensation_models (account_group_id,id,username,project_id,name,scope,value_base,parameters,version,effective_from,status,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, model.id, scope.actorUsername, model.projectId, model.name, model.scope, model.valueBase, JSON.stringify(model.parameters), model.version, model.effectiveFrom, model.status, now, now),
    ...tenantActivityStatements(db, scope, { projectId, entityType: "compensation-model", entityId: model.id, action: "create",
      summary: `建立薪酬模型：${model.name} V${model.version}`, detail: `适用范围：${model.scope || "未填写"}` }),
  ], { checks, requiredChanges: [0] });
  return model;
}

export async function updateCompensationModelStatus(actor: CompensationActor, id: string, status: CompensationModel["status"]) {
  const db = getD1();
  if (!db) return false;
  const scope = await compensationModelScope(db, actor, true);
  if (!["draft", "active", "archived"].includes(status)) throw expectedHttpError("invalid_request");
  const access = compensationModelAccess(scope);
  const row = await db.prepare(`SELECT model.* FROM compensation_models model WHERE model.id=? AND ${access.sql}`)
    .bind(id, ...access.bindings).first<ModelRow>();
  if (!row) return false;
  await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE compensation_models SET status=?,updated_at=? WHERE account_group_id=? AND id=? AND updated_at=?`)
      .bind(status, new Date().toISOString(), scope.accountGroupId, id, row.updated_at),
    ...tenantActivityStatements(db, scope, { projectId: row.project_id, entityType: "compensation-model", entityId: id,
      action: "status.updated", summary: `更新薪酬模型状态：${row.name}`, detail: status }),
  ], { requiredChanges: [0], checks: [tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM compensation_models model WHERE model.id=? AND ${access.sql})`, id, ...access.bindings)] });
  return true;
}

export async function saveCompensationRun(actor: CompensationActor, modelId: string, inputSnapshot: unknown, resultSnapshot: unknown) {
  const db = getD1();
  if (!db) throw unexpectedDomainError();
  const scope = await compensationModelScope(db, actor, true);
  const access = compensationModelAccess(scope);
  const owned = await db.prepare(`SELECT model.* FROM compensation_models model WHERE model.id=? AND ${access.sql}`)
    .bind(modelId, ...access.bindings).first<ModelRow>();
  if (!owned) throw expectedHttpError("resource_not_found");
  const run: CompensationRun = { id: crypto.randomUUID(), modelId, inputSnapshot, resultSnapshot, createdAt: new Date().toISOString() };
  await runTenantTransaction(db, scope, [
    db.prepare(`INSERT INTO compensation_runs (account_group_id,id,model_id,username,input_snapshot,result_snapshot,created_at) VALUES (?,?,?,?,?,?,?)`)
      .bind(scope.accountGroupId, run.id, modelId, scope.actorUsername, JSON.stringify(inputSnapshot), JSON.stringify(resultSnapshot), run.createdAt),
    ...tenantActivityStatements(db, scope, { projectId: owned.project_id, entityType: "compensation-run", entityId: run.id,
      action: "create", summary: `运行薪酬模型：${owned.name}`, detail: `V${owned.version}` }),
  ], { requiredChanges: [0], checks: [tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM compensation_models model WHERE model.id=? AND model.updated_at=? AND ${access.sql})`, modelId, owned.updated_at, ...access.bindings)] });
  return run;
}

export { ensureKnowledgeBaselines, getKnowledgeImpact, type KnowledgeImpact } from "./knowledgeImpact";
