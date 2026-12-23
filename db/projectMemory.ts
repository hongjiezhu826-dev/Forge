import { env } from "cloudflare:workers";
import { requireTenantScope } from "../app/auth/accountGroupContext";
import { knowledgeReadPredicate } from "./knowledgeTenancy";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import type { ForgeActivity, ForgeRelation, ForgeRelationTarget, ProjectActivityInput } from "./operatingMemory";
import { projectAccessCheck, projectAccessPredicate, projectScope, type ProjectActor } from "./projectTenancy";
import { tenantActivityStatements } from "./tenantActivity";
import { tenantMutationGuard } from "./tenantScope";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { readableApprovalIds, approvalReferenceChecks } from "./approvalReadModels";
import { readableImportIds } from "./operationImportAccess";
import { readableTemplateIds, templatePermission } from "./templateTenancy";
import { readableFileIds } from "./operationFileAccess";

const database = () => (env as { DB?: D1Database }).DB ?? null;
const clip = (value: string, max: number) => value.trim().slice(0, max);

async function visibleProject(db: D1Database, scope: TenantScope, projectId: string, management = false) {
  const access = projectAccessPredicate(scope, management);
  const guard = tenantMutationGuard(scope);
  return Boolean(await db.prepare(`SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql} AND ${guard.sql}`)
    .bind(scope.accountGroupId, projectId, ...access.bindings, ...guard.bindings).first());
}

/** Internal target vocabulary. Every stored reference must resolve in its enterprise. */
function targetPredicate(scope: TenantScope, projectId: string, type: string, id: string) {
  const access = projectAccessPredicate(scope);
  const management = projectAccessPredicate(scope, true);
  const template = templatePermission(scope);
  const bindings: unknown[] = [scope.accountGroupId, id];
  switch (type) {
    case "project": return { sql: `EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql})`, bindings: [...bindings, ...access.bindings] };
    case "task": case "work-item": return { sql: `EXISTS(SELECT 1 FROM forge_action_items t WHERE t.account_group_id=? AND t.id=? AND t.project_id=? AND t.deleted_at='' AND t.item_type<>'approval' AND t.source_type<>'approval')`, bindings: [...bindings, projectId] };
    case "deliverable": return { sql: `EXISTS(SELECT 1 FROM project_deliverables d JOIN forge_action_items t ON t.account_group_id=d.account_group_id AND t.id=d.task_id AND t.project_id=d.project_id AND t.deleted_at='' JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id WHERE d.account_group_id=? AND d.id=? AND d.project_id=? AND (d.visibility='project' OR ${management.sql}))`, bindings: [...bindings, projectId, ...management.bindings] };
    case "approval": return { sql: `EXISTS(SELECT 1 FROM forge_approvals a WHERE a.account_group_id=? AND a.id=? AND a.project_id=?)`, bindings: [...bindings, projectId] };
    case "cycle": return { sql: `EXISTS(SELECT 1 FROM forge_cycles c WHERE c.account_group_id=? AND c.id=? AND c.project_id=? AND c.status<>'archived')`, bindings: [...bindings, projectId] };
    case "template": return { sql: `EXISTS(SELECT 1 FROM forge_templates t JOIN project_hubs p ON p.account_group_id=t.account_group_id AND json_extract(p.payload,'$.templateSource.id')=t.id WHERE t.id=? AND p.id=? AND p.deleted_at='' AND ${template.sql})`, bindings: [id, projectId, ...template.bindings] };
    case "ai-run": return { sql: `EXISTS(SELECT 1 FROM forge_ai_runs r WHERE r.account_group_id=? AND r.id=? AND r.project_id=?)`, bindings: [...bindings, projectId] };
    case "knowledge": {
      const knowledge = knowledgeReadPredicate(scope);
      return { sql: `EXISTS(SELECT 1 FROM knowledge_items k WHERE k.id=? AND ${knowledge.sql})`, bindings: [id, ...knowledge.bindings] };
    }
    // These are user-authored local labels, not IDs used to retrieve another resource.
    case "decision": case "metric": return { sql: "?<>''", bindings: [id] };
    default: return { sql: "0=1", bindings: [] };
  }
}

