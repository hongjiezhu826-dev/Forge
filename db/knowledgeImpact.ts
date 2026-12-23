import { env } from "cloudflare:workers";
import { hasOwnerPermissions } from "../app/auth/roles";
import type { AccountGroupContext } from "./accountGroupTypes";
import type { KnowledgeItem } from "./knowledgeLibrary";
import { knowledgeReadPredicate, knowledgeScope, type KnowledgeActor } from "./knowledgeTenancy";
import { projectAccessPredicate, projectScope } from "./projectTenancy";
import { tenantMutationGuard } from "./tenantScope";
import { runTenantTransaction } from "./tenantTransactions";

const database = () => (env as { DB?: D1Database }).DB ?? null;
function stringArray(value: string): string[] {
  try { const result = JSON.parse(value) as unknown; return Array.isArray(result) ? result.filter((item): item is string => typeof item === "string") : []; }
  catch { return []; }
}

export type KnowledgeImpact = { revisionCount: number; relationCount: number; usageCount: number; projectCount: number; adopted: number; modified: number;
  rejected: number; lastUsedAt: string; projects: Array<{ id: string; name: string }> };

export async function ensureKnowledgeBaselines(items: KnowledgeItem[], username: string, accountGroup?: AccountGroupContext) {
  const db = database();
  if (!db) return;
  const scope = await projectScope(db, username, accountGroup);
  const access = knowledgeReadPredicate(scope, true);
  const now = new Date().toISOString();
  const statements = [...new Set(items.map(({ id }) => id))].slice(0, 160).map((id) => db.prepare(`INSERT INTO knowledge_revisions
    (account_group_id,id,knowledge_id,version,snapshot,change_note,created_by,created_at)
    SELECT k.account_group_id,?,k.id,1,json_object('title',k.title,'summary',k.summary,'reuse',k.reuse_rule,'boundary',k.boundary,'evidenceGrade',k.evidence_grade,'sourceRef',k.source_ref),
      '建立可追溯基线',?,? FROM knowledge_items k WHERE k.id=? AND ${access.sql}
    ON CONFLICT(account_group_id,knowledge_id,version) DO NOTHING`).bind(crypto.randomUUID(), scope.actorUsername, now, id, ...access.bindings));
  if (statements.length) await runTenantTransaction(db, scope, statements);
}

export async function getKnowledgeImpact(ids: string[], actor?: KnowledgeActor) {
  const db = database();
  const map: Record<string, KnowledgeImpact> = Object.fromEntries(ids.map((id) => [id,
    { revisionCount: 0, relationCount: 0, usageCount: 0, projectCount: 0, adopted: 0, modified: 0, rejected: 0, lastUsedAt: "", projects: [] }]));
  if (!db) return map;
  const scope = await knowledgeScope(db, actor);
  if (!ids.length) return map;
  const knowledge = knowledgeReadPredicate(scope, true);
  const guard = tenantMutationGuard(scope);
  const accessible = await db.prepare(`SELECT k.id FROM knowledge_items k WHERE ${knowledge.sql} AND ${guard.sql} AND k.id IN(SELECT value FROM json_each(?))`)
    .bind(...knowledge.bindings, ...guard.bindings, JSON.stringify(ids.slice(0, 2000))).all<{ id: string }>();
  const allowed = new Set((accessible.results ?? []).map(({ id }) => id));
  if (!allowed.size) return map;
  const project = projectAccessPredicate(scope);
  const projectPredicate = `p.account_group_id=? AND p.deleted_at='' AND (?=1 OR ${project.sql})`;
  const projectBindings = [scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, ...project.bindings];
  const [revisions, relations, usages, feedback, projects] = await Promise.all([
    db.prepare(`SELECT r.knowledge_id,COUNT(*) AS total FROM knowledge_revisions r JOIN knowledge_items k ON k.account_group_id=r.account_group_id AND k.id=r.knowledge_id
      WHERE ${knowledge.sql} AND ${guard.sql} GROUP BY r.knowledge_id`).bind(...knowledge.bindings, ...guard.bindings).all<{ knowledge_id: string; total: number }>(),
    db.prepare(`SELECT r.project_id,r.from_type,r.from_id,r.to_type,r.to_id FROM forge_relations r
      JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id
      WHERE ${projectPredicate} AND ${guard.sql} AND (r.from_type='knowledge' OR r.to_type='knowledge')`)
      .bind(...projectBindings, ...guard.bindings).all<{ project_id: string; from_type: string; from_id: string; to_type: string; to_id: string }>(),
    db.prepare(`SELECT u.project_id,u.knowledge_ids,u.created_at FROM knowledge_usage_events u
      WHERE u.account_group_id=? AND ${guard.sql} AND (u.project_id='' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=u.account_group_id AND p.id=u.project_id AND ${projectPredicate}))
      ORDER BY u.created_at DESC LIMIT 2000`).bind(scope.accountGroupId, ...guard.bindings, ...projectBindings).all<{ project_id: string; knowledge_ids: string; created_at: string }>(),
    db.prepare(`SELECT f.project_id,f.adoption,f.knowledge_ids FROM project_feedback f
      WHERE f.account_group_id=? AND ${guard.sql} AND (f.project_id='' OR f.project_id LIKE 'manual-%' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=f.account_group_id AND p.id=f.project_id AND ${projectPredicate}))
      ORDER BY f.created_at DESC LIMIT 2000`).bind(scope.accountGroupId, ...guard.bindings, ...projectBindings).all<{ project_id: string; adoption: string; knowledge_ids: string }>(),
    db.prepare(`SELECT p.id,p.name FROM project_hubs p WHERE ${projectPredicate} AND ${guard.sql} ORDER BY p.updated_at DESC LIMIT 1000`)
      .bind(...projectBindings, ...guard.bindings).all<{ id: string; name: string }>(),
  ]);
  const projectNames = new Map((projects.results ?? []).map(({ id, name }) => [id, name]));
  const referenced: Record<string, Set<string>> = {};
  const addProject = (id: string, projectId: string) => { if (projectNames.has(projectId)) (referenced[id] ??= new Set()).add(projectId); };
  for (const row of revisions.results ?? []) if (allowed.has(row.knowledge_id)) map[row.knowledge_id].revisionCount = Number(row.total);
  for (const row of relations.results ?? []) {
    const id = row.from_type === "knowledge" ? row.from_id : row.to_id;
    if (allowed.has(id)) { map[id].relationCount++; addProject(id, row.project_id); }
  }
  for (const row of usages.results ?? []) for (const id of stringArray(row.knowledge_ids)) if (allowed.has(id)) {
    map[id].usageCount++; map[id].lastUsedAt ||= row.created_at; addProject(id, row.project_id);
  }
  for (const row of feedback.results ?? []) for (const id of stringArray(row.knowledge_ids)) if (allowed.has(id)) {
    if (row.adoption === "adopted" || row.adoption === "modified" || row.adoption === "rejected") map[id][row.adoption]++;
    addProject(id, row.project_id);
  }
  for (const id of allowed) {
    const projectIds = [...(referenced[id] ?? [])];
    map[id].projectCount = projectIds.length;
    map[id].projects = projectIds.slice(0, 12).map((projectId) => ({ id: projectId, name: projectNames.get(projectId)! }));
  }
  return map;
}
