import { env } from "cloudflare:workers";
import type { ProjectRole } from "../app/projects/projectHubTypes";
import type { AccountGroupContext } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { findTenantContact, tenantContactCheck } from "./tenantDirectory";
import { projectAccessCheck, projectAccessPredicate, projectScope, type ProjectActor } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { hasOwnerPermissions } from "../app/auth/roles";

const PROJECT_ROLES: ProjectRole[] = ["sponsor", "pm", "pmo", "sup", "lead", "contributor", "viewer"];

export type ProjectMember = {
  projectId: string;
  username: string;
  projectRole: ProjectRole;
  status: "invited" | "active" | "declined";
  invitedBy: string;
  createdAt: string;
  updatedAt: string;
};

type MemberRow = {
  project_id: string; username: string; project_role: string; status: string;
  invited_by: string; created_at: string; updated_at: string;
};

function getD1() { return (env as { DB?: D1Database }).DB ?? null; }

function fromRow(row: MemberRow): ProjectMember {
  return { projectId: row.project_id, username: row.username,
    projectRole: PROJECT_ROLES.includes(row.project_role as ProjectRole) ? row.project_role as ProjectRole : "viewer",
    status: ["invited", "active", "declined"].includes(row.status) ? row.status as ProjectMember["status"] : "invited",
    invitedBy: row.invited_by, createdAt: row.created_at, updatedAt: row.updated_at };
}

export async function listProjectMembers(projectId: string, actor?: ProjectActor) {
  const db = getD1();
  if (!db) return [];
  const scope = await projectScope(db, actor?.username, actor?.accountGroup, actor?.role);
  const access = projectAccessPredicate(scope);
  const result = await db.prepare(`SELECT members.* FROM project_members members
    JOIN project_hubs p ON p.account_group_id=members.account_group_id AND p.id=members.project_id
    WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}
    ORDER BY CASE members.status WHEN 'active' THEN 0 WHEN 'invited' THEN 1 ELSE 2 END,members.created_at,lower(members.username)`)
    .bind(scope.accountGroupId, projectId, ...access.bindings).all<MemberRow>();
  return (result.results ?? []).map(fromRow);
}

export async function getProjectPermission(username: string, projectId: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, username, accountGroup);
  const access = projectAccessPredicate(scope);
  const row = await db.prepare(`SELECT p.username AS owner_username,m.project_role FROM project_hubs p
    LEFT JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id=p.id
      AND lower(m.username)=lower(?) AND m.status='active'
    WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`)
    .bind(scope.actorUsername, scope.accountGroupId, projectId, ...access.bindings)
    .first<{ owner_username: string; project_role: ProjectRole | null }>();
  if (!row) return null;
  return { owner: hasOwnerPermissions(scope.effectiveRole), role: hasOwnerPermissions(scope.effectiveRole) ? "pm" as const : row.project_role ?? "viewer", status: "active" as const };
}