/** Only compose inside a guarded tenant business transaction. */
export function prepareProjectActivityStatements(db: D1Database, input: ProjectActivityInput) {
  const scope = requireTenantScope({ accountGroup: input.accountGroup });
  if (scope.actorUsername.toLowerCase() !== input.username.toLowerCase()) throw expectedHttpError("access_denied");
  return tenantActivityStatements(db, scope, input);
}

export async function recordProjectActivity(input: ProjectActivityInput) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.username, input.accountGroup);
  const management = input.entityType === "project" && input.action === "note";
  if (!await visibleProject(db, scope, input.projectId, management)) throw expectedHttpError("resource_not_found");
  if (input.entityType === "project" && input.entityId !== input.projectId) throw expectedHttpError("resource_not_found");
  await runTenantTransaction(db, scope, tenantActivityStatements(db, scope, input), {
    checks: [projectAccessCheck(db, scope, input.projectId, { management })], requiredChanges: [0, 1],
  });
}

export async function listProjectMemory(projectId: string, actor?: ProjectActor) {
  const db = database();
  const empty = { relations: [] as ForgeRelation[], activities: [] as ForgeActivity[] };
  if (!db) return empty;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (!await visibleProject(db, scope, projectId)) return empty;
  const access = projectAccessPredicate(scope);
  const guard = tenantMutationGuard(scope);
  const [relations, activities] = await Promise.all([
    db.prepare(`SELECT r.* FROM forge_relations r JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id
      WHERE r.account_group_id=? AND (r.project_id=? OR (r.to_type='project' AND r.to_id=?))
      AND p.deleted_at='' AND ${access.sql} AND ${guard.sql} ORDER BY r.created_at DESC LIMIT 80`)
      .bind(scope.accountGroupId, projectId, projectId, ...access.bindings, ...guard.bindings).all<Record<string, string>>(),
    db.prepare(`SELECT e.* FROM forge_activity_events e JOIN project_hubs p ON p.account_group_id=e.account_group_id AND p.id=e.project_id
      WHERE e.account_group_id=? AND e.project_id=? AND p.deleted_at='' AND ${access.sql} AND ${guard.sql}
      AND NOT EXISTS(SELECT 1 FROM forge_activity_tombstones t WHERE t.account_group_id=e.account_group_id AND t.project_id=e.project_id AND t.activity_id=e.id)
      ORDER BY e.created_at DESC LIMIT 80`).bind(scope.accountGroupId, projectId, ...access.bindings, ...guard.bindings).all<Record<string, string>>(),
  ]);
  const importIds = await readableImportIds(db, scope, (activities.results ?? []).filter((row) => row.entity_type === "import").map((row) => row.entity_id));
  const templateIds = await readableTemplateIds(db, scope, (activities.results ?? []).filter((row) => row.entity_type === "template").map((row) => row.entity_id));
  const fileIds = await readableFileIds(db, scope, (activities.results ?? []).filter((row) => row.entity_type === "file").map((row) => row.entity_id));
  const approvalIds = await readableApprovalIds(db, scope, [
    ...(relations.results ?? []).flatMap((row) => [row.from_type === "approval" ? row.from_id : "", row.to_type === "approval" ? row.to_id : ""]),
    ...(activities.results ?? []).filter((row) => row.entity_type === "approval").map((row) => row.entity_id),
  ]);
  const hiddenRelations = new Set<string>();
  const visibleRelations: ForgeRelation[] = [];
  for (const row of relations.results ?? []) {
    if (row.from_type === "approval" && !approvalIds.has(row.from_id) || row.to_type === "approval" && !approvalIds.has(row.to_id)) {
      hiddenRelations.add(row.id); continue;
    }
    const from = targetPredicate(scope, row.project_id, row.from_type, row.from_id);
    const to = targetPredicate(scope, row.project_id, row.to_type, row.to_id);
    if (!await db.prepare(`SELECT 1 WHERE ${from.sql} AND ${to.sql} AND ${guard.sql}`).bind(...from.bindings, ...to.bindings, ...guard.bindings).first()) {
      hiddenRelations.add(row.id); continue;
    }
    visibleRelations.push({ id: row.id, projectId: row.project_id, fromType: row.from_type, fromId: row.from_id, relationType: row.relation_type,
      toType: row.to_type, toId: row.to_id, label: row.label, createdBy: row.created_by, createdAt: row.created_at });
  }
  return { relations: visibleRelations, activities: (activities.results ?? []).filter((row) =>
    (row.entity_type !== "approval" || approvalIds.has(row.entity_id)) && (row.entity_type !== "import" || importIds.has(row.entity_id))
    && (row.entity_type !== "template" || templateIds.has(row.entity_id))
    && (row.entity_type !== "file" || fileIds.has(row.entity_id))
    && (row.entity_type !== "relation" || !hiddenRelations.has(row.entity_id)))
    .map((row) => ({ id: row.id, projectId: row.project_id,
    username: row.username, entityType: row.entity_type, entityId: row.entity_id, action: row.action, summary: row.summary, detail: row.detail, createdAt: row.created_at })) };
}

