export const FEISHU_NOTIFICATION_MUTE_STATE_KEY = "feishu:notification-muted-users";

function mutedRecipientSql(accountGroupExpr: string, recipientMatch: string) {
  return `EXISTS(SELECT 1 FROM forge_runtime_state AS mute_state
    JOIN json_each(CASE
      WHEN json_valid(mute_state.value)<>1 THEN NULL
      WHEN json_type(mute_state.value)='object'
        AND json_extract(mute_state.value,'$.enabled')=1
        AND json_type(mute_state.value,'$.userIds')='array'
      THEN mute_state.value
    END,'$.userIds') AS muted_user
    WHERE mute_state.account_group_id=${accountGroupExpr}
      AND mute_state.key='${FEISHU_NOTIFICATION_MUTE_STATE_KEY}'
      AND (${recipientMatch}))`;
}

/** The expressions are trusted SQL fragments from the calling query. */
export function notMutedFeishuUserSql(accountGroupExpr: string, userIdExpr: string) {
  return `NOT ${mutedRecipientSql(accountGroupExpr, `muted_user.value=${userIdExpr}`)}`;
}

export async function isFeishuNotificationMuted(
  db: D1Database,
  accountGroupId: string,
  target: { userId?: string; openId?: string },
): Promise<boolean> {
  const match = mutedRecipientSql("?1", `muted_user.value=?2 OR EXISTS(
    SELECT 1 FROM feishu_bindings AS mute_binding
    WHERE mute_binding.account_group_id=mute_state.account_group_id
      AND mute_binding.open_id=?3 AND mute_binding.user_id=muted_user.value)`);
  const muted = await db.prepare(`SELECT ${match} AS muted`)
    .bind(accountGroupId, target.userId || null, target.openId || null).first<number>("muted");
  return muted === 1;
}
