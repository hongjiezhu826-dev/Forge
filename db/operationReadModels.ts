import { env } from "cloudflare:workers";
import {canReadStakeholderStrategyRun} from "./projectStakeholderStrategyAccess";
import {listStakeholderAlerts} from "./projectStakeholderAlerts";
import { hasCompensationPermissions, hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { tenantMutationGuard } from "./tenantScope";
import { assertCurrentOperationAccess } from "./operationAuthorization";
import { knowledgeWritePredicate } from "./knowledgeTenancy";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import { readableApprovalIds } from "./approvalReadModels";
import { inboxOwnerClause, inboxStatusClause, readInboxPage, type InboxFilter } from "./operationInbox";
import { readableImportIds } from "./operationImportAccess";
import { readableTemplateIds, templatePermission } from "./templateTenancy";
import { filePermission, readableFileIds } from "./operationFileAccess";
import { listPerformanceSummary } from "./performanceFoundation";
import { getUnifiedRun } from '../features/ai/runRepository';
import { readableAutomationRows } from "./automationReads";
import { ordinaryTaskPredicate } from "../lib/feishu/taskPolicy";
import {assertPerformanceWorkItemHandoff,performanceWorkItemGate} from './performance/operationsAccess';
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import type { ApprovalTargetKind } from "./approvalTargets";
import type { TodayWorkItem } from "./todaySummary";
import { isProjectedWorkItem } from "../lib/operations/workItemPolicy";
import { directoryAssessmentWorkItemProjection } from "./talentMap/assessmentDirectory";
import { departmentReviewWorkItemProjection } from "./talentMap/departmentReview";
import { offerDeliveryWorkItemProjection } from "./recruitment/offerDeliveryNotifications";

export type OperationScope = "all" | "overview" | "inbox" | "ai" | "templates" | "cycles" | "files" | "imports" | "approvals" | "revisions" | "trash" | "automations";
const parsedFields = new Set(["metadata", "payload", "current_occurrence", "mapping", "preview", "validation_summary", "error_report", "snapshot_before", "snapshot_after", "input_snapshot", "output_snapshot", "query", "tags", "snapshot", "action_config"]);
function mapRows(rows: Record<string, unknown>[]) {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => {
    if (parsedFields.has(key) && typeof value === "string") { try { value = JSON.parse(value); } catch { value = {}; } }
    return [key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), value];
  })));
}

const activeProjectMember = (username: string) => `EXISTS(SELECT 1 FROM project_members m
    WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(${username}) AND m.status='active')`;

const qualificationAssignmentJoin = `LEFT JOIN qualification_review_assignments qa ON a.source_type='qualification_review_assignment'
  AND qa.account_group_id=a.account_group_id AND qa.id=a.source_id`;
// Older inbox items can have been marked complete before the underlying assignment was submitted.
const workItemColumns = `a.account_group_id,a.id,a.created_by,a.assigned_to,a.item_type,a.project_id,a.source_type,a.source_id,a.title,a.detail,a.priority,
  CASE WHEN qa.status='submitted' THEN 'completed' WHEN qa.status='cancelled' THEN 'rejected'
    WHEN qa.status IN ('assigned','draft') AND a.status<>'snoozed' THEN 'pending' ELSE a.status END AS status,
  a.due_at,a.snoozed_until,a.deleted_at,a.metadata,a.version,a.created_at,a.updated_at,a.workspace_id,
  CASE WHEN qa.status='submitted' THEN qa.submitted_at ELSE a.completed_at END AS completed_at`;

export async function listTodayWorkItems(session: AuthenticatedUser, completedSince: string, access: {
  projects: boolean; approvalKinds: readonly ApprovalTargetKind[];
}): Promise<TodayWorkItem[]> {
  const db = env.DB;
  const scope = await projectScope(db, session.username, session.accountGroup, session.role);
  if (scope.actorUserId !== session.userId) throw expectedHttpError("access_denied");
  const guard = tenantMutationGuard(scope);
  const performanceGate = performanceWorkItemGate(scope);
  const departmentReview = departmentReviewWorkItemProjection(scope);
  const offerDelivery = offerDeliveryWorkItemProjection(scope);
  const assessment = directoryAssessmentWorkItemProjection(scope);
  type Row = Omit<TodayWorkItem, "metadata"> & { metadata: string; itemType: string; sourceId: string };
  const { results } = await db.prepare(`
    WITH actor AS (SELECT ? AS account_group_id,? AS username WHERE ${guard.sql}), work_items AS (
      SELECT ${workItemColumns}
      FROM forge_action_items a JOIN actor x ON x.account_group_id=a.account_group_id
      LEFT JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id
      ${qualificationAssignmentJoin}
      WHERE lower(a.assigned_to)=lower(x.username) AND a.deleted_at=''
        AND (a.project_id='' OR (?=1 AND p.deleted_at='' AND (?=1 OR ${activeProjectMember("x.username")})))
        AND ((a.item_type<>'approval' AND a.source_type<>'approval') OR
          (a.item_type='approval' AND a.source_type='approval' AND EXISTS(
            SELECT 1 FROM forge_approvals f WHERE f.account_group_id=a.account_group_id AND f.id=a.source_id
            AND f.entity_type IN (SELECT value FROM json_each(?)))))
        AND (${performanceGate.sql})
      UNION ALL ${departmentReview.sql}
      UNION ALL SELECT offer.*, '' AS completed_at FROM (${offerDelivery.sql}) offer
      UNION ALL SELECT invitation.*, '' AS completed_at FROM (${assessment.sql}) invitation
    )
    SELECT a.id,a.version,a.title,a.detail,a.status,a.priority,a.metadata,a.assigned_to assignedTo,a.created_by createdBy,
      a.source_type sourceType,a.source_id sourceId,a.item_type itemType,a.project_id projectId,a.due_at dueAt,a.updated_at updatedAt,a.completed_at completedAt,
      CASE WHEN ${ordinaryTaskPredicate} THEN 1 ELSE 0 END AS canCompleteHere
    FROM work_items a WHERE a.status IN ('pending','snoozed') OR (a.status='completed' AND a.completed_at>=?)`)
    .bind(scope.accountGroupId, scope.actorUsername, ...guard.bindings, Number(access.projects), Number(hasOwnerPermissions(scope.effectiveRole)),
      JSON.stringify(access.approvalKinds), ...performanceGate.bindings, ...departmentReview.bindings, ...offerDelivery.bindings,
      ...assessment.bindings, completedSince).all<Row>();
  const approvals = await readableApprovalIds(db, scope, results.filter(row => row.itemType === "approval").map(row => row.sourceId));
  const visible = results.filter(row => row.itemType !== "approval" || approvals.has(row.sourceId));
  await assertPerformanceWorkItemHandoff(db, scope, visible.filter(row => !isProjectedWorkItem(row.sourceType ?? "", row.id)).map(row => row.id));
  return visible.map(({ itemType, sourceId, metadata, ...row }) => {
    void itemType;
    void sourceId;
    return { ...row, metadata: JSON.parse(metadata) as TodayWorkItem["metadata"] };
  });
}

