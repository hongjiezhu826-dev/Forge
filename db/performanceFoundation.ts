import { env } from "cloudflare:workers";
import { readableFileIds } from "./operationFileAccess";
import { readableApprovalIds } from "./approvalReadModels";
import { readableImportIds } from "./operationImportAccess";
import { readableGenericAiRunIds } from "../features/ai/runRepository";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";

import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import type { AccountGroupContext } from "./accountGroupTypes";
import { projectScope, type ProjectActor } from "./projectTenancy";
import { expectedHttpError } from "../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantMutationGuard } from "./tenantScope";

export { prepareUserSummaryInvalidation } from "./userSummaryInvalidation";
export type { UserSummaryInvalidation } from "./userSummaryInvalidation";

const DEFAULT_WORKSPACE_ID = "ws_default";
function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

/** Schema changes belong to migrations, never to request-time initialization. */
export async function ensurePerformanceFoundation(db: D1Database) {
  await db.prepare("SELECT account_group_id FROM forge_user_summaries LIMIT 0").all();
}

export async function ensureDefaultWorkspace(db: D1Database, username: string, role: UserRole = "member", accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, username, accountGroup, role);
  const now = new Date().toISOString();
  const workspaceRole = hasOwnerPermissions(role) ? "owner" : role === "admin" ? "admin" : "member";
  await runTenantTransaction(db, scope, [
    db.prepare(`INSERT OR IGNORE INTO forge_workspaces(account_group_id,id,name,status,created_by,created_at,updated_at)
      VALUES (?,?,'FORGE 工作区','active',?,?,?)`).bind(scope.accountGroupId, DEFAULT_WORKSPACE_ID, scope.actorUsername, now, now),
    db.prepare(`INSERT INTO forge_workspace_members(account_group_id,workspace_id,username,workspace_role,status,created_at,updated_at)
      VALUES (?,?,?,?,'active',?,?) ON CONFLICT(account_group_id,workspace_id,username) DO UPDATE SET
      workspace_role=excluded.workspace_role,status='active',updated_at=excluded.updated_at`)
      .bind(scope.accountGroupId, DEFAULT_WORKSPACE_ID, scope.actorUsername, workspaceRole, now, now),
  ]);
  return DEFAULT_WORKSPACE_ID;
}

export {
  getUserSummary, getUserSummaryWithDb, refreshUserSummaryWithDb,
  refreshUserSummaryProjectionWithDb, refreshUserSummaryProjectionByUsernameWithDb,
  refreshUserSummaryProjectionFromEventWithDb, reconcileUserSummaryProjections, reconcileUserSummaryProjectionsWithDb,
} from "./userSummaries";
export type { UserSummary, UserSummaryProjection, UserSummaryReconciliationResult } from "./userSummaries";

