import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function membershipActionHandlers(operations: RecruitmentNamedActionOperations) {
  return { grant_role: namedActionHandler(operations, "grantRole"), revoke_role: namedActionHandler(operations, "revokeRole") };
}