/** SQL below always joins its own root to actor.account_group_id. The CTE only binds the live actor; it never infers or rewrites tenant predicates. */
export async function listOperations(username: string, role: UserRole, tab: OperationScope = "all",
  options: { cursor?: string; limit?: number; focus?: string; actorId?: string; accountGroup?: AccountGroupContext } & Partial<InboxFilter> = {}) {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, options.accountGroup, role);
  if (options.actorId && options.actorId !== scope.actorUserId) throw expectedHttpError("access_denied");
  const guard = tenantMutationGuard(scope);
  const cte = `WITH actor AS (SELECT ? AS account_group_id,? AS username,? AS role,? AS owner,? AS platform WHERE ${guard.sql}) `;
  const actorBindings = [scope.accountGroupId, scope.actorUsername, scope.effectiveRole, hasOwnerPermissions(role) ? 1 : 0,
    scope.platformRole === "platform_owner" ? 1 : 0, ...guard.bindings];
  const read = async (sql: string, bindings: unknown[] = []) => (await db.prepare(cte + sql).bind(...actorBindings, ...bindings).all<Record<string, unknown>>()).results ?? [];
  const salaryRole = hasCompensationPermissions(scope.effectiveRole) ? 1 : 0;
  const includes = (...tabs: OperationScope[]) => tab === "all" || tabs.includes(tab);
  const skipped = async () => [] as Record<string, unknown>[];
  // Listing is read-only. Scheduled materialization must enter through a separately scoped execution boundary.
  const projectRead = `(x.owner=1 OR ${activeProjectMember("x.username")})`;
  const deliveryRead = `(x.owner=1 OR (x.role<>'visitor' AND EXISTS(SELECT 1 FROM project_members m
    WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(x.username)
      AND m.status='active' AND (d.visibility='project' OR (d.visibility='managers' AND m.project_role IN ('sponsor','pm','pmo'))))))`;
  const historyTab = ["trash", "imports", "revisions"].includes(tab);
  const limit = tab === "inbox" || historyTab ? Math.max(20, Math.min(100, Math.trunc(Number(options.limit)) || 60)) : 160;
  type HistoryPosition = { at: string; type: string; id: string };
  let historyPosition: HistoryPosition | null = null;
  if (historyTab && options.cursor) {
    try {
      const value = JSON.parse(decodeURIComponent(options.cursor)) as HistoryPosition;
      const allowedTypes = tab === "trash" ? ["work-item", "cycle", "template", "project"] : [tab === "imports" ? "import" : "revision"];
      if (!value || !Number.isFinite(Date.parse(value.at)) || !allowedTypes.includes(value.type) || typeof value.id !== "string" || !value.id || value.id.length > 200) throw new Error();
      historyPosition = value;
    } catch { throw expectedHttpError("invalid_request"); }
  }
  const historyBefore = (column: string, id: string, type: string) => historyPosition ? {
    sql: `AND (${column}<? OR (${column}=? AND (?<? OR (?=? AND ${id}<?))))`,
    bindings: [historyPosition.at, historyPosition.at, type, historyPosition.type, type, historyPosition.type, historyPosition.id],
  } : { sql: "", bindings: [] };
  const importsBefore = historyBefore("b.created_at", "b.id", "import");
  const revisionsBefore = historyBefore("r.created_at", "r.id", "revision");
  const itemsBefore = historyBefore("a.deleted_at", "a.id", "work-item");
  const cyclesBefore = historyBefore("c.updated_at", "c.id", "cycle");
  const templatesBefore = historyBefore("t.updated_at", "t.id", "template");
  const projectsBefore = historyBefore("p.deleted_at", "p.id", "project");
  const historyLimit = (fallback: number) => historyTab ? limit + 1 : fallback;
  const cursor = tab === "inbox" ? String(options.cursor || "").trim().slice(0, 2048) : "";
  const filter: InboxFilter | undefined = tab === "inbox" && (options.owner || options.status)
    ? { owner: options.owner ?? "all", status: options.status ?? "pending", period: options.period } : undefined;
  let inboxPosition: { at: string; id: string } | null = null;
  if (!filter && (cursor.startsWith("%7B") || cursor.startsWith("{"))) {
    try {
      const value = JSON.parse(decodeURIComponent(cursor)) as { at: string; id: string };
      if (!value || !Number.isFinite(Date.parse(value.at)) || typeof value.id !== "string" || !value.id || value.id.length > 200) throw new Error();
      inboxPosition = value;
    } catch { throw expectedHttpError("invalid_request"); }
  }
  const inboxBoundary = inboxPosition ? { sql: "(a.updated_at<? OR (a.updated_at=? AND a.id<?))", bindings: [inboxPosition.at, inboxPosition.at, inboxPosition.id] }
    : { sql: "(?='' OR a.updated_at<?)", bindings: [cursor, cursor] };
  const itemOrder = tab === "inbox" ? "a.updated_at DESC,a.id DESC" : "CASE a.status WHEN 'pending' THEN 0 WHEN 'snoozed' THEN 1 ELSE 2 END,a.due_at,a.created_at DESC";
  const knowledge = knowledgeWritePredicate(scope);
  const template = templatePermission(scope);
  const focus = typeof options.focus === "string" && options.focus.length<=200 ? options.focus : "";
  const cycleOccurrence = tab === "cycles" || tab === "all" ? `,(SELECT json_object('id',a.id,'assignedTo',a.assigned_to)
    FROM forge_action_items a WHERE a.account_group_id=c.account_group_id AND a.project_id=c.project_id AND a.deleted_at=''
      AND a.source_type='cycle' AND a.item_type='cycle' AND a.status IN ('pending','snoozed')
      AND (CASE WHEN json_valid(a.metadata) THEN json_extract(a.metadata,'$.cycleId') END=c.id OR substr(a.source_id,1,length(c.id)+1)=c.id||':')
    ORDER BY a.due_at DESC,a.created_at DESC,a.id DESC LIMIT 1) AS current_occurrence` : "";
  const fileAccess = filePermission(scope);
  const visibleTemplates = `FROM forge_templates t JOIN actor x ON x.account_group_id=t.account_group_id
    WHERE ${template.sql} ORDER BY (t.id=?) DESC,t.updated_at DESC,t.id LIMIT 100`;
  const templateBindings = [...template.bindings, tab === "templates" ? focus : ""];
  const filesForTab = () => tab === "templates"
    ? read(`SELECT f.id,f.owner_username,f.object_key,f.original_name,f.content_type,f.size,f.source_module,f.source_id,f.created_at,f.updated_at
        FROM forge_files f JOIN actor x ON x.account_group_id=f.account_group_id
        WHERE ${fileAccess.sql} AND f.source_module='template' AND f.source_id IN (SELECT t.id ${visibleTemplates})
        ORDER BY f.updated_at DESC,f.id`, [...fileAccess.bindings, ...templateBindings])
    : read(`SELECT f.* FROM forge_files f JOIN actor x ON x.account_group_id=f.account_group_id
        WHERE ${fileAccess.sql} ORDER BY f.updated_at DESC LIMIT 160`, fileAccess.bindings);
  const performanceGate=performanceWorkItemGate(scope);
  const workItemFrom = `FROM forge_action_items a JOIN actor x ON x.account_group_id=a.account_group_id
    LEFT JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id`;
  const visibleWorkItem = `a.deleted_at='' AND ${performanceGate.sql} AND ((a.project_id='' AND
    (x.owner=1 OR lower(a.assigned_to)=lower(x.username) OR lower(a.created_by)=lower(x.username)))
    OR (a.project_id<>'' AND p.deleted_at='' AND ${projectRead}))`;
  const emptyPage = { hasMore: false, nextCursor: "", limit };
  const readWorkItems = async () => {
    if (tab !== "inbox" && tab !== "overview") {
      const rows = await read(`SELECT a.* ${workItemFrom} WHERE ${visibleWorkItem} ORDER BY ${itemOrder} LIMIT ?`, [...performanceGate.bindings, limit]);
      return { rows, page: emptyPage, focused: [] };
    }
    const departmentReview = departmentReviewWorkItemProjection(scope);
    const offerDelivery = offerDeliveryWorkItemProjection(scope);
    const assessment = directoryAssessmentWorkItemProjection(scope);
    const canComplete = tab === "overview" ? `, CASE WHEN ${ordinaryTaskPredicate} THEN 1 ELSE 0 END AS can_complete_here` : "";
    let approvalAccess = "";
    const bindings: unknown[] = [...performanceGate.bindings];
    if (filter) {
      const match = inboxStatusClause(filter.status);
      const approvals = await read(`SELECT DISTINCT a.source_id ${workItemFrom} WHERE ${visibleWorkItem}
        AND a.item_type='approval' AND a.source_type='approval'
        AND ((${match.sql} ${inboxOwnerClause(filter.owner)}) OR a.id=?)`, [...bindings, ...match.bindings, focus]);
      const allowed = await readableApprovalIds(db, scope, approvals.map(row => String(row.source_id)));
      approvalAccess = `AND ((a.item_type<>'approval' AND a.source_type<>'approval') OR
        (a.item_type='approval' AND a.source_type='approval' AND a.source_id IN (SELECT value FROM json_each(?))))`;
      bindings.push(JSON.stringify([...allowed]));
    }
    const sources = `SELECT ${workItemColumns} ${workItemFrom} ${qualificationAssignmentJoin} WHERE ${visibleWorkItem} ${approvalAccess}
      UNION ALL ${departmentReview.sql}
      UNION ALL SELECT offer.*, '' AS completed_at FROM (${offerDelivery.sql}) offer
      UNION ALL SELECT invitation.*, '' AS completed_at FROM (${assessment.sql}) invitation`;
    bindings.push(...departmentReview.bindings, ...offerDelivery.bindings, ...assessment.bindings);
    if (filter) {
      const result = await readInboxPage(read, sources, bindings, filter, cursor, limit);
      // A deep link may point outside the selected page or status. Never mix that record into the page.
      const focused = focus && !cursor && !result.rows.some(row => row.id === focus)
        ? await read(`SELECT a.*, CASE WHEN ${ordinaryTaskPredicate} THEN 1 ELSE 0 END AS can_complete_here
            FROM (${sources}) a WHERE id=? LIMIT 1`, [...bindings, focus]) : [];
      return { ...result, focused };
    }
    const rows = await read(`SELECT a.*${canComplete} FROM (${sources}) a
      WHERE ${inboxBoundary.sql} ORDER BY ${itemOrder} LIMIT ?`,
      [...bindings, ...inboxBoundary.bindings, tab === "inbox" ? limit + 1 : limit]);
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows.at(-1);
    const nextCursor = hasMore && last ? encodeURIComponent(JSON.stringify({ at: last.updated_at, id: last.id })) : "";
    return { rows, page: { hasMore, nextCursor, limit }, focused: [] };
  };
  const [{ rows: workItems, page: workItemsPage, focused }, aiRuns, templates, cycles, files, messageFiles, deliverableFiles, knowledgeFiles, imports, approvals, views, revisions,
    targetProjects, targetKnowledge, targetDeliverables, activityEvents, deletedItems, archivedCycles, archivedTemplates, archivedProjects, purgeJobs,
    automationRules, automationRuns, eventHealth] = await Promise.all([
    includes("overview", "inbox", "cycles") ? readWorkItems() : { rows: [], page: emptyPage, focused: [] },
    includes("overview", "ai") ? read(`SELECT r.* FROM forge_ai_runs r JOIN actor x ON x.account_group_id=r.account_group_id
      LEFT JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id
      WHERE (r.surface NOT IN ('compensation','specialist-compensation') OR ${salaryRole}=1) AND (x.owner=1 OR lower(r.username)=lower(x.username)) AND (r.project_id='' OR (p.deleted_at='' AND ${projectRead}))
      ORDER BY r.started_at DESC LIMIT 120`) : skipped(),
    includes("overview", "templates") ? read(`SELECT t.* ${visibleTemplates}`, templateBindings) : skipped(),
    includes("overview", "cycles") ? read(`SELECT c.*${cycleOccurrence} FROM forge_cycles c JOIN actor x ON x.account_group_id=c.account_group_id
      JOIN project_hubs p ON p.account_group_id=c.account_group_id AND p.id=c.project_id
      WHERE c.status<>'archived' AND p.deleted_at='' AND ${projectRead} ORDER BY (c.id=?) DESC,c.next_run_at,c.updated_at DESC,c.id LIMIT 100`,[tab==="cycles"?focus:""]) : skipped(),
    includes("overview", "files", "templates") ? filesForTab() : skipped(),
    includes("files") ? read(`SELECT DISTINCT a.id,a.uploaded_by AS owner_username,a.object_key,a.original_name,a.content_type,a.size,'normal' AS sensitivity,
      'conversation' AS visibility,'message' AS source_module,a.id AS source_id,'' AS project_id,'[]' AS tags,'ready' AS extraction_status,
      '' AS extracted_text,'' AS review_due,'' AS retention_until,a.created_at,a.created_at AS updated_at
      FROM message_attachments a JOIN actor x ON x.account_group_id=a.account_group_id
      JOIN forge_messages m ON m.account_group_id=a.account_group_id AND m.reference_id=a.id AND m.message_type='file'
      WHERE (lower(m.sender_username)=lower(x.username) AND m.sender_deleted=0) OR (lower(m.recipient_username)=lower(x.username) AND m.recipient_deleted=0)
      ORDER BY a.created_at DESC LIMIT 60`) : skipped(),
    includes("files") ? read(`SELECT d.id,d.uploader_username AS owner_username,d.source_object_key AS object_key,d.source_name AS original_name,
      d.source_type AS content_type,d.source_size AS size,'normal' AS sensitivity,d.visibility,'deliverable' AS source_module,d.task_id AS source_id,
      d.project_id,'[]' AS tags,'ready' AS extraction_status,d.extracted_text,'' AS review_due,'' AS retention_until,d.created_at,d.updated_at
      FROM project_deliverables d JOIN actor x ON x.account_group_id=d.account_group_id
      JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id
      JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at=''
      WHERE p.deleted_at='' AND ${deliveryRead} ORDER BY d.updated_at DESC LIMIT 60`) : skipped(),
    includes("files") ? read(`SELECT c.id,c.submitted_by AS owner_username,c.source_object_key AS object_key,c.source_name AS original_name,c.source_type AS content_type,
      c.source_size AS size,'sensitive' AS sensitivity,c.visibility,'knowledge-source' AS source_module,c.id AS source_id,'' AS project_id,c.tags,
      'ready' AS extraction_status,'' AS extracted_text,c.review_due,'' AS retention_until,c.created_at,c.created_at AS updated_at
      FROM knowledge_candidates c JOIN actor x ON x.account_group_id=c.account_group_id WHERE c.source_object_key<>''
        AND (x.platform=1 OR lower(c.submitted_by)=lower(x.username) OR (x.owner=1 AND c.library_scope='shared')) ORDER BY c.created_at DESC LIMIT 60`) : skipped(),
    includes("imports") ? read(`SELECT b.* FROM forge_import_batches b JOIN actor x ON x.account_group_id=b.account_group_id
      LEFT JOIN project_hubs p ON p.account_group_id=b.account_group_id AND p.id=b.target_id
      WHERE (x.owner=1 OR lower(b.username)=lower(x.username)) AND (
        (b.destination IN ('project-actions','risk-actions') AND p.deleted_at='' AND ${projectRead})
        OR (b.destination='compensation' AND ${salaryRole}=1 AND EXISTS(SELECT 1 FROM compensation_models cm WHERE cm.account_group_id=b.account_group_id AND cm.id=b.target_id
          AND (cm.project_id='' OR EXISTS(SELECT 1 FROM project_hubs cp WHERE cp.account_group_id=cm.account_group_id AND cp.id=cm.project_id AND cp.deleted_at=''))))
        OR (b.destination='knowledge' AND b.target_id=''))
      ${importsBefore.sql} ORDER BY b.created_at DESC,b.id DESC LIMIT ?`, [...importsBefore.bindings, historyLimit(80)]) : skipped(),
    includes("overview", "approvals") ? read(`SELECT a.* FROM forge_approvals a JOIN actor x ON x.account_group_id=a.account_group_id
      LEFT JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id
      WHERE (x.owner=1 OR lower(a.requester_username)=lower(x.username) OR lower(a.approver_username)=lower(x.username))
        AND (a.project_id='' OR (p.deleted_at='' AND ${projectRead})) AND (
          (a.entity_type='project' AND a.entity_id=a.project_id AND p.id IS NOT NULL)
          OR (a.entity_type='deliverable' AND EXISTS(SELECT 1 FROM project_deliverables d JOIN forge_action_items w
            ON w.account_group_id=d.account_group_id AND w.project_id=d.project_id AND w.id=d.task_id AND w.deleted_at=''
            WHERE d.account_group_id=a.account_group_id AND d.id=a.entity_id AND d.project_id=a.project_id))
          OR (a.entity_type='knowledge' AND EXISTS(SELECT 1 FROM knowledge_items k WHERE k.account_group_id=a.account_group_id AND k.id=a.entity_id))
          OR (a.entity_type='compensation-model' AND ${salaryRole}=1 AND EXISTS(SELECT 1 FROM compensation_models c WHERE c.account_group_id=a.account_group_id AND c.id=a.entity_id AND c.project_id=a.project_id))
          OR (a.entity_type='import' AND EXISTS(SELECT 1 FROM forge_import_batches b WHERE b.account_group_id=a.account_group_id AND b.id=a.entity_id AND (b.destination<>'compensation' OR ${salaryRole}=1))))
      ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END,a.created_at DESC LIMIT 120`) : skipped(),
    includes("overview", "inbox") ? read(`SELECT v.* FROM forge_saved_views v JOIN actor x ON x.account_group_id=v.account_group_id
      WHERE v.shared=1 OR lower(v.username)=lower(x.username) OR x.owner=1 ORDER BY v.updated_at DESC LIMIT 80`) : skipped(),
    includes("revisions") ? read(`SELECT r.* FROM forge_entity_revisions r JOIN actor x ON x.account_group_id=r.account_group_id
      WHERE r.entity_type<>'assessment-interview'
      AND (r.entity_type NOT IN ('compensation','compensation-model','compensation-run','compensation-analysis') OR ${salaryRole}=1) AND (lower(r.created_by)=lower(x.username) OR x.owner=1) ${revisionsBefore.sql} ORDER BY r.created_at DESC,r.id DESC LIMIT ?`, [...revisionsBefore.bindings, historyLimit(120)]) : skipped(),
    includes("approvals", "imports") ? read(`SELECT p.id,'project' AS entity_type,p.name AS title,p.id AS project_id,'/projects?id='||p.id AS source_path
      FROM project_hubs p JOIN actor x ON x.account_group_id=p.account_group_id WHERE p.deleted_at='' AND ${projectRead} ORDER BY p.updated_at DESC LIMIT 100`) : skipped(),
    includes("approvals") ? read(`SELECT k.id,'knowledge' AS entity_type,k.title,'' AS project_id,'/knowledge?focus='||k.id AS source_path
      FROM knowledge_items k JOIN actor x ON x.account_group_id=k.account_group_id WHERE ${knowledge.sql}
        AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=k.account_group_id AND z.id=k.id)
      ORDER BY k.updated_at DESC LIMIT 120`, knowledge.bindings) : skipped(),
    includes("approvals") ? read(`SELECT d.id,'deliverable' AS entity_type,d.source_name AS title,d.project_id,d.source_object_key,
      '/projects?id='||d.project_id||'&deliverable='||d.id AS source_path FROM project_deliverables d JOIN actor x ON x.account_group_id=d.account_group_id
      JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id
      JOIN forge_action_items a ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at='' AND a.item_type<>'approval'
      WHERE p.deleted_at='' AND d.acceptance_status='pending' AND ${deliveryRead} AND (x.owner=1 OR EXISTS(SELECT 1 FROM project_members m
        WHERE m.account_group_id=d.account_group_id AND m.project_id=d.project_id AND lower(m.username)=lower(x.username) AND m.status='active'
          AND (x.role<>'admin' OR m.project_role='pm') AND (m.project_role IN ('sponsor','pm','pmo') OR lower(d.uploader_username)=lower(x.username))))
      ORDER BY d.updated_at DESC LIMIT 120`) : skipped(),
    includes("overview", "revisions") ? read(`SELECT e.* FROM forge_activity_events e JOIN actor x ON x.account_group_id=e.account_group_id
      JOIN project_hubs p ON p.account_group_id=e.account_group_id AND p.id=e.project_id WHERE p.deleted_at='' AND ${projectRead}
        AND (e.entity_type NOT IN ('compensation','compensation-model','compensation-run','compensation-analysis') OR ${salaryRole}=1)
        AND NOT EXISTS(SELECT 1 FROM forge_activity_tombstones t WHERE t.account_group_id=e.account_group_id AND t.activity_id=e.id AND t.project_id=e.project_id)
      ORDER BY e.created_at DESC LIMIT 80`) : skipped(),
    includes("trash") ? read(`SELECT a.* FROM forge_action_items a JOIN actor x ON x.account_group_id=a.account_group_id
      LEFT JOIN project_hubs p ON p.account_group_id=a.account_group_id AND p.id=a.project_id WHERE a.deleted_at<>'' AND a.source_type<>'performance'
        AND ((a.project_id='' AND (x.owner=1 OR lower(a.created_by)=lower(x.username))) OR (a.project_id<>'' AND p.deleted_at='' AND ${projectRead})) ${itemsBefore.sql} ORDER BY a.deleted_at DESC,a.id DESC LIMIT ?`, [...itemsBefore.bindings, historyLimit(120)]) : skipped(),
    includes("trash") ? read(`SELECT c.* FROM forge_cycles c JOIN actor x ON x.account_group_id=c.account_group_id
      JOIN project_hubs p ON p.account_group_id=c.account_group_id AND p.id=c.project_id WHERE c.status='archived' AND p.deleted_at='' AND ${projectRead} ${cyclesBefore.sql} ORDER BY c.updated_at DESC,c.id DESC LIMIT ?`, [...cyclesBefore.bindings, historyLimit(120)]) : skipped(),
    includes("trash") ? read(`SELECT t.* FROM forge_templates t JOIN actor x ON x.account_group_id=t.account_group_id
      WHERE t.status='archived' AND (x.owner=1 OR lower(t.owner_username)=lower(x.username)) ${templatesBefore.sql} ORDER BY t.updated_at DESC,t.id DESC LIMIT ?`, [...templatesBefore.bindings, historyLimit(120)]) : skipped(),
    includes("trash") ? read(`SELECT p.id,p.name,p.username AS owner_username,p.deleted_at,p.updated_at FROM project_hubs p JOIN actor x ON x.account_group_id=p.account_group_id
      WHERE p.deleted_at<>'' AND (x.role IN ('owner','hrvp') OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id
        AND lower(m.username)=lower(x.username) AND m.status='active' AND m.project_role IN ('sponsor','pm','pmo') AND (x.role<>'admin' OR m.project_role='pm')))
      ${projectsBefore.sql} ORDER BY p.deleted_at DESC,p.id DESC LIMIT ?`, [...projectsBefore.bindings, historyLimit(120)]) : skipped(),
    includes("trash") ? read(`SELECT j.* FROM forge_purge_jobs j JOIN actor x ON x.account_group_id=j.account_group_id
      WHERE lower(j.requested_by)=lower(x.username) OR x.owner=1 ORDER BY j.created_at DESC LIMIT 80`) : skipped(),
    includes("overview", "automations") ? read(`SELECT r.* FROM forge_automation_rules r JOIN actor x ON x.account_group_id=r.account_group_id
      JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id WHERE p.deleted_at='' AND ${projectRead} ORDER BY r.updated_at DESC LIMIT 120`) : skipped(),
    includes("overview", "automations") ? read(`SELECT z.*,r.name AS rule_name,r.trigger_type,r.action_type FROM forge_automation_runs z JOIN actor x ON x.account_group_id=z.account_group_id
      JOIN forge_automation_rules r ON r.account_group_id=z.account_group_id AND r.id=z.rule_id AND r.project_id=z.project_id
      JOIN project_hubs p ON p.account_group_id=r.account_group_id AND p.id=r.project_id WHERE p.deleted_at='' AND ${projectRead}
      ORDER BY CASE z.status WHEN 'pending' THEN 0 WHEN 'running' THEN 1 ELSE 2 END,z.created_at DESC LIMIT 160`) : skipped(),
    includes("overview") && hasOwnerPermissions(role) ? read(`SELECT
      (SELECT COUNT(*) FROM forge_event_outbox e WHERE e.account_group_id=x.account_group_id AND e.status IN ('pending','retry','processing')) AS pending,
      (SELECT COUNT(*) FROM forge_event_outbox e WHERE e.account_group_id=x.account_group_id AND e.status='dead_letter') AS dead_letters,
      (SELECT COUNT(*) FROM forge_event_deliveries e WHERE e.account_group_id=x.account_group_id AND e.status='processed') AS delivered,
      (SELECT COUNT(*) FROM forge_purge_jobs j WHERE j.account_group_id=x.account_group_id AND j.status IN ('pending','retry','running')) AS purge_pending FROM actor x`) : skipped(),
  ]);
  const historyCandidates: HistoryPosition[] = historyTab ? (tab === "trash" ? [
    ...deletedItems.map(row => ({ at: String(row.deleted_at), type: "work-item", id: String(row.id) })),
    ...archivedCycles.map(row => ({ at: String(row.updated_at), type: "cycle", id: String(row.id) })),
    ...archivedTemplates.map(row => ({ at: String(row.updated_at), type: "template", id: String(row.id) })),
    ...archivedProjects.map(row => ({ at: String(row.deleted_at), type: "project", id: String(row.id) })),
  ] : (tab === "imports" ? imports : revisions).map(row => ({ at: String(row.created_at), type: tab === "imports" ? "import" : "revision", id: String(row.id) }))) : [];
  historyCandidates.sort((left, right) => right.at.localeCompare(left.at) || (left.type === right.type ? 0 : left.type < right.type ? 1 : -1) || (left.id === right.id ? 0 : left.id < right.id ? 1 : -1));
  const historySlice = historyCandidates.slice(0, limit);
  const historyKeys = new Set(historySlice.map(row => `${row.type}:${row.id}`));
  const onHistoryPage = (row: Record<string, unknown>, type: string) => !historyTab || historyKeys.has(`${type}:${row.id}`);
  const historyHasMore = historyCandidates.length > limit;
  const historyLast = historySlice.at(-1);
  const importIds = await readableImportIds(db, scope, [
    ...imports.map((row) => String(row.id)),
    ...[...revisions, ...activityEvents].filter((row) => row.entity_type === "import").map((row) => String(row.entity_id)),
  ]);
  const approvalIds = await readableApprovalIds(db, scope, [
    ...approvals.map((row) => String(row.id)),
    ...[...workItems, ...focused, ...deletedItems].filter((row) => row.item_type === "approval" || row.source_type === "approval").map((row) => String(row.source_id)),
    ...[...revisions, ...activityEvents].filter((row) => row.entity_type === "approval").map((row) => String(row.entity_id)),
  ]);
  const readableItem = (row: Record<string, unknown>) => row.item_type !== "approval" && row.source_type !== "approval"
    || row.item_type === "approval" && row.source_type === "approval" && approvalIds.has(String(row.source_id));
  const templateIds = await readableTemplateIds(db, scope, activityEvents.filter((row) => row.entity_type === "template").map((row) => String(row.entity_id)));
  const fileIds = await readableFileIds(db, scope, activityEvents.filter((row) => row.entity_type === "file").map((row) => String(row.entity_id)));
  const authorizedRevisions: Record<string, unknown>[] = [];
  for (const revision of revisions) {
    if (revision.entity_type === "approval" && !approvalIds.has(String(revision.entity_id))) continue;
    try {
      await assertCurrentOperationAccess(db, { accountGroup: options.accountGroup, actorId: scope.actorUserId, actorName: scope.actorUsername,
        actorRole: scope.effectiveRole, resourceKind: "revision", resourceId: String(revision.id), action: "read" });
      authorizedRevisions.push(revision);
    } catch (error) { if (!(error instanceof DomainError && error.code === "OPERATIONS_ACCESS_DENIED")) throw error; }
  }
  const unifiedFiles = mapRows([...files, ...messageFiles, ...deliverableFiles, ...knowledgeFiles]
    .filter((row) => storedObjectBelongsToGroup(scope.accountGroupId, String(row.object_key || ""))))
    .map((file): Record<string, unknown> => {
      const id = encodeURIComponent(String(file.id));
      const source = String(file.sourceModule || "files");
      const href = source === "message" ? `/api/messages/attachments?id=${id}` : source === "deliverable" ? `/api/project-hubs/deliverables?id=${id}`
        : source === "knowledge-source" ? `/api/knowledge/candidates/source?id=${id}` : `/api/operations/files?id=${id}`;
      // Internal object paths are never needed by the list client.
      delete file.objectKey;
      return { ...file, downloadHref: href, previewHref: ["files", "template", "template-instance"].includes(source) ? `${href}&preview=1` : href };
    }).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  const performanceSummary = includes("overview") && hasOwnerPermissions(role)
    ? await listPerformanceSummary({ username, role, accountGroup: options.accountGroup }) : [];
  const visibleAutomationRuns = await readableAutomationRows(db, scope, automationRuns);
  await revalidateTenantScope(db, scope);
  const readableAiRuns=[];
  for(const row of aiRuns){
    if(['compensation','specialist-compensation','performance'].includes(String(row.surface)) && !await getUnifiedRun(db,
      {username:scope.actorUsername,role:scope.effectiveRole,accountGroup:scope},{id:String(row.id),store:'generic'}))continue;
    if(row.surface!=='project-stakeholder-strategy'||await canReadStakeholderStrategyRun(db,scope,row))readableAiRuns.push(row);
  }
  await revalidateTenantScope(db,scope);
  const stakeholderAlerts = includes("overview", "inbox") ? await listStakeholderAlerts(db,scope) : [];
  await assertPerformanceWorkItemHandoff(db,scope,[...workItems, ...focused].filter(row=>!isProjectedWorkItem(String(row.source_type ?? ""),String(row.id))).map(row=>String(row.id)));
  return {
    historyPage: { hasMore: historyHasMore, nextCursor: historyHasMore && historyLast ? encodeURIComponent(JSON.stringify(historyLast)) : "", limit },
    stakeholderAlerts,
    workItems: mapRows(workItems.filter(readableItem)),
    workItemsPage,
    focusedWorkItem: mapRows(focused.filter(readableItem))[0] ?? null,
    aiRuns: mapRows(readableAiRuns).map((run): Record<string, unknown> => { delete run.executionScope; delete run.leaseToken; return { ...run, inputSnapshot: null }; }),
    templates: mapRows(templates), cycles: mapRows(cycles), files: unifiedFiles, imports: mapRows(imports.filter((row) => importIds.has(String(row.id)) && onHistoryPage(row, "import"))), approvals: mapRows(approvals.filter((row) => approvalIds.has(String(row.id))).map(row => row.entity_type === 'recruitment-offer' ? { ...row, title: '录用审批 ' + String(row.id), snapshot_before: '{}', snapshot_after: '{}', comment: '', evidence: '' } : row)), views: mapRows(views),
    revisions: mapRows(authorizedRevisions.filter(row => onHistoryPage(row, "revision"))), activityEvents: mapRows(activityEvents.filter((row) => (row.entity_type !== "approval" || approvalIds.has(String(row.entity_id)))
      && (row.entity_type !== "import" || importIds.has(String(row.entity_id)))
      && (row.entity_type !== "template" || templateIds.has(String(row.entity_id)))
      && (row.entity_type !== "file" || fileIds.has(String(row.entity_id))))),
    recycleItems: [
      ...mapRows(deletedItems.filter(row => readableItem(row) && onHistoryPage(row, "work-item"))).map((r) => ({ ...r, recycleType: "work-item", recycleTitle: r.title, recycledAt: r.deletedAt })),
      ...mapRows(archivedCycles.filter(row => onHistoryPage(row, "cycle"))).map((r) => ({ ...r, recycleType: "cycle", recycleTitle: r.title, recycledAt: r.updatedAt })),
      ...mapRows(archivedTemplates.filter(row => onHistoryPage(row, "template"))).map((r) => ({ ...r, recycleType: "template", recycleTitle: r.name, recycledAt: r.updatedAt })),
      ...mapRows(archivedProjects.filter(row => onHistoryPage(row, "project"))).map((r) => ({ ...r, recycleType: "project", recycleTitle: r.name, recycledAt: r.deletedAt })),
    ].sort((a, b) => String(b.recycledAt || "").localeCompare(String(a.recycledAt || ""))),
    purgeJobs: mapRows(purgeJobs), eventHealth: eventHealth[0] ?? { pending: 0, dead_letters: 0, delivered: 0, purge_pending: 0 },
    approvalTargets: mapRows([...targetProjects, ...targetKnowledge,
      ...targetDeliverables.filter((row) => storedObjectBelongsToGroup(scope.accountGroupId, String(row.source_object_key)))
        .map((row) => { const safe = { ...row }; delete safe.source_object_key; return safe; })]),
    automationRules: mapRows(automationRules), automationRuns: mapRows(visibleAutomationRuns), performanceSummary,
  };
}

