export type FeishuDuplicateBinding = {
  groupId: string;
  tenantKey: string;
  appId: string;
  bindingId: string;
  userId: string;
  username: string;
  role: string | null;
  platformRole: string;
  status: string;
  membershipStatus: string | null;
  enabled: number;
  canLogin: number;
  openId: string;
  verifiedUnionId: string;
  verifiedUserId: string;
  employeeBindings: number;
  probationCases: number;
  probationReservations: number;
};

export const feishuDuplicateBindingsSql = `SELECT b.account_group_id AS groupId,b.tenant_key AS tenantKey,
  b.app_id AS appId,b.id AS bindingId,u.id AS userId,u.username,m.role,u.platform_role AS platformRole,
  u.status,m.status AS membershipStatus,b.enabled,b.open_id AS openId,
  CASE WHEN b.verified_binding_id=b.id THEN b.verified_union_id ELSE '' END AS verifiedUnionId,
  CASE WHEN b.verified_binding_id=b.id THEN b.verified_user_id ELSE '' END AS verifiedUserId,
  (b.enabled=1 AND u.status='active' AND g.status='active'
    AND (u.platform_role='platform_owner' OR m.status='active')
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)) AS canLogin,
  (SELECT count(*) FROM employee_account_bindings e WHERE e.account_group_id=g.id AND e.user_id=u.id) AS employeeBindings,
  (SELECT count(*) FROM probation_cases c WHERE c.account_group_id=g.id AND
    u.id IN (c.employee_user_id,c.manager_id,c.approver_id)) AS probationCases,
  (SELECT count(*) FROM probation_org_accounts a WHERE a.account_group_id=g.id AND a.user_id=u.id) AS probationReservations
  FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id JOIN account_groups g ON g.id=b.account_group_id
  LEFT JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id
  WHERE u.status<>'deleted' ORDER BY b.tenant_key,b.account_group_id,u.id`;

export const unlinkFeishuDuplicateSql = "UPDATE feishu_bindings SET enabled=0 WHERE account_group_id=? AND user_id=? AND id=? AND enabled=1";

type IdentityKey = "open_id" | "verified_union_id" | "verified_user_id";
type DuplicateGroup = {
  tenantKey: string; key: IdentityKey; value: string; appId?: string; accounts: FeishuDuplicateBinding[];
};

export function reconcileFeishuDuplicateAccounts(rows: readonly FeishuDuplicateBinding[]): DuplicateGroup[] {
  const groups = new Map<string, DuplicateGroup>();
  for (const row of rows) {
    if (row.status === "deleted") continue;
    const identities = [
      ["open_id", row.openId, row.appId],
      ["verified_union_id", row.verifiedUnionId],
      ["verified_user_id", row.verifiedUserId],
    ] as const;
    for (const [key, value, appId] of identities) {
      if (!value) continue;
      const id = JSON.stringify([row.tenantKey, key, value, appId]);
      const group = groups.get(id) ?? { tenantKey: row.tenantKey, key, value, appId, accounts: [] };
      group.accounts.push(row);
      groups.set(id, group);
    }
  }
  return [...groups.values()].filter(group => new Set(group.accounts.map(row => row.userId)).size > 1);
}

export function planFeishuDuplicateUnlink(groups: readonly DuplicateGroup[], keepId: string, unlinkId: string) {
  if (keepId === unlinkId) throw new Error("--keep 与 --unlink 必须是不同账号");
  const pairs = new Map<string, FeishuDuplicateBinding>();
  for (const { accounts } of groups) {
    for (const unlink of accounts.filter(row => row.userId === unlinkId)) {
      const keep = accounts.find(row => row.userId === keepId && row.groupId === unlink.groupId);
      if (!keep) continue;
      if ((keep.verifiedUnionId && unlink.verifiedUnionId && keep.verifiedUnionId !== unlink.verifiedUnionId) ||
        (keep.verifiedUserId && unlink.verifiedUserId && keep.verifiedUserId !== unlink.verifiedUserId))
        throw new Error("两个账号的已验证飞书身份存在冲突");
      if (!keep.canLogin) throw new Error("保留账号必须仍可使用飞书登录");
      const owner = (row: FeishuDuplicateBinding) => row.status === "active" &&
        (row.platformRole === "platform_owner" || (row.role === "owner" && row.membershipStatus === "active"));
      if (unlink.enabled && owner(unlink) &&
        !accounts.some(row => row.groupId === unlink.groupId && row.userId !== unlinkId && row.canLogin && owner(row)))
        throw new Error("不能暂停该飞书身份下唯一可用的所有者绑定");
      pairs.set(unlink.groupId, unlink);
    }
  }
  if (pairs.size !== 1) throw new Error("两个账号必须在同一企业中明确关联同一飞书身份");
  return [...pairs.values()][0];
}
