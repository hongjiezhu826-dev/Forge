import {
  feishuPersonIdPatterns,
  type FeishuConfig,
  type FeishuIdentity,
  type FeishuStableIdentity,
} from "../lib/server/feishuClient";

/** Only proof for the current binding generation constrains an OAuth login. */
export function matchingFeishuLoginClaims(identity: FeishuStableIdentity | undefined, prefix: "" | "b.") {
  const user = identity?.userId ?? "", union = identity?.unionId ?? "";
  if (!user && !union) return { sql: "1", args: [] };
  if ((user && !feishuPersonIdPatterns.user_id.test(user)) || (union && !feishuPersonIdPatterns.union_id.test(union)))
    return { sql: "0", args: [] };
  return {
    sql: `(${prefix}verified_binding_id<>${prefix}id OR (
      (?='' OR ${prefix}verified_user_id IN ('',?)) AND
      (?='' OR ${prefix}verified_union_id IN ('',?))))`,
    args: [user, user, union, union],
  };
}

/** Run only after an OAuth callback authenticated this exact app, tenant and open ID. */
export function verifiedFeishuIdentityWrite(
  db: D1Database,
  config: FeishuConfig,
  actor: string,
  bindingId: string,
  identity: FeishuIdentity,
  purpose: "binding" | "login" = "binding",
  hasReservations = false,
): D1PreparedStatement[] {
  if (identity.tenantKey !== config.tenantKey) return [];
  const user =
    identity.userId && feishuPersonIdPatterns.user_id.test(identity.userId)
      ? identity.userId
      : "";
  const union =
    identity.unionId && feishuPersonIdPatterns.union_id.test(identity.unionId)
      ? identity.unionId
      : "";
  if (!user && !union) return [];
  const match = matchingFeishuLoginClaims(purpose === "login" ? identity : undefined, "");
  // A live web binding can already authenticate this login. Enrich its claims unless every
  // reservation that would trigger 0146 belongs to a deleted user. Any live collision still aborts.
  const checkReservations = purpose === "login" && hasReservations;
  const reservationGuard = checkReservations ? `AND (SELECT coalesce(min(u.status IS 'deleted'),0)
    FROM probation_org_accounts a JOIN forge_users u ON u.id=a.user_id
    WHERE a.tenant_key=feishu_bindings.tenant_key AND feishu_bindings.app_id IN(a.hr_app,a.web_app)
      AND (a.account_group_id<>feishu_bindings.account_group_id OR a.user_id<>feishu_bindings.user_id)
      AND ((feishu_bindings.app_id=a.hr_app AND feishu_bindings.open_id=a.hr_open_id)
        OR (feishu_bindings.app_id=a.web_app AND feishu_bindings.open_id=a.web_open_id)
        OR a.union_id=coalesce(nullif(?,''),CASE WHEN verified_binding_id=feishu_bindings.id THEN verified_union_id ELSE '' END)
        OR (a.tenant_user_id<>'' AND a.tenant_user_id=coalesce(nullif(?,''),CASE WHEN verified_binding_id=feishu_bindings.id THEN verified_user_id ELSE '' END))))=0` : '';
  // Old clients might replace a binding without knowing about these columns. A new ID
  // invalidates all previous proof, including a rebind to the same Forge account.
  return [
    db
      .prepare(
        `UPDATE feishu_bindings SET verified_binding_id=id,
    verified_user_id=coalesce(nullif(?,''),CASE WHEN verified_binding_id=id THEN verified_user_id ELSE '' END),
    verified_union_id=coalesce(nullif(?,''),CASE WHEN verified_binding_id=id THEN verified_union_id ELSE '' END)
    WHERE account_group_id=? AND app_id=? AND tenant_key=? AND user_id=? AND id=? AND open_id=? AND enabled=1
    AND ${match.sql} ${reservationGuard}
    AND (verified_binding_id<>id OR (?<>'' AND verified_user_id<>?) OR (?<>'' AND verified_union_id<>?))`,
      )
      .bind(
        user,
        union,
        config.groupId,
        config.appId,
        config.tenantKey,
        actor,
        bindingId,
        identity.openId,
        ...match.args,
        ...(checkReservations ? [union, user] : []),
        user,
        user,
        union,
        union,
      ),
  ];
}
