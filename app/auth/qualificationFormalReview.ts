import "server-only";
import type { AuthenticatedUser } from "./singleUserAuth";
import { hasOwnerPermissions } from "./roles";

export async function canUseQualificationReviews(session: AuthenticatedUser): Promise<boolean> {
  if (hasOwnerPermissions(session.role) || session.role === "department_manager") return true;
  const { getQualificationWorkflowRole } = await import("../../db/qualificationReviewWorkflow");
  return Boolean(await getQualificationWorkflowRole(session));
}