export async function listProjectRelationTargets(projectId: string, actor?: ProjectActor) {
  const db = database();
  if (!db) return [] as ForgeRelationTarget[];
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (!await visibleProject(db, scope, projectId)) return [];
  const access = projectAccessPredicate(scope);
  const guard = tenantMutationGuard(scope);
  const parent = `p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql} AND ${guard.sql}`;
  const bindings = [scope.accountGroupId, projectId, ...access.bindings, ...guard.bindings];
  const management = projectAccessPredicate(scope, true);
  const template = templatePermission(scope);
  const [deliverables, approvals, cycles, templates, aiRuns] = await Promise.all([
    db.prepare(`SELECT d.id,d.source_name AS title,d.acceptance_status AS subtitle FROM project_deliverables d
      JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id
      JOIN forge_action_items t ON t.account_group_id=d.account_group_id AND t.id=d.task_id AND t.project_id=d.project_id AND t.deleted_at=''
      WHERE ${parent} AND (d.visibility='project' OR ${management.sql}) ORDER BY d.updated_at DESC LIMIT 80`).bind(...bindings, ...management.bindings).all<Record<string, string>>(),
    db.prepare(`SELECT a.id,a.title,a.status AS subtitle FROM forge_approvals a JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id
      WHERE ${parent} ORDER BY a.updated_at DESC LIMIT 80`).bind(...bindings).all<Record<string, string>>(),
    db.prepare(`SELECT c.id,c.title,c.status AS subtitle FROM forge_cycles c JOIN project_hubs p ON p.account_group_id=c.account_group_id AND p.id=c.project_id
      WHERE ${parent} AND c.status<>'archived' ORDER BY c.updated_at DESC LIMIT 80`).bind(...bindings).all<Record<string, string>>(),
    db.prepare(`SELECT t.id,t.name AS title,'V' || t.version AS subtitle FROM forge_templates t
      JOIN project_hubs p ON p.account_group_id=t.account_group_id AND json_extract(p.payload,'$.templateSource.id')=t.id
      WHERE ${parent} AND ${template.sql} LIMIT 1`).bind(...bindings, ...template.bindings).all<Record<string, string>>(),
    db.prepare(`SELECT r.id,r.surface AS title,r.status AS subtitle FROM forge_ai_runs r JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id
      WHERE ${parent} ORDER BY r.started_at DESC LIMIT 80`).bind(...bindings).all<Record<string, string>>(),
  ]);
  const shape = (type: string, href: string, rows: Record<string, string>[]) => rows.map((row) => ({ id: row.id, type,
    title: row.title || "未命名对象", subtitle: row.subtitle || "", href: `${href}${encodeURIComponent(row.id)}` }));
  const approvalIds = await readableApprovalIds(db, scope, (approvals.results ?? []).map((row) => row.id));
  return [...shape("deliverable", `/projects?id=${encodeURIComponent(projectId)}&deliverable=`, deliverables.results ?? []),
    ...shape("approval", "/approvals?focus=", (approvals.results ?? []).filter((row) => approvalIds.has(row.id))), ...shape("cycle", "/cycles?focus=", cycles.results ?? []),
    ...shape("template", "/templates?focus=", templates.results ?? []), ...shape("ai-run", "/ai-runs?focus=", aiRuns.results ?? [])];
}

