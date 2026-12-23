import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import type { ProjectRole } from "../app/projects/projectHubTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { AccountGroupContext } from "./accountGroupTypes";
import { projectAccessPredicate, projectScope } from "./projectTenancy";
import { hasOwnerPermissions } from "../app/auth/roles";

/** Metadata picker; does not hydrate another domain's project payloads or actions. */
export async function listTenantProjectChoices(actor: Pick<AuthenticatedUser, "username" | "accountGroup">) {
  const scope = requireTenantScope(actor);
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return [];
  await revalidateTenantScope(database, scope);
  if (scope.actorUsername.toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
  if (scope.effectiveRole === "visitor") return [];
  const rows = await database.prepare(`SELECT project.id,project.name,
      CASE WHEN ?=1 THEN 'pm' ELSE member.project_role END AS accessRole
    FROM project_hubs project LEFT JOIN project_members member ON member.account_group_id=project.account_group_id
      AND member.project_id=project.id AND lower(member.username)=lower(?) AND member.status='active'
    WHERE project.account_group_id=? AND project.deleted_at='' AND (?=1 OR member.username IS NOT NULL)
    ORDER BY project.updated_at DESC ${hasOwnerPermissions(scope.effectiveRole) ? '' : 'LIMIT 80'}`)
    .bind(hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.accountGroupId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0)
    .all<{ id: string; name: string; accessRole: ProjectRole }>();
  return rows.results ?? [];
}

export type ProjectAccessRow = {
  id: string;
  username: string;
  name: string;
  payload: string;
  project_role: string | null;
};

export async function projectRowForUser(db: D1Database, projectId: string, username: string, accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, username, accountGroup);
  if (!projectId) return null;
  if (scope.effectiveRole === "visitor") return null;
  return db.prepare(
    `SELECT p.id, p.username, p.name, p.payload, m.project_role
     FROM project_hubs p
     JOIN project_members m ON m.account_group_id=p.account_group_id AND m.project_id = p.id
       AND lower(m.username) = lower(?) AND m.status = 'active'
     WHERE p.account_group_id=? AND p.id = ? AND p.deleted_at = ''
       AND m.username IS NOT NULL`,
  ).bind(username, scope.accountGroupId, projectId).first<ProjectAccessRow>();
}

export async function projectRowForManagement(
  db: D1Database,
  projectId: string,
  username: string,
  role: string,
  accountGroup?: AccountGroupContext,
) {
  const scope = await projectScope(db, username, accountGroup, role);
  if (!projectId || role === "visitor") return null;
  if (!hasOwnerPermissions(role)) return projectRowForUser(db, projectId, username, accountGroup);
  return db.prepare(
    `SELECT p.id, p.username, p.name, p.payload, 'pm' AS project_role
     FROM project_hubs p
     WHERE p.account_group_id=? AND p.id = ? AND p.deleted_at = ''`,
  ).bind(scope.accountGroupId, projectId).first<ProjectAccessRow>();
}

export async function canManageProjectAssignments(
  db: D1Database,
  projectId: string,
  username: string,
  role: string,
  accountGroup?: AccountGroupContext,
) {
  const project = await projectRowForManagement(db, projectId, username, role, accountGroup);
  if (!project) return false;
  if (hasOwnerPermissions(role)) return true;
  const projectRole = project.project_role ?? "viewer";
  if (role === "admin") return projectRole === "pm";
  return hasOwnerPermissions(role) || ["sponsor", "pm", "pmo"].includes(projectRole);
}

export async function assigneeCanAccessProject(db: D1Database, projectId: string, assignee: string, accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, undefined, accountGroup);
  const access = projectAccessPredicate(scope);
  return Boolean(await db.prepare(`SELECT 1 FROM forge_users u JOIN account_group_memberships gm ON gm.user_id=u.id
    AND gm.account_group_id=? AND gm.status='active' AND gm.role<>'visitor'
    WHERE lower(u.username)=lower(?) AND u.status='active'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
      AND (?='' OR EXISTS(SELECT 1 FROM project_hubs p JOIN project_members pm ON pm.account_group_id=p.account_group_id
        AND pm.project_id=p.id AND lower(pm.username)=lower(u.username) AND pm.status='active'
        WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}))`)
    .bind(scope.accountGroupId, assignee, projectId, scope.accountGroupId, projectId, ...access.bindings).first());
}

export async function projectManager(db: D1Database, projectId: string, accountGroup?: AccountGroupContext) {
  const scope = await projectScope(db, undefined, accountGroup);
  const access = projectAccessPredicate(scope);
  const member = await db.prepare(
    `SELECT pm.username FROM project_hubs p JOIN project_members pm ON pm.account_group_id=p.account_group_id AND pm.project_id=p.id
     JOIN forge_users u ON lower(u.username)=lower(pm.username) AND u.status='active'
     WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}
       AND pm.status='active' AND pm.project_role IN ('pm','pmo','sponsor')
       AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships gm WHERE gm.user_id=u.id
         AND gm.account_group_id=p.account_group_id AND gm.status='active' AND gm.role<>'visitor'))
       AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
     ORDER BY CASE pm.project_role WHEN 'pm' THEN 0 WHEN 'pmo' THEN 1 ELSE 2 END,lower(pm.username) LIMIT 1`,
  ).bind(scope.accountGroupId, projectId, ...access.bindings).first<{ username: string }>();
  if (member?.username) return member.username;
  return "";
}
