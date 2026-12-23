import { hasOwnerPermissions } from "../app/auth/roles";

/** Business operations in probation and talent maps never confer account or platform administration. */
export function managesTalentDevelopment(role: unknown) {
  return hasOwnerPermissions(role);
}
