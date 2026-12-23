import { env } from "cloudflare:workers";

import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectAccessCheck, projectAccessPredicate, projectScope, type ProjectActor } from "./projectTenancy";
import { findTenantContact, tenantContactCheck } from "./tenantDirectory";
import { expectedHttpError } from "../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";

export type ProjectNotification = {
  id: string;
  projectId: string;
  recipientUsername: string;
  actorUsername: string;
  notificationType: "deliverable_accepted" | "deliverable_returned" | "automation_reminder" | "project_comment" | "project_event";
  title: string;
  message: string;
  deliverableId: string;
  readAt: string;
  createdAt: string;
};

type Row = {
  id: string;
  project_id: string;
  recipient_username: string;
  actor_username: string;
  notification_type: string;
  title: string;
  message: string;
  deliverable_id: string;
  read_at: string;
  created_at: string;
};

function getD1() { return (env as { DB?: D1Database }).DB ?? null; }

function fromRow(row: Row): ProjectNotification {
  return {
    id: row.id,
    projectId: row.project_id,
    recipientUsername: row.recipient_username,
    actorUsername: row.actor_username,
    notificationType:
      row.notification_type === "project_comment" || row.notification_type === "project_event" ? row.notification_type :
      row.notification_type === "deliverable_accepted"
        ? "deliverable_accepted"
        : row.notification_type === "automation_reminder"
          ? "automation_reminder"
          : "deliverable_returned",
    title: row.title,
    message: row.message,
    deliverableId: row.deliverable_id,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

type NotificationSubject = { projectId: string; recipientUsername: string; recipientRole?: UserRole; accountGroup?: AccountGroupContext };

function notificationAccess(scope: TenantScope) {
  return { sql: `(?=1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id
    AND m.project_id=p.id AND lower(m.username)=lower(?) AND m.status='active')) AND ?<>'visitor'`,
    bindings: [hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.effectiveRole] };
}

type NotificationInput = Omit<ProjectNotification, "id" | "readAt" | "createdAt"> & { accountGroup?: AccountGroupContext };
/** No writes here: the parent action commits these effects and all checks in one tenant transaction. */
export async function prepareProjectNotification(db: D1Database, scope: TenantScope, input: NotificationInput) {
  await projectScope(db, input.actorUsername, scope);
  const contact = await findTenantContact(db, scope, input.recipientUsername);
  if (!contact || contact.role === "visitor") throw expectedHttpError("resource_not_found");
  const access = projectAccessPredicate(scope, true);
  if (!await db.prepare(`SELECT p.id FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, input.projectId, ...access.bindings).first())
    throw expectedHttpError("access_denied");
  const notification: ProjectNotification = { id: `PN-${crypto.randomUUID()}`, projectId: input.projectId,
    recipientUsername: contact.username, actorUsername: scope.actorUsername, notificationType: input.notificationType,
    title: input.title.trim().slice(0, 240), message: input.message.trim().slice(0, 2000), deliverableId: input.deliverableId,
    readAt: "", createdAt: new Date().toISOString() };
  const checks = [projectAccessCheck(db, scope, input.projectId, { management: true }), tenantContactCheck(db, scope, contact),
    tenantTransactionCheck(db, `?=1 OR EXISTS(SELECT 1 FROM project_members WHERE account_group_id=? AND project_id=?
      AND lower(username)=lower(?) AND status='active')`, hasOwnerPermissions(contact.role) ? 1 : 0, scope.accountGroupId, input.projectId, contact.username)];
  if (input.deliverableId) {
    const reminder = input.notificationType === "automation_reminder";
    checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_deliverables WHERE account_group_id=? AND project_id=? AND id=?)
      ${reminder ? "OR EXISTS(SELECT 1 FROM forge_action_items WHERE account_group_id=? AND project_id=? AND id=? AND deleted_at='')" : ""}`,
      scope.accountGroupId, input.projectId, input.deliverableId,
      ...(reminder ? [scope.accountGroupId, input.projectId, input.deliverableId] : [])));
  } else if (input.notificationType !== "automation_reminder") throw expectedHttpError("invalid_request");
  const statements = [
    db.prepare(`INSERT INTO project_notifications(account_group_id,id,project_id,recipient_username,actor_username,notification_type,
      title,message,deliverable_id,read_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,'',?)`)
      .bind(scope.accountGroupId, notification.id, input.projectId, contact.username, scope.actorUsername,
        notification.notificationType, notification.title, notification.message, notification.deliverableId, notification.createdAt),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [contact.username] }),
  ];
  return { notification, statements, checks, requiredChanges: [0] };
}