export async function createProjectRelation(input: Omit<ForgeRelation, "id" | "createdAt"> & { accountGroup?: AccountGroupContext; targetTitle?: string }) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.createdBy, input.accountGroup);
  if (!await visibleProject(db, scope, input.projectId, true)) throw expectedHttpError("resource_not_found");
  const relation: ForgeRelation = { id: crypto.randomUUID(), projectId: input.projectId, fromType: clip(input.fromType, 40),
    fromId: clip(input.fromId, 160), relationType: clip(input.relationType, 40), toType: clip(input.toType, 40), toId: clip(input.toId, 160),
    label: clip(input.label, 320), createdBy: scope.actorUsername, createdAt: new Date().toISOString() };
  const from = targetPredicate(scope, relation.projectId, relation.fromType, relation.fromId);
  const to = targetPredicate(scope, relation.projectId, relation.toType, relation.toId);
  if (!await db.prepare(`SELECT 1 WHERE ${from.sql} AND ${to.sql}`).bind(...from.bindings, ...to.bindings).first()) throw expectedHttpError("resource_not_found");
  const approvalChecks = [
    ...(relation.fromType === "approval" ? await approvalReferenceChecks(db, scope, relation.fromId, relation.projectId) : []),
    ...(relation.toType === "approval" ? await approvalReferenceChecks(db, scope, relation.toId, relation.projectId) : []),
  ];
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_relations(account_group_id,id,project_id,from_type,from_id,relation_type,to_type,to_id,label,created_by,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, relation.id, relation.projectId, relation.fromType, relation.fromId, relation.relationType,
      relation.toType, relation.toId, relation.label, relation.createdBy, relation.createdAt),
  ...tenantActivityStatements(db, scope, { projectId: relation.projectId, entityType: "relation", entityId: relation.id, action: "link",
    summary: `建立项目关联：${clip(input.targetTitle || relation.label || relation.toId, 200)}`, detail: relation.label })], {
    checks: [...approvalChecks, projectAccessCheck(db, scope, relation.projectId, { management: true }), tenantTransactionCheck(db, `${from.sql} AND ${to.sql}`, ...from.bindings, ...to.bindings)],
    requiredChanges: [0, 1, 2],
  });
  return relation;
}

export async function deleteProjectRelation(projectId: string, id: string, actor?: ProjectActor) {
  const db = database();
  if (!db) return false;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (!await visibleProject(db, scope, projectId, true)) return false;
  const [result] = await runTenantTransaction(db, scope, [db.prepare("DELETE FROM forge_relations WHERE account_group_id=? AND project_id=? AND id=?")
    .bind(scope.accountGroupId, projectId, id)], { checks: [projectAccessCheck(db, scope, projectId, { management: true })] });
  return Number(result.meta.changes ?? 0) > 0;
}

export async function deleteProjectActivity(projectId: string, id: string, username: string, _isOwner: boolean, accountGroup?: AccountGroupContext) {
  const db = database();
  if (!db) return false;
  const scope = await projectScope(db, username, accountGroup);
  if (!await visibleProject(db, scope, projectId)) return false;
  const manage = projectAccessPredicate(scope, true);
  const predicate = `EXISTS(SELECT 1 FROM forge_activity_events e JOIN project_hubs p ON p.account_group_id=e.account_group_id AND p.id=e.project_id
    WHERE e.account_group_id=? AND e.project_id=? AND e.id=? AND p.deleted_at='' AND (lower(e.username)=lower(?) OR ${manage.sql}))`;
  const bindings = [scope.accountGroupId, projectId, id, scope.actorUsername, ...manage.bindings];
  if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(...bindings).first()) return false;
  const [result] = await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_activity_tombstones(account_group_id,activity_id,project_id,deleted_by,deleted_at)
    VALUES(?,?,?,?,?) ON CONFLICT(account_group_id,activity_id) DO NOTHING`).bind(scope.accountGroupId, id, projectId, scope.actorUsername, new Date().toISOString())],
  { checks: [projectAccessCheck(db, scope, projectId), tenantTransactionCheck(db, predicate, ...bindings)] });
  return Number(result.meta.changes ?? 0) > 0;
}
