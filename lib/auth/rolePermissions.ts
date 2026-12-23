export function hasOwnerPermissions(role: unknown): role is "owner" | "site_admin" | "hrvp" | "hr_specialist" {
  return role === "owner" || role === "site_admin" || role === "hrvp" || role === "hr_specialist";
}
export function hasCompensationPermissions(role: unknown): role is "owner" | "site_admin" {
  return role === "owner" || role === "site_admin";
}