const SEARCH_SOURCES = [
  { type: "project", from: "project_hubs WHERE account_group_id=? AND (deleted_at = '')",
    values: `'项目', id, name, payload, status, '/projects?id='||id, username, 'project', id, '|'||lower(username)||'|', updated_at` },
  { type: "knowledge", from: "knowledge_items WHERE account_group_id=? AND (status <> 'deleted')",
    values: `'知识', id, title, summary||' '||tags, domain, '/knowledge?focus='||id, owner_username, visibility, '', '|'||lower(owner_username)||'|', updated_at` },
  { type: "work-item", from: "forge_action_items WHERE account_group_id=? AND deleted_at='' AND source_type<>'performance'",
    values: `'待办', id, title, detail, status, '/inbox?focus='||id, created_by, CASE WHEN project_id='' THEN 'personal' ELSE 'project' END, project_id, '|'||lower(created_by)||'|'||lower(assigned_to)||'|', updated_at` },
  { type: "file", from: "forge_files WHERE account_group_id=?",
    values: `'文件', id, original_name, extracted_text||' '||tags, sensitivity, '/files?focus='||id, owner_username, visibility, project_id, '|'||lower(owner_username)||'|', updated_at` },
  { type: "template", from: "forge_templates WHERE account_group_id=? AND (status <> 'archived')",
    values: `'模板', id, name, description, template_type, '/templates?focus='||id, owner_username, scope, '', '|'||lower(owner_username)||'|', updated_at` },
  { type: "approval", from: "forge_approvals WHERE account_group_id=?",
    values: `'审批', id, title, evidence||' '||comment, status, CASE WHEN source_path='' THEN '/approvals?focus='||id ELSE source_path END, requester_username, CASE WHEN project_id='' THEN 'personal' ELSE 'project' END, project_id, '|'||lower(requester_username)||'|'||lower(approver_username)||'|', updated_at` },
  { type: "cycle", from: "forge_cycles WHERE account_group_id=? AND (status <> 'archived')",
    values: `'周期', id, title, recurrence, status, '/cycles?focus='||id, owner_username, CASE WHEN project_id='' THEN 'personal' ELSE 'project' END, project_id, '|'||lower(owner_username)||'|', updated_at` },
  { type: "deliverable", from: "project_deliverables WHERE account_group_id=?",
    values: `'交付物', id, source_name, note||' '||extracted_text, acceptance_status, '/projects?id='||project_id||'&deliverable='||id, uploader_username, 'project', project_id, '|'||lower(uploader_username)||'|', updated_at` },
  { type: "message", from: "forge_messages WHERE account_group_id=? AND (sender_deleted=0 OR recipient_deleted=0)",
    values: `'私信', id, content, '', recipient_username, '/messages?message='||id, sender_username, 'participants', '', (CASE WHEN sender_deleted=0 THEN '|'||lower(sender_username)||'|' ELSE '' END)||(CASE WHEN recipient_deleted=0 THEN '|'||lower(recipient_username)||'|' ELSE '' END), created_at` },
  { type: "ai-run", from: "forge_ai_runs WHERE account_group_id=? AND surface NOT IN ('compensation','specialist-compensation','performance','talent-development')",
    values: `'AI运行', id, CASE WHEN source_id='' THEN surface ELSE source_id END, error_message||' '||surface, status, '/ai-runs?focus='||id, username, 'personal', project_id, '|'||lower(username)||'|', CASE WHEN completed_at='' THEN started_at ELSE completed_at END` },
] as const;

const SEARCH_FIELDS = ["entity_type", "entity_id", "title", "body", "subtitle", "href", "owner_username", "visibility", "project_id", "audience", "updated_at"];
const SEARCH_COLUMNS = ["account_group_id", "doc_key", ...SEARCH_FIELDS].join(",");
const searchValues = (alias: string) => SEARCH_FIELDS.map(field => `${alias}.${field}`).join(",");
type SearchEntity = { type: string; id: string };

function searchProjectionStatements(db: D1Database, groupId: string, entity?: SearchEntity) {
  const sources = SEARCH_SOURCES.filter(source => !entity || source.type === entity.type);
  if (!sources.length) return []; // Activity such as linking a relation has no search document.
  const live = sources.map(({ type, from }) =>
    `(d.doc_key=d.account_group_id||':${type}:'||d.entity_id AND EXISTS(SELECT 1 FROM ${from} AND id=d.entity_id))`);
  const target = entity ? [`${groupId}:${entity.type}:${entity.id}`] : [];

  // Compare one source at a time to stay within D1's compound SELECT limit.
  // Filter before INSERT so unchanged rows never reach AUTOINCREMENT or the FTS triggers.
  // Message visibility and AI status can change without changing the indexed timestamp.
  const changes = [
    db.prepare(`WITH stale AS (
      SELECT d.rowid FROM forge_search_documents d WHERE d.account_group_id=? ${entity ? "AND d.doc_key=?" : ""}
        AND NOT (${live.join(" OR ")})
      ) DELETE FROM forge_search_documents WHERE account_group_id=? AND rowid IN (SELECT rowid FROM stale)`)
      .bind(groupId, ...target, ...sources.map(() => groupId), groupId),
    ...sources.map(({ type, values, from }) => db.prepare(`WITH projected(${SEARCH_COLUMNS}) AS (
        SELECT account_group_id,account_group_id||':${type}:'||id,${values} FROM ${from}${entity ? " AND id=?" : ""}
      ) INSERT INTO forge_search_documents(${SEARCH_COLUMNS})
      SELECT p.* FROM projected p LEFT JOIN forge_search_documents d
        ON d.account_group_id=p.account_group_id AND d.doc_key=p.doc_key
      WHERE d.doc_key IS NULL OR (${searchValues("p")}) IS NOT (${searchValues("d")})
      ON CONFLICT(account_group_id,doc_key) DO UPDATE SET (${SEARCH_FIELDS.join(",")})=(${searchValues("excluded")})`)
      .bind(groupId, ...(entity ? [entity.id] : []))),
  ];
  // Personal tasks, messages and other writes have no outbox entry. Only a full
  // source comparison may advance the 30-second reconciliation time.
  if (entity) return changes;
  const now = new Date().toISOString();
  return [...changes,
    db.prepare(`INSERT INTO forge_runtime_state(account_group_id,key,value,updated_at) VALUES (?,'search_projection',?,?)
      ON CONFLICT(account_group_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).bind(groupId, now, now)];
}

export async function refreshSearchProjectionWithDb(db: D1Database, accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, undefined, accountGroup);
  await runTenantTransaction(db, scope, searchProjectionStatements(db, scope.accountGroupId));
}

/** System-only derived index maintenance, without impersonating a business actor. */
export async function refreshSearchProjectionForGroupWithDb(db: D1Database, groupId: string, entity?: SearchEntity) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/u.test(groupId)) throw expectedHttpError("invalid_request");
  await db.batch([tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')", groupId),
    ...searchProjectionStatements(db, groupId, entity)]);
}

function ftsQuery(value: string) {
  return value.replace(/[^\p{L}\p{N}_-]+/gu, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6).map((part) => `"${part.replace(/"/g, "")}"*`).join(" AND ");
}

