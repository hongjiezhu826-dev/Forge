import { DomainError } from "../../../lib/server/httpErrors";
import type { RecruitmentActionContext } from "./actionContext";

/** Old clients cannot change grants or delete the assignments those grants once described. */
export async function runMembershipAction(_context: RecruitmentActionContext, _action: "grant_role" | "revoke_role", _input: Record<string, unknown>): Promise<never> {
  void _context;
  void _action;
  void _input;
  throw new DomainError({code:"ROLE_RETIRED",status:410,publicMessage:"专业招聘工作台由人力资源专员角色开放。",reasonCode:"role_retired"});
}
