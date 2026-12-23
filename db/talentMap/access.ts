import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import {readRoleStandard, type RoleStandard} from "../../lib/qualificationRoleStandard";
import { jobPrefix, mapPositions } from "./positionDirectory";
export { directoryFrom } from "./positionDirectory";

export type Permission =
  | "internal"
  | "internalManage"
  | "external"
  | "externalManage";
export type Predicate = { sql: string; bindings: unknown[] };
// Historical snapshots retain their original labels. Live grants follow the actual directory position.
export const currentMapRoles = `(SELECT role.account_group_id,role.id,role.org_position_id,
  p.centerId center_id,p.departmentId department_id,p.title,p.centerName center_name,p.departmentName department_name,
  role.standard,role.owner_username,
  (SELECT u.display_name FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=role.account_group_id WHERE lower(u.username)=lower(role.owner_username) LIMIT 1) owner_display_name,
  role.version,role.updated_at,
  (SELECT s.snapshot FROM org_role_qualification_standards s WHERE s.account_group_id=role.account_group_id AND s.role_id=role.id) qualification_standard
  FROM tm_roles role JOIN ${mapPositions} p ON role.account_group_id=p.account_group_id AND role.org_position_id=p.id)`;
export const roleColumns = `r.id,r.org_position_id orgPositionId,r.center_id centerId,r.department_id departmentId,
  r.title,r.center_name centerName,r.department_name departmentName,r.standard,r.owner_username ownerUsername,r.owner_display_name ownerDisplayName,r.version,r.updated_at updatedAt,r.qualification_standard qualificationStandard`;
export type MapRole = {
  id: string;
  orgPositionId: string;
  centerId: string;
  departmentId: string;
  title: string;
  centerName: string;
  departmentName: string;
  standard: string;
  qualificationStandard?: RoleStandard | null;
  ownerUsername: string;
  ownerDisplayName?: string | null;
  version: number;
  updatedAt: string;
};

// The role alias is fixed by the two calling queries. Membership is checked at read and again in each write batch.
export function rolePermission(
  scope: TenantScope,
  permission: Permission,
): Predicate {
  const internal = permission === "internal" || permission === "internalManage";
  const hasOrganization = `r.org_position_id NOT LIKE '${jobPrefix}%'`;
  if (managesTalentDevelopment(scope.effectiveRole))
    return { sql: internal ? hasOrganization : "1", bindings: [] };
  if (scope.effectiveRole === "visitor" || scope.effectiveRole === "recruitment_specialist") return { sql: "0", bindings: [] };
  const member =
    "EXISTS (SELECT 1 FROM tm_role_members m WHERE m.account_group_id=r.account_group_id AND m.role_id=r.id AND m.kind=? AND m.username=? COLLATE NOCASE)";
  if (scope.effectiveRole === "department_manager") {
    if (permission === "internalManage" || permission === "externalManage") return { sql: "0", bindings: [] };
    return {
      sql: `${internal ? hasOrganization + " AND " : ""}EXISTS (SELECT 1 FROM employee_manager_scopes m
        JOIN forge_organization_options d ON d.account_group_id=m.account_group_id AND d.id=m.department_id AND d.center_id=m.center_id
          AND d.kind='department' AND d.status='active'
        JOIN forge_organization_options c ON c.account_group_id=m.account_group_id AND c.id=m.center_id AND c.kind='center' AND c.status='active'
        WHERE m.account_group_id=r.account_group_id AND m.user_id=? AND m.status='active' AND m.center_id=r.center_id AND m.department_id=r.department_id)`,
      bindings: [scope.actorUserId],
    };
  }
  if (!internal) return {sql:"0", bindings:[]};
  return { sql: `${hasOrganization} AND ${member}`, bindings: ["internal", scope.actorUsername] };
}

export function mapRoleGuard(
  scope: TenantScope,
  roleId: string,
  permission: Permission,
): Predicate {
  const p = rolePermission(scope, permission);
  return {
    sql: `EXISTS (SELECT 1 FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.id=? AND (${p.sql}))`,
    bindings: [scope.accountGroupId, roleId, ...p.bindings],
  };
}

export async function requireMapRole(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
  permission: Permission,
): Promise<MapRole> {
  await revalidateTenantScope(db, scope);
  const p = rolePermission(scope, permission);
  const role = await db
    .prepare(
      `SELECT ${roleColumns} FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.id=? AND (${p.sql})`,
    )
    .bind(scope.accountGroupId, roleId, ...p.bindings)
    .first<MapRole>();
  if (!role) throw expectedHttpError("resource_not_found");
  return {...role,qualificationStandard:readRoleStandard(role.qualificationStandard)};
}