const CURRENT_CANONICAL_SEARCH_ACCESS = `(
  (d.entity_type='项目' AND EXISTS (
    SELECT 1 FROM project_hubs p WHERE p.account_group_id=d.account_group_id AND p.id=d.entity_id AND p.deleted_at=''
      AND (actor.privileged=1 OR EXISTS (
        SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=p.id
          AND lower(m.username)=lower(actor.username) AND m.status='active'
      ))
  ))
  OR (d.entity_type='待办' AND EXISTS (
    SELECT 1 FROM forge_action_items i
    LEFT JOIN project_hubs p ON p.account_group_id=i.account_group_id AND p.id=i.project_id AND p.deleted_at=''
    WHERE i.account_group_id=d.account_group_id AND i.id=d.entity_id AND i.deleted_at='' AND (
      (i.project_id='' AND (
        lower(i.created_by)=lower(actor.username) OR lower(i.assigned_to)=lower(actor.username)
      )) OR (i.project_id<>'' AND p.id IS NOT NULL AND (
        actor.privileged=1 OR EXISTS (
          SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=i.project_id
            AND lower(m.username)=lower(actor.username) AND m.status='active'
        )
      ))
    )
  ))
  OR (d.entity_type='周期' AND EXISTS (
    SELECT 1 FROM forge_cycles c
    LEFT JOIN project_hubs p ON p.account_group_id=c.account_group_id AND p.id=c.project_id AND p.deleted_at=''
    WHERE c.account_group_id=d.account_group_id AND c.id=d.entity_id AND c.status<>'archived' AND (
      (c.project_id='' AND (
        actor.privileged=1 OR lower(c.owner_username)=lower(actor.username)
      )) OR (c.project_id<>'' AND p.id IS NOT NULL AND (
        actor.privileged=1 OR EXISTS (
          SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=c.project_id
            AND lower(m.username)=lower(actor.username) AND m.status='active'
        )
      ))
    )
  ))
  OR (d.entity_type='交付物' AND EXISTS (
    SELECT 1 FROM project_deliverables x
    JOIN project_hubs p ON p.account_group_id=x.account_group_id AND p.id=x.project_id AND p.deleted_at=''
    WHERE x.account_group_id=d.account_group_id AND x.id=d.entity_id
      AND EXISTS(SELECT 1 FROM forge_action_items task WHERE task.account_group_id=x.account_group_id AND task.id=x.task_id
        AND task.project_id=x.project_id AND task.deleted_at='') AND (
      actor.privileged=1 OR (actor.role<>'visitor' AND EXISTS (
        SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=x.project_id
          AND lower(m.username)=lower(actor.username) AND m.status='active'
          AND (x.visibility='project' OR (
            x.visibility='managers' AND m.project_role IN ('sponsor','pm','pmo')
          ))
      ))
    )
  ))
  OR (d.entity_type='模板' AND EXISTS (
    SELECT 1 FROM forge_templates t
    WHERE t.account_group_id=d.account_group_id AND t.id=d.entity_id AND t.status<>'archived'
      AND (actor.privileged=1 OR t.scope='shared' OR lower(t.owner_username)=lower(actor.username))
  ))
  OR (d.entity_type='知识' AND EXISTS (
    SELECT 1 FROM knowledge_items k
    WHERE k.account_group_id=d.account_group_id AND k.id=d.entity_id AND k.status='approved'
      AND NOT EXISTS (
        SELECT 1 FROM knowledge_item_tombstones tombstone WHERE tombstone.account_group_id=k.account_group_id AND tombstone.id=k.id
      )
      AND (
        actor.platform_role='platform_owner'
        OR
        (actor.privileged=1 AND (
          k.visibility IN ('owner','members')
          OR (k.visibility='personal' AND lower(k.owner_username)=lower(actor.username))
        ))
        OR (actor.role='member' AND (
          k.visibility='members'
          OR (k.visibility='personal' AND lower(k.owner_username)=lower(actor.username))
        ))
      )
  ))
  OR (d.entity_type='私信' AND EXISTS (
    SELECT 1 FROM forge_messages msg
    WHERE msg.account_group_id=d.account_group_id AND msg.id=d.entity_id AND (
      (lower(msg.sender_username)=lower(actor.username) AND msg.sender_deleted=0)
      OR (lower(msg.recipient_username)=lower(actor.username) AND msg.recipient_deleted=0)
    )
  ))
  OR (d.entity_type='文件' AND EXISTS (
    SELECT 1 FROM forge_files f WHERE f.account_group_id=d.account_group_id AND f.id=d.entity_id
  ))
  OR (d.entity_type='AI运行' AND EXISTS (
    SELECT 1 FROM forge_ai_runs r
    LEFT JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id AND p.deleted_at=''
    WHERE r.account_group_id=d.account_group_id AND r.id=d.entity_id
      AND r.surface NOT IN ('compensation','specialist-compensation','performance','talent-development') AND (
      (r.project_id='' AND (
        actor.privileged=1 OR lower(r.username)=lower(actor.username)
      )) OR (r.project_id<>'' AND p.id IS NOT NULL AND (
        actor.privileged=1 OR EXISTS (
          SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=r.project_id
            AND lower(m.username)=lower(actor.username) AND m.status='active'
        )
      ) AND (actor.privileged=1 OR lower(r.username)=lower(actor.username)))
    )
  ))
  OR (d.entity_type='导入' AND EXISTS (
    SELECT 1 FROM forge_import_batches b
    LEFT JOIN project_hubs p ON p.account_group_id=b.account_group_id AND p.id=b.target_id AND p.deleted_at=''
    WHERE b.account_group_id=d.account_group_id AND b.id=d.entity_id AND (
      ((b.destination NOT IN ('project-actions','risk-actions') OR b.target_id='') AND (
        actor.privileged=1 OR lower(b.username)=lower(actor.username)
      )) OR (b.destination IN ('project-actions','risk-actions') AND b.target_id<>''
        AND p.id IS NOT NULL AND (
          actor.privileged=1 OR EXISTS (
            SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=b.target_id
              AND lower(m.username)=lower(actor.username) AND m.status='active'
          )
        ) AND (actor.privileged=1 OR lower(b.username)=lower(actor.username)))
    )
  ))
  OR (d.entity_type='审批' AND EXISTS (
    SELECT 1 FROM forge_approvals a
    LEFT JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id AND p.deleted_at=''
    WHERE a.account_group_id=d.account_group_id AND a.id=d.entity_id AND (
      (a.project_id='' AND (
        actor.privileged=1 OR lower(a.requester_username)=lower(actor.username)
        OR lower(a.approver_username)=lower(actor.username)
      )) OR (a.project_id<>'' AND p.id IS NOT NULL AND (
        actor.privileged=1 OR EXISTS (
          SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=a.project_id
            AND lower(m.username)=lower(actor.username) AND m.status='active'
        )
      ) AND (
        actor.privileged=1 OR lower(a.requester_username)=lower(actor.username)
        OR lower(a.approver_username)=lower(actor.username)
      ))
    )
  ))
)`;

