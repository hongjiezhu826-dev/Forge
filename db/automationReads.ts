import type { TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { projectPermission } from "./operationWorkItems";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import { findTenantContact } from "./tenantDirectory";
import { readableApprovalIds } from "./approvalReadModels";
import { automationObject } from "./automationManagement";

/** A project membership does not grant access to every source snapshot or arbitrary result ID stored in a run. */
export async function readableAutomationRows(db: D1Database, scope: TenantScope, rows: Record<string, unknown>[]) {
  await projectScope(db, scope.actorUsername, scope, scope.effectiveRole);
  const access = projectPermission(scope), result: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (row.account_group_id !== scope.accountGroupId) continue;
    const projectId = String(row.project_id), input = automationObject(row.input_snapshot), id = String(input.entityId || "");
    const project = await db.prepare(`SELECT p.id,p.name FROM project_hubs p WHERE p.id=? AND ${access.sql}`)
      .bind(projectId, ...access.bindings).first<{ id: string; name: string }>();
    if (!project || (input.projectId !== undefined && input.projectId !== projectId)) continue;
    let source: Record<string, unknown>;
    if (input.entityType === "work-item" && row.trigger_type === "task_overdue") {
      const task = await db.prepare(`SELECT id,title,due_at FROM forge_action_items WHERE account_group_id=? AND project_id=? AND id=?
        AND deleted_at='' AND item_type<>'approval' AND source_type<>'approval'`).bind(scope.accountGroupId, projectId, id).first<{ id: string; title: string; due_at: string }>();
      if (!task) continue;
      source = { entityType: "work-item", entityId: id, projectId, title: task.title, dueAt: task.due_at };
    } else if (input.entityType === "deliverable" && row.trigger_type === "deliverable_submitted") {
      const delivery = await db.prepare(`SELECT d.* FROM project_deliverables d JOIN forge_action_items a
        ON a.account_group_id=d.account_group_id AND a.project_id=d.project_id AND a.id=d.task_id
          AND a.deleted_at='' AND a.item_type<>'approval' AND a.source_type<>'approval'
        WHERE d.account_group_id=? AND d.project_id=? AND d.id=? AND (d.visibility='project' OR ?='owner'
          OR (d.visibility='managers' AND EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id
            AND m.project_id=d.project_id AND lower(m.username)=lower(?) AND m.status='active' AND m.project_role IN ('pm','pmo','sponsor'))))`)
        .bind(scope.accountGroupId, projectId, id, scope.effectiveRole, scope.actorUsername).first<Record<string, unknown>>();
      if (!delivery || !storedObjectBelongsToGroup(scope.accountGroupId, String(delivery.source_object_key))) continue;
      source = { entityType: "deliverable", entityId: id, projectId, taskId: delivery.task_id, title: delivery.note || delivery.source_name, submittedAt: delivery.created_at };
    } else if (input.entityType === "project" && row.trigger_type === "project_health_risk" && id === projectId) {
      source = { entityType: "project", entityId: id, projectId, title: project.name };
      for (const key of ["score", "blocked", "overdue", "unowned"]) if (typeof input[key] === "number" && Number.isFinite(input[key]) && Number(input[key]) >= 0) source[key] = input[key];
    } else continue;
    const recipient = typeof input.recipientUsername === "string" ? await findTenantContact(db, scope, input.recipientUsername) : null;
    if (recipient) source.recipientUsername = recipient.username;
    const stored = automationObject(row.output_snapshot), output: Record<string, unknown> = {};
    if (row.status === "executed" && input.entityType === "deliverable" && typeof stored.approvalId === "string") {
      const approval = await db.prepare("SELECT id FROM forge_approvals WHERE account_group_id=? AND id=? AND project_id=? AND entity_type='deliverable' AND entity_id=?")
        .bind(scope.accountGroupId, stored.approvalId, projectId, id).first<{ id: string }>();
      if (approval && (await readableApprovalIds(db, scope, [approval.id])).has(approval.id)) output.approvalId = approval.id;
    }
    if (row.status === "executed" && typeof stored.notificationId === "string") {
      const notification = await db.prepare("SELECT id FROM project_notifications WHERE account_group_id=? AND id=? AND project_id=? AND notification_type='automation_reminder' AND deliverable_id=?")
        .bind(scope.accountGroupId, stored.notificationId, projectId, input.entityType === "work-item" ? id : "").first<{ id: string }>();
      if (notification) output.notificationId = notification.id;
    }
    if (row.status === "failed") output.error = stored.error === "automation_claim_expired" ? "执行已超时，请重新人工确认。"
      : stored.executionProtocol === 2 ? "本次执行未完成，未产生业务动作，可重试。" : "历史执行结果需人工核对，不能直接重试。";
    result.push({ ...row, input_snapshot: JSON.stringify(source), output_snapshot: JSON.stringify(output) });
  }
  return result;
}
