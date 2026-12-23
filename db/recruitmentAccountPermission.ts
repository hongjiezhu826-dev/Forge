import { accountGroupError, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { TenantScope } from "./accountGroupTypes";

// Only used to identify historical rows when maintaining old account data.
export const RECRUITMENT_ACCOUNT_ROLE = "recruiter";
export const RECRUITMENT_ACCOUNT_UNIT = "*";

/** An obsolete client cannot grant, revoke, or revive recruitment access. */
export async function setRecruitmentAccountGrant(input: {
  database: D1Database; tenantScope: TenantScope; username: string; enabled: boolean; now?: string;
}): Promise<void> {
  const current = await revalidateTenantScope(input.database,input.tenantScope);
  if (current.effectiveRole !== "owner") throw accountGroupError("RECRUITMENT_ACCOUNT_FORBIDDEN",403,"当前账号不能管理企业权限。");
  throw accountGroupError("RECRUITMENT_ACCOUNT_GRANT_RETIRED",410,"单独招聘授权已停用，请在账号管理中分配人力资源专员角色。");
}