export async function searchProjectedDocuments(username: string, role: UserRole, rawQuery: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, username, accountGroup, role);
  if (role === "visitor") return [];
  const query = rawQuery.trim().slice(0, 80);
  if (query.length < 2 || !/[\p{L}\p{N}]/u.test(query)) return [];
  const state = await db.prepare("SELECT updated_at FROM forge_runtime_state WHERE account_group_id=? AND key='search_projection'")
    .bind(scope.accountGroupId).first<{ updated_at: string }>();
  if (!state?.updated_at || Date.now() - new Date(state.updated_at).valueOf() > 30000) await refreshSearchProjectionWithDb(db, scope);
  const match = ftsQuery(query);
  const owner = hasOwnerPermissions(role) ? 1 : 0;
  const like = `%${query.replace(/[%_]/g, "")}%`;
  const actor = [scope.actorUsername, scope.effectiveRole, owner, scope.accountGroupId, scope.platformRole];
  const guard = tenantMutationGuard(scope);
  const {assertPerformanceWorkItemHandoff,performanceWorkItemGate}=await import('./performance/operationsAccess');
  const itemGate=performanceWorkItemGate(scope);
  // Keep the domain predicate in its own materialized query: nesting it inside
  // the canonical search disjunction exceeds D1's expression-depth limit.
  // Eligibility is still evaluated in the same statement, before pagination.
  const searchContext=`WITH actor(username,role,privileged,account_group_id,platform_role) AS (VALUES(?,?,?,?,?)),
    readable_performance_actions AS MATERIALIZED (
      SELECT a.id FROM forge_action_items a WHERE a.account_group_id=? AND a.source_type='performance' AND ${itemGate.sql}
    )`;
  const searchBindings=[...actor,scope.accountGroupId,...itemGate.bindings];
  const performanceSearchJoin=`LEFT JOIN forge_action_items performance_action ON d.entity_type='待办'
      AND performance_action.account_group_id=d.account_group_id AND performance_action.id=d.entity_id AND performance_action.source_type='performance'
    LEFT JOIN readable_performance_actions allowed_action ON allowed_action.id=performance_action.id`;
  const performanceSearchGate='(performance_action.id IS NULL OR allowed_action.id IS NOT NULL)';
  const seen = new Set<string>(), visible: Record<string, unknown>[] = [];
  // Source access can be stricter than the index. Refill after filtering so private
  // or revoked records cannot consume the entire visible result page.
  for (const mode of ['fts', 'like'] as const) {
    for (let offset = 0; visible.length < 40; offset += 40) {
      const page = mode === 'fts' ? await db.prepare(`${searchContext}
      SELECT DISTINCT d.entity_id AS id,d.entity_type AS type,d.title,d.subtitle,
        CASE WHEN d.entity_type='私信' THEN '/messages?with='||(CASE WHEN lower(d.owner_username)=lower(actor.username)
          THEN d.subtitle ELSE d.owner_username END)||'&message='||d.entity_id ELSE d.href END AS href,bm25(forge_search_fts) AS rank
      FROM forge_search_fts JOIN forge_search_documents d ON d.rowid=forge_search_fts.rowid CROSS JOIN actor ${performanceSearchJoin}
      WHERE forge_search_fts MATCH ? AND d.account_group_id=actor.account_group_id
        AND (${CURRENT_CANONICAL_SEARCH_ACCESS}) AND ${performanceSearchGate} AND ${guard.sql}
      ORDER BY rank,d.updated_at DESC,d.doc_key LIMIT 40 OFFSET ?`).bind(...searchBindings, match, ...guard.bindings, offset)
      .all<Record<string, unknown>>()
      : await db.prepare(`${searchContext}
      SELECT d.entity_id AS id,d.entity_type AS type,d.title,d.subtitle,
        CASE WHEN d.entity_type='私信' THEN '/messages?with='||(CASE WHEN lower(d.owner_username)=lower(actor.username)
          THEN d.subtitle ELSE d.owner_username END)||'&message='||d.entity_id ELSE d.href END AS href
      FROM forge_search_documents d CROSS JOIN actor ${performanceSearchJoin} WHERE d.account_group_id=actor.account_group_id
        AND (d.title LIKE ? OR d.body LIKE ? OR d.subtitle LIKE ?) AND (${CURRENT_CANONICAL_SEARCH_ACCESS}) AND ${performanceSearchGate} AND ${guard.sql}
      ORDER BY d.updated_at DESC,d.doc_key LIMIT 40 OFFSET ?`).bind(...searchBindings, like, like, like, ...guard.bindings, offset).all<Record<string, unknown>>();
      const rows = (page.results ?? []).filter(row => {
        const key = `${row.type}:${row.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const aiRunIds = await readableGenericAiRunIds(db, scope, rows.filter(row => row.type === 'AI运行').map(row => String(row.id)));
      const fileIds = await readableFileIds(db, scope, rows.filter((row) => row.type === "文件").map((row) => String(row.id)));
      const importIds = await readableImportIds(db, scope, rows.filter((row) => row.type === "导入").map((row) => String(row.id)));
      const approvalItems = await db.prepare(`SELECT id,source_id,item_type,source_type FROM forge_action_items
        WHERE account_group_id=? AND id IN (SELECT value FROM json_each(?)) AND (item_type='approval' OR source_type='approval')`)
        .bind(scope.accountGroupId, JSON.stringify(rows.filter((row) => row.type === "待办").map((row) => String(row.id))))
        .all<{ id: string; source_id: string; item_type: string; source_type: string }>();
      const itemParents = new Map((approvalItems.results ?? []).map((row) => [row.id, row.item_type === "approval" && row.source_type === "approval" ? row.source_id : ""]));
      const approvalIds = await readableApprovalIds(db, scope, [...rows.filter((row) => row.type === "审批").map((row) => String(row.id)), ...itemParents.values()]);
      await assertPerformanceWorkItemHandoff(db,scope,rows.filter(row=>row.type==='待办').map(row=>String(row.id)));
      visible.push(...rows.filter((row) => (row.type !== "审批" || approvalIds.has(String(row.id)))
        && (row.type !== "AI运行" || aiRunIds.has(String(row.id)))
        && (row.type !== "文件" || fileIds.has(String(row.id)))
        && (row.type !== "导入" || importIds.has(String(row.id)))
        && (row.type !== "待办" || !itemParents.has(String(row.id)) || approvalIds.has(itemParents.get(String(row.id))!))));
      if ((page.results?.length ?? 0) < 40) break;
    }
  }
  const finalAiIds = await readableGenericAiRunIds(db, scope, visible.filter(row => row.type === 'AI运行').map(row => String(row.id)));
  await revalidateTenantScope(db, scope);
  return visible.filter(row => row.type !== 'AI运行' || finalAiIds.has(String(row.id))).slice(0, 40);
}

export async function recordPerformanceMetric(username: string, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return;
  const scope = await projectScope(db, username, accountGroup);
  const metric = String(input.metric || "").slice(0, 20);
  const value = Number(input.value);
  if (!new Set(["LCP", "INP", "CLS", "TTFB"]).has(metric) || !Number.isFinite(value) || value < 0) return;
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_performance_metrics
    (account_group_id,id,username,route,metric,value,rating,navigation_type,created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
    .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, String(input.route || "/").slice(0, 180), metric,
      value, String(input.rating || "").slice(0, 20), String(input.navigationType || "").slice(0, 30), new Date().toISOString())], { requiredChanges: [0] });
}

export async function listPerformanceSummary(actor?: ProjectActor) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const rows = await db.prepare(`SELECT metric,COUNT(*) AS samples,ROUND(AVG(value),2) AS average,ROUND(MAX(value),2) AS worst
    FROM forge_performance_metrics WHERE account_group_id=? AND created_at>=? GROUP BY metric ORDER BY metric`)
    .bind(scope.accountGroupId, new Date(Date.now() - 7 * 86400000).toISOString()).all<Record<string, unknown>>();
  return rows.results ?? [];
}
