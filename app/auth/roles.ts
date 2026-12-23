export type UserRole =
  | "owner"
  | "site_admin"
  | "hrvp"
  | "hr_specialist"
  | "recruitment_specialist"
  | "compensation_performance"
  | "department_manager"
  | "hrbp"
  | "admin"
  | "member"
  | "visitor";

/** Retired values remain in UserRole only to read existing records and audit history. */
export const ACTIVE_USER_ROLES = ['owner', 'site_admin', 'hrvp', 'hr_specialist', 'recruitment_specialist', 'department_manager', 'member', 'visitor'] as const;
export type ActiveUserRole = typeof ACTIVE_USER_ROLES[number];
export const ROLE_DISPLAY_LABELS: Record<ActiveUserRole, string> = {
  owner: "所有者",
  site_admin: "站点管理员",
  hrvp: "人力资源负责人",
  hr_specialist: "人力资源部-共享服务组",
  recruitment_specialist: "人力资源专员-招聘专员",
  department_manager: "部门经理",
  member: "协作成员",
  visitor: "只读访客",
};

export function isActiveUserRole(value: unknown): value is ActiveUserRole {
  return typeof value === 'string' && (ACTIVE_USER_ROLES as readonly string[]).includes(value);
}
export function activeUserRole(value: UserRole): ActiveUserRole {
  return isActiveUserRole(value) ? value : 'member';
}
/** The site administrator is an Owner display alias, never a platform Owner. */
export function canonicalUserRole(value: UserRole): Exclude<ActiveUserRole, 'site_admin'> {
  const role = activeUserRole(value);
  return role === 'site_admin' ? 'owner' : role;
}
/** Membership remains authoritative; a global display label cannot elevate it. */
export function accountRoleForDisplay(membershipRole: UserRole, globalRole: UserRole): ActiveUserRole {
  return membershipRole === 'owner' && globalRole === 'site_admin' ? 'site_admin' : activeUserRole(membershipRole);
}
/** Only internal, fixed column identifiers are accepted. Keeps legacy storage compatible without granting retired authority. */
export function activeUserRoleSql(column: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)?$/.test(column)) throw new TypeError('Invalid role column');
  return `(CASE WHEN ${column} IN ('admin','hrbp','compensation_performance') THEN 'member' ELSE ${column} END)`;
}
export { hasOwnerPermissions, hasCompensationPermissions } from "../../lib/auth/rolePermissions.ts";

export function canAdminEditProject(role: unknown, projectRole: unknown) {
  return role !== "admin" || projectRole === "pm";
}