export async function createProjectNotification(input: NotificationInput) {
  const db = getD1();
  if (!db) throw new Error("Project notification storage is unavailable");
  const scope = await projectScope(db, input.actorUsername, input.accountGroup);
  const prepared = await prepareProjectNotification(db, scope, input);
  await runTenantTransaction(db, scope, prepared.statements, prepared);
  return prepared.notification;
}

export async function listProjectNotifications(input: NotificationSubject) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, input.recipientUsername, input.accountGroup, input.recipientRole);
  const access = notificationAccess(scope);
  const rows = await db.prepare(`SELECT n.* FROM project_notifications n
    JOIN project_hubs p ON p.account_group_id=n.account_group_id AND p.id=n.project_id AND p.deleted_at=''
    WHERE n.account_group_id=? AND n.project_id=? AND lower(n.recipient_username)=lower(?) AND ${access.sql}
    ORDER BY n.created_at DESC LIMIT 80`)
    .bind(scope.accountGroupId, input.projectId, scope.actorUsername, ...access.bindings).all<Row>();
  return (rows.results ?? []).map(fromRow);
}

export async function listUserProjectNotifications(recipientUsername: string, recipientRole?: UserRole, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, recipientUsername, accountGroup, recipientRole);
  const access = notificationAccess(scope);
  const rows = await db.prepare(`SELECT n.* FROM project_notifications n JOIN project_hubs p
    ON p.account_group_id=n.account_group_id AND p.id=n.project_id AND p.deleted_at=''
    WHERE n.account_group_id=? AND lower(n.recipient_username)=lower(?) AND ${access.sql}
    ORDER BY CASE WHEN n.read_at='' THEN 0 ELSE 1 END,n.created_at DESC LIMIT 160`)
    .bind(scope.accountGroupId, scope.actorUsername, ...access.bindings).all<Row>();
  return (rows.results ?? []).map(fromRow);
}

async function markNotificationsRead(input: NotificationSubject & { id?: string }) {
  const db = getD1();
  if (!db) return 0;
  const scope = await projectScope(db, input.recipientUsername, input.accountGroup, input.recipientRole);
  const access = notificationAccess(scope);
  const results = await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE project_notifications SET read_at=? WHERE account_group_id=? AND project_id=?
      AND lower(recipient_username)=lower(?) ${input.id ? "AND id=?" : "AND read_at=''"} AND EXISTS(
        SELECT 1 FROM project_hubs p WHERE p.account_group_id=project_notifications.account_group_id
        AND p.id=project_notifications.project_id AND p.deleted_at='' AND ${access.sql}) RETURNING id`)
      .bind(new Date().toISOString(), scope.accountGroupId, input.projectId, scope.actorUsername, ...(input.id ? [input.id] : []), ...access.bindings),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [scope.actorUsername] }),
  ]);
  return results[0]?.results.length ?? 0;
}

export async function markProjectNotificationRead(input: NotificationSubject & { id: string }) {
  if (!input.id) throw expectedHttpError("invalid_request");
  return await markNotificationsRead(input) > 0;
}
export async function markAllProjectNotificationsRead(input: NotificationSubject) { return markNotificationsRead(input); }

export async function removeDeliverableNotifications(projectId: string, deliverableId: string, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return 0;
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  if (!projectId || !deliverableId) return 0;
  const results = await runTenantTransaction(db, scope, [
    await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [projectId] }),
    db.prepare("DELETE FROM project_notifications WHERE account_group_id=? AND project_id=? AND deliverable_id=? RETURNING id")
      .bind(scope.accountGroupId, projectId, deliverableId),
  ], { checks: [projectAccessCheck(db, scope, projectId, { management: true })] });
  return results[1]?.results.length ?? 0;
}