export async function listAutomations(username: string, role: string, accountGroup?: AccountGroupContext) {
  const result = await listOperations(username, role as UserRole, "automations", { accountGroup });
  return { automationRules: result.automationRules, automationRuns: result.automationRuns };
}

export async function serializeOperationProjectCatalog<T extends { id: string; actions?: unknown[] }>(username: string, role: UserRole, projects: T[], accountGroup?: AccountGroupContext) {
  if (!projects.length) return [];
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, accountGroup, role);
  const guard = tenantMutationGuard(scope);
  const rows = await db.prepare(`SELECT p.id,m.project_role FROM project_hubs p LEFT JOIN project_members m
    ON m.account_group_id=p.account_group_id AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.deleted_at='' AND ${guard.sql}`).bind(scope.actorUsername, scope.accountGroupId, ...guard.bindings)
    .all<{ id: string; project_role: string | null }>();
  const canonical = new Map((rows.results ?? []).map((r) => [r.id, r.project_role]));
  await revalidateTenantScope(db, scope);
  return projects.filter((p) => canonical.has(p.id)).map((p) => {
    if (hasOwnerPermissions(role)) return p;
    const projectRole = canonical.get(p.id);
    return projectRole ? { ...p, accessRole: projectRole, hasDirectAccess: true } : { ...p, accessRole: "viewer", hasDirectAccess: false, actions: [] };
  });
}