export async function inviteProjectMember(input: {
  projectId: string; username: string; projectRole: ProjectRole; invitedBy: string; accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) throw new Error("Project member storage is unavailable");
  const scope = await projectScope(db, input.invitedBy, input.accountGroup);
  if (!PROJECT_ROLES.includes(input.projectRole)) throw expectedHttpError("invalid_request");
  const access = projectAccessPredicate(scope, true);
  const parent = await db.prepare(`SELECT p.id FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, input.projectId, ...access.bindings).first();
  if (!parent) throw expectedHttpError("access_denied");
  const contact = await findTenantContact(db, scope, input.username);
  if (!contact || contact.role === "visitor") throw expectedHttpError("resource_not_found");
  if (contact.username.toLowerCase() === scope.actorUsername.toLowerCase()) throw expectedHttpError("invalid_request");
  const now = new Date().toISOString();
  await runTenantTransaction(db, scope, [
    db.prepare(`INSERT INTO project_members(account_group_id,project_id,username,project_role,status,invited_by,created_at,updated_at)
      VALUES (?,?,?,?,'invited',?,?,?) ON CONFLICT(account_group_id,project_id,username) DO UPDATE SET
      project_role=excluded.project_role,status='invited',invited_by=excluded.invited_by,updated_at=excluded.updated_at
      WHERE project_members.account_group_id=excluded.account_group_id`)
      .bind(scope.accountGroupId, input.projectId, contact.username, input.projectRole, scope.actorUsername, now, now),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [contact.username], projectIds: [input.projectId] }),
  ], { requiredChanges: [0], checks: [projectAccessCheck(db, scope, input.projectId, { management: true }), tenantContactCheck(db, scope, contact)] });
  return { projectId: input.projectId, username: contact.username, projectRole: input.projectRole,
    status: "invited" as const, invitedBy: scope.actorUsername, createdAt: now, updatedAt: now };
}

export async function answerProjectInvitation(input: { projectId: string; username: string; accept: boolean; accountGroup?: AccountGroupContext }) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, input.username, input.accountGroup);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  const results = await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE project_members SET status=?,updated_at=? WHERE account_group_id=? AND project_id=?
      AND lower(username)=lower(?) AND status='invited' AND EXISTS(SELECT 1 FROM project_hubs p
        WHERE p.account_group_id=project_members.account_group_id AND p.id=project_members.project_id AND p.deleted_at='')`)
      .bind(input.accept ? "active" : "declined", new Date().toISOString(), scope.accountGroupId, input.projectId, scope.actorUsername),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [scope.actorUsername], projectIds: [input.projectId] }),
  ]);
  return Number(results[0]?.meta.changes) > 0;
}

export async function updateProjectMemberRole(input: {
  projectId: string; username: string; projectRole: ProjectRole; expectedRole: ProjectRole; actor: ProjectActor;
}) {
  const db = getD1();
  if (!db) throw new Error("Project member storage is unavailable");
  const scope = await projectScope(db, input.actor.username, input.actor.accountGroup, input.actor.role);
  if (!["sponsor", "pm", "pmo", "contributor"].includes(input.projectRole)) throw expectedHttpError("invalid_request");
  const access = projectAccessPredicate(scope, true);
  const parent = await db.prepare(`SELECT p.id FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, input.projectId, ...access.bindings).first();
  if (!parent) throw expectedHttpError("access_denied");
  await runTenantTransaction(db, scope, [
    db.prepare(`UPDATE project_members SET project_role=?,updated_at=?
      WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?) AND project_role=?`)
      .bind(input.projectRole, new Date().toISOString(), scope.accountGroupId, input.projectId, input.username, input.expectedRole),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [input.username], projectIds: [input.projectId] }),
  ], { requiredChanges: [0], checks: [projectAccessCheck(db, scope, input.projectId, { management: true })] });
  const row = await db.prepare(`SELECT * FROM project_members WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?)`)
    .bind(scope.accountGroupId, input.projectId, input.username).first<MemberRow>();
  if (!row) throw expectedHttpError("state_conflict");
  return fromRow(row);
}

export async function removeProjectMember(input: { projectId: string; username: string; actor?: ProjectActor }) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, input.actor?.username, input.actor?.accountGroup, input.actor?.role);
  const access = projectAccessPredicate(scope, true);
  const parent = await db.prepare(`SELECT p.id FROM project_hubs p WHERE p.account_group_id=? AND p.id=?
    AND p.deleted_at='' AND ${access.sql}`).bind(scope.accountGroupId, input.projectId, ...access.bindings).first();
  if (!parent) return false;
  const results = await runTenantTransaction(db, scope, [
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [input.username], projectIds: [input.projectId] }),
    db.prepare("DELETE FROM project_members WHERE account_group_id=? AND project_id=? AND lower(username)=lower(?)")
      .bind(scope.accountGroupId, input.projectId, input.username),
  ], { checks: [projectAccessCheck(db, scope, input.projectId, { management: true }),
    tenantTransactionCheck(db, "?<>''", input.username.trim())] });
  return Number(results[1]?.meta.changes) > 0;
}

